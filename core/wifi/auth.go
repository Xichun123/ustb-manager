package wifi

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"ustb-manager/core/domain"
)

const wifiAcceptLanguage = "zh-CN,zh;q=0.9"

var (
	checkcodeInputRe    = regexp.MustCompile(`(?i)name=["']checkcode["'][^>]*value=["']([^"']+)["']`)
	checkcodeRevRe      = regexp.MustCompile(`(?i)value=["']([^"']+)["'][^>]*name=["']checkcode["']`)
	checkcodeVarRe      = regexp.MustCompile(`checkcode\s*=\s*["']([^"']+)["']`)
	randomDivTagRe      = regexp.MustCompile(`(?is)<div\b[^>]*\bid=["']randomDiv["'][^>]*>`)
	randomDivHiddenRe   = regexp.MustCompile(`(?is)<div[^>]*class=["'][^"']*\bhide\b[^"']*["'][^>]*id=["']randomDiv["']|<div[^>]*id=["']randomDiv["'][^>]*class=["'][^"']*\bhide\b[^"']*["']`)
	randomDivTryTimesRe = regexp.MustCompile(`(?is)\bdata-trytimes=["']\s*([1-9]\d*)\s*["']`)
	loginTipSingleRe    = regexp.MustCompile(`(?is)\$\(\s*html\s*\)\s*\.appendTo\(\s*["']#errorTip["']\s*\)\s*;\s*\}\s*\}\)\s*\(\s*'((?:\\.|[^'\\])*)'\s*\)\s*;?`)
	loginTipDoubleRe    = regexp.MustCompile(`(?is)\$\(\s*html\s*\)\s*\.appendTo\(\s*["']#errorTip["']\s*\)\s*;\s*\}\s*\}\)\s*\(\s*"((?:\\.|[^"\\])*)"\s*\)\s*;?`)
	errorTipInlineRe    = regexp.MustCompile(`(?is)<div[^>]*\bid=["']errorTip["'][^>]*>(.*?)</div>`)
	loginHTMLTagRe      = regexp.MustCompile(`<[^>]+>`)
)

// LoginFailedError reports a rejected campus WiFi login together with an optional
// refreshed challenge bound to the same server session (for example when Dr.COM
// reveals the captcha input after a failed attempt).
type LoginFailedError struct {
	Message       string
	NextChallenge *domain.WifiLoginChallenge
	NextState     *ChallengeState
}

func (e *LoginFailedError) Error() string {
	if e == nil || strings.TrimSpace(e.Message) == "" {
		return "校园网账号、密码或验证码错误"
	}
	return e.Message
}

// StartLoginChallenge fetches checkcode and initializes captcha state from campus self-service.
// When preferMode is explicitly "direct" or "webvpn", only that channel is tried so real diagnostics are never masked.
// In auto mode, direct connectivity is probed with a short 3.5s budget before quickly falling back to WebVPN.
func (c *Client) StartLoginChallenge(ctx context.Context, preferMode string) (*domain.WifiLoginChallenge, *ChallengeState, error) {
	switch strings.TrimSpace(preferMode) {
	case "direct":
		ch, state, err := c.startLoginChallengeMode(ctx, "direct")
		if err != nil {
			if ctx.Err() != nil {
				return nil, nil, ctx.Err()
			}
			return nil, nil, fmt.Errorf("无法直连校园网自助服务（若已连接校园网，请检查是否开启了拦截校内域名的代理）：%w", err)
		}
		return ch, state, nil
	case "webvpn":
		ch, state, err := c.startLoginChallengeMode(ctx, "webvpn")
		if err != nil {
			return nil, nil, err
		}
		return ch, state, nil
	default:
		directCtx, cancel := context.WithTimeout(ctx, directProbeTimeout)
		ch, state, directErr := c.startLoginChallengeMode(directCtx, "direct")
		cancel()
		if directErr == nil {
			return ch, state, nil
		}
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		ch, state, vpnErr := c.startLoginChallengeMode(ctx, "webvpn")
		if vpnErr == nil {
			return ch, state, nil
		}
		if ctx.Err() != nil {
			return nil, nil, ctx.Err()
		}
		return nil, nil, fmt.Errorf("无法连接校园网自助服务（直连失败：%v；校外通道：%v）", directErr, vpnErr)
	}
}

// RefreshChallengeCaptcha fetches a fresh captcha PNG on the same server session so clicking
// refresh keeps server-enforced captcha state (e.g. Dr.COM trytimes) intact.
func (c *Client) RefreshChallengeCaptcha(ctx context.Context, state *ChallengeState) (*domain.WifiLoginChallenge, *ChallengeState, error) {
	if state == nil || strings.TrimSpace(state.Cookie) == "" || strings.TrimSpace(state.BaseURL) == "" {
		return nil, nil, domain.ErrInvalidInput
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, nil, err
	}
	baseU, err := url.Parse(state.VerifyURL)
	if err != nil {
		baseU, err = url.Parse(state.BaseURL)
		if err != nil {
			return nil, nil, err
		}
	}
	jar.SetCookies(baseU, parseCookiesForJarWithPath(state.Cookie, state.Mode, state.CookiePath))
	hc := *c.HTTPClient
	hc.Jar = jar

	capImg, capCookie, capPath, err := c.fetchCaptchaImage(ctx, &hc, state.BaseURL, state.Mode, state.Referer, true)
	if err != nil {
		return nil, nil, err
	}
	if capImg == "" {
		return nil, nil, errors.New("未能获取校园网图形验证码，请重试")
	}

	nextCookie := state.Cookie
	nextPath := state.CookiePath
	if capCookie != "" {
		nextCookie = capCookie
		if capPath != "" {
			nextPath = capPath
		}
	}
	nextState := &ChallengeState{
		Mode:            state.Mode,
		BaseURL:         state.BaseURL,
		Cookie:          nextCookie,
		CookiePath:      nextPath,
		Checkcode:       state.Checkcode,
		CaptchaRequired: true,
		VerifyURL:       state.VerifyURL,
		Referer:         state.Referer,
		CreatedAt:       beijingNow(),
	}
	ch := &domain.WifiLoginChallenge{
		Mode:            state.Mode,
		CaptchaRequired: true,
		CaptchaBase64:   capImg,
	}
	return ch, nextState, nil
}

func (c *Client) startLoginChallengeMode(ctx context.Context, mode string) (*domain.WifiLoginChallenge, *ChallengeState, error) {
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, nil, err
	}
	hc := *c.HTTPClient
	hc.Jar = jar

	base := c.baseURLForMode(mode)
	loginURL := buildWifiURL(base, "/Self/login/", mode == "webvpn", nil)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, loginURL, nil)
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("Accept-Language", wifiAcceptLanguage)
	resp, err := hc.Do(req)
	if err != nil {
		return nil, nil, wrapWifiTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, nil, domain.ErrRateLimited
	}
	if resp.StatusCode >= 500 {
		return nil, nil, fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return nil, nil, &domain.UpstreamError{
			StatusCode: resp.StatusCode,
			Message:    fmt.Sprintf("校园网自助服务登录页返回错误 (%d)", resp.StatusCode),
		}
	}

	htmlBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxWifiChallengeBytes))
	if err != nil {
		return nil, nil, wrapWifiTransportError(ctx, err)
	}
	htmlStr := string(htmlBytes)

	finalURL := loginURL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	if mode == "webvpn" && (strings.Contains(finalURL, "elib.ustb.edu.cn/login") || strings.Contains(finalURL, "/idp/authCenter")) {
		return nil, nil, errors.New("校外 WebVPN 通道需要先完成学校统一认证；若当前已在校园网内，请切换到“校内直连”（并确保代理软件对 *.ustb.edu.cn 走直连）")
	}

	checkcode := extractCheckcode(htmlStr)
	if checkcode == "" {
		return nil, nil, fmt.Errorf("校园网自助服务登录页未返回 checkcode（HTTP %d）", resp.StatusCode)
	}

	captchaRequired := isCaptchaRequired(htmlStr, "")
	// Dr.COM's login page unconditionally requests /Self/login/randomCode on load
	// even when #randomDiv starts hidden, initializing session-side login state.
	fetchedImg, capCookie, capPath, err := c.fetchCaptchaImage(ctx, &hc, base, mode, finalURL, captchaRequired)
	if err != nil {
		return nil, nil, err
	}
	captchaBase64 := ""
	if captchaRequired {
		captchaBase64 = fetchedImg
	}

	cookieVal, cookiePath := latestSessionCookieFromResponse(resp, mode)
	if capCookie != "" {
		cookieVal = capCookie
		if capPath != "" {
			cookiePath = capPath
		}
	}
	if cookieVal == "" {
		u, _ := url.Parse(finalURL)
		cookieVal = extractSessionCookie(jar.Cookies(u), mode)
	}
	if cookiePath == "" {
		cookiePath = defaultCookiePath(mode)
	}
	verifyURL := buildWifiURL(base, "/Self/login/verify", mode == "webvpn", nil)

	state := &ChallengeState{
		Mode:            mode,
		BaseURL:         base,
		Cookie:          cookieVal,
		CookiePath:      cookiePath,
		Checkcode:       checkcode,
		CaptchaRequired: captchaRequired,
		VerifyURL:       verifyURL,
		Referer:         finalURL,
		CreatedAt:       beijingNow(),
	}
	ch := &domain.WifiLoginChallenge{
		Mode:            mode,
		CaptchaRequired: captchaRequired,
		CaptchaBase64:   captchaBase64,
	}
	return ch, state, nil
}

func (c *Client) fetchCaptchaImage(
	ctx context.Context,
	hc *http.Client,
	base, mode, referer string,
	required bool,
) (dataURI, cookieVal, cookiePath string, err error) {
	captchaURL := buildWifiURL(base, "/Self/login/randomCode", mode == "webvpn", url.Values{
		"t": {strconv.FormatInt(beijingNow().UnixMilli(), 10)},
	})
	capReq, err := http.NewRequestWithContext(ctx, http.MethodGet, captchaURL, nil)
	if err != nil {
		return "", "", "", err
	}
	if referer != "" {
		capReq.Header.Set("Referer", referer)
	}
	capReq.Header.Set("Accept-Language", wifiAcceptLanguage)

	capResp, err := hc.Do(capReq)
	if err != nil {
		if ctx != nil && ctx.Err() != nil {
			return "", "", "", ctx.Err()
		}
		if required {
			return "", "", "", wrapWifiTransportError(ctx, err)
		}
		return "", "", "", nil
	}
	capBytes, rErr := io.ReadAll(io.LimitReader(capResp.Body, maxWifiChallengeBytes))
	drainAndClose(capResp.Body)
	if rErr != nil {
		if ctx != nil && ctx.Err() != nil {
			return "", "", "", ctx.Err()
		}
		if required {
			return "", "", "", wrapWifiTransportError(ctx, rErr)
		}
		return "", "", "", nil
	}
	cookieVal, cookiePath = latestSessionCookieFromResponse(capResp, mode)
	if capResp.StatusCode >= 500 {
		if required {
			return "", cookieVal, cookiePath, fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, capResp.StatusCode)
		}
		return "", cookieVal, cookiePath, nil
	}
	if capResp.StatusCode != http.StatusOK || len(capBytes) == 0 {
		return "", cookieVal, cookiePath, nil
	}
	ct := strings.ToLower(strings.TrimSpace(strings.Split(capResp.Header.Get("Content-Type"), ";")[0]))
	if ct != "" && !strings.HasPrefix(ct, "image/") {
		return "", cookieVal, cookiePath, nil
	}
	if ct == "" {
		ct = "image/png"
	}
	return "data:" + ct + ";base64," + base64.StdEncoding.EncodeToString(capBytes), cookieVal, cookiePath, nil
}

// VerifyLogin submits account, MD5-hashed password, and optional captcha code, returning the authenticated cookie and mode.
func (c *Client) VerifyLogin(ctx context.Context, state *ChallengeState, account, password, captchaCode string) (string, string, error) {
	if state == nil || strings.TrimSpace(account) == "" || password == "" {
		return "", "", domain.ErrInvalidInput
	}
	return c.VerifyLoginWithHash(ctx, state, account, HashPassword(password), captchaCode)
}

// VerifyLoginWithHash submits account, a precomputed MD5 password digest, and optional captcha code.
func (c *Client) VerifyLoginWithHash(ctx context.Context, state *ChallengeState, account, passwordMD5, captchaCode string) (string, string, error) {
	if state == nil || strings.TrimSpace(account) == "" || strings.TrimSpace(passwordMD5) == "" {
		return "", "", domain.ErrInvalidInput
	}
	if state.CaptchaRequired && strings.TrimSpace(captchaCode) == "" {
		return "", "", errors.New("请输入图形验证码")
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		return "", "", err
	}
	verifyU, err := url.Parse(state.VerifyURL)
	if err != nil {
		return "", "", err
	}
	if state.Cookie != "" {
		jar.SetCookies(verifyU, parseCookiesForJarWithPath(state.Cookie, state.Mode, state.CookiePath))
	}
	hc := *c.HTTPClient
	hc.Jar = jar

	form := url.Values{
		"foo":       {""},
		"bar":       {""},
		"checkcode": {state.Checkcode},
		"account":   {strings.TrimSpace(account)},
		"password":  {strings.TrimSpace(passwordMD5)},
		"code":      {strings.TrimSpace(captchaCode)},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, state.VerifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Origin", verifyU.Scheme+"://"+verifyU.Host)
	req.Header.Set("Referer", state.Referer)
	req.Header.Set("Accept-Language", wifiAcceptLanguage)

	resp, err := hc.Do(req)
	if err != nil {
		return "", "", wrapWifiTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

	if resp.StatusCode == http.StatusTooManyRequests {
		return "", "", domain.ErrRateLimited
	}
	if resp.StatusCode >= 500 {
		return "", "", fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return "", "", &domain.UpstreamError{
			StatusCode: resp.StatusCode,
			Message:    fmt.Sprintf("校园网登录失败 (%d)", resp.StatusCode),
		}
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxWifiResponseBytes))
	if err != nil {
		return "", "", wrapWifiTransportError(ctx, err)
	}
	bodyStr := string(bodyBytes)

	sessionCookie, cookiePath := latestSessionCookieFromResponse(resp, state.Mode)
	if sessionCookie == "" {
		sessionCookie = extractSessionCookie(jar.Cookies(verifyU), state.Mode)
	}
	if sessionCookie == "" {
		sessionCookie = state.Cookie
	}
	if cookiePath == "" {
		cookiePath = state.CookiePath
	}
	if cookiePath == "" {
		cookiePath = defaultCookiePath(state.Mode)
	}

	// If Dr.COM redirected back to /Self/login/ (or rendered the login page directly),
	// extract the real server error tip and preserve the active session so any revealed
	// captcha (#randomDiv / data-trytimes) is immediately usable on retry.
	if ParseAccount(bodyStr) == nil && looksLikeLoginPage(bodyStr) {
		tip := extractLoginErrorTip(bodyStr)
		nextCaptchaRequired := isCaptchaRequired(bodyStr, tip)
		msg := tip
		if msg == "" {
			if nextCaptchaRequired && !state.CaptchaRequired {
				msg = "校园网自助服务要求输入图形验证码，请输入后重试"
			} else {
				msg = "校园网账号、密码或验证码错误"
			}
		}

		var (
			nextCh    *domain.WifiLoginChallenge
			nextState *ChallengeState
		)
		if nextCheckcode := extractCheckcode(bodyStr); nextCheckcode != "" && sessionCookie != "" {
			nextReferer := state.Referer
			if resp.Request != nil && resp.Request.URL != nil {
				nextReferer = resp.Request.URL.String()
			}
			fetchedImg, capCookie, capPath, capErr := c.fetchCaptchaImage(ctx, &hc, state.BaseURL, state.Mode, nextReferer, nextCaptchaRequired)
			if capErr == nil && (!nextCaptchaRequired || fetchedImg != "") {
				if capCookie != "" {
					sessionCookie = capCookie
					if capPath != "" {
						cookiePath = capPath
					}
				}
				nextBase64 := ""
				if nextCaptchaRequired {
					nextBase64 = fetchedImg
				}
				nextState = &ChallengeState{
					Mode:            state.Mode,
					BaseURL:         state.BaseURL,
					Cookie:          sessionCookie,
					CookiePath:      cookiePath,
					Checkcode:       nextCheckcode,
					CaptchaRequired: nextCaptchaRequired,
					VerifyURL:       state.VerifyURL,
					Referer:         nextReferer,
					CreatedAt:       beijingNow(),
				}
				nextCh = &domain.WifiLoginChallenge{
					Mode:            state.Mode,
					CaptchaRequired: nextCaptchaRequired,
					CaptchaBase64:   nextBase64,
				}
			}
		}
		return "", "", &LoginFailedError{
			Message:       msg,
			NextChallenge: nextCh,
			NextState:     nextState,
		}
	}

	if sessionCookie == "" {
		return "", "", errors.New("校园网登录未返回有效会话")
	}

	// Verify dashboard access immediately to confirm credentials and captcha.
	dashHTML, finalURL, err := c.fetchText(ctx, state.BaseURL, sessionCookie, state.Mode, "/Self/dashboard", nil, false)
	if err != nil {
		if errors.Is(err, domain.ErrSessionExpired) {
			return "", "", errors.New("校园网账号、密码或验证码错误")
		}
		return "", "", err
	}
	if isLoginRedirectURL(finalURL) || ParseAccount(dashHTML) == nil {
		return "", "", errors.New("校园网账号、密码或验证码错误")
	}
	return sessionCookie, state.Mode, nil
}

func extractCheckcode(htmlStr string) string {
	if m := checkcodeInputRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		return m[1]
	}
	if m := checkcodeRevRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		return m[1]
	}
	if m := checkcodeVarRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		return m[1]
	}
	return ""
}

func isCaptchaRequired(htmlStr, tip string) bool {
	if tipMentionsCaptcha(tip) {
		return true
	}
	if tag := randomDivTagRe.FindString(htmlStr); tag != "" {
		if randomDivTryTimesRe.MatchString(tag) {
			return true
		}
		return !randomDivHiddenRe.MatchString(tag)
	}
	return !randomDivHiddenRe.MatchString(htmlStr)
}

func looksLikeLoginPage(htmlStr string) bool {
	if strings.TrimSpace(htmlStr) == "" {
		return false
	}
	return extractCheckcode(htmlStr) != "" ||
		randomDivTagRe.MatchString(htmlStr) ||
		extractLoginErrorTip(htmlStr) != ""
}

func extractLoginErrorTip(htmlStr string) string {
	for _, re := range []*regexp.Regexp{loginTipSingleRe, loginTipDoubleRe} {
		if m := re.FindStringSubmatch(htmlStr); len(m) == 2 {
			if cleaned := cleanLoginTip(unescapeJSString(m[1])); cleaned != "" {
				return cleaned
			}
		}
	}
	if m := errorTipInlineRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		if cleaned := cleanLoginTip(m[1]); cleaned != "" {
			return cleaned
		}
	}
	return ""
}

func unescapeJSString(raw string) string {
	if !strings.ContainsRune(raw, '\\') {
		return raw
	}
	var b strings.Builder
	b.Grow(len(raw))
	for i := 0; i < len(raw); i++ {
		if raw[i] != '\\' || i+1 >= len(raw) {
			b.WriteByte(raw[i])
			continue
		}
		i++
		switch raw[i] {
		case 'n', 'r', 't':
			b.WriteByte(' ')
		case '\'', '"', '\\', '/':
			b.WriteByte(raw[i])
		case 'u':
			if i+4 < len(raw) {
				if v, err := strconv.ParseUint(raw[i+1:i+5], 16, 32); err == nil {
					b.WriteRune(rune(v))
					i += 4
					continue
				}
			}
			b.WriteByte('u')
		default:
			b.WriteByte(raw[i])
		}
	}
	return b.String()
}

func cleanLoginTip(raw string) string {
	s := loginHTMLTagRe.ReplaceAllString(raw, " ")
	s = html.UnescapeString(s)
	s = strings.Join(strings.Fields(s), " ")
	s = strings.TrimSpace(s)
	lower := strings.ToLower(s)
	if s == "" || lower == "null" || lower == "undefined" {
		return ""
	}
	runes := []rune(s)
	if len(runes) > 200 {
		s = string(runes[:200])
	}
	return s
}

func tipMentionsCaptcha(tip string) bool {
	lower := strings.ToLower(strings.TrimSpace(tip))
	if lower == "" {
		return false
	}
	return strings.Contains(lower, "验证码") ||
		strings.Contains(lower, "校验码") ||
		strings.Contains(lower, "随机码") ||
		strings.Contains(lower, "图形码") ||
		strings.Contains(lower, "captcha") ||
		strings.Contains(lower, "verification code") ||
		strings.Contains(lower, "verify code") ||
		strings.Contains(lower, "random code") ||
		strings.Contains(lower, "wrong code") ||
		strings.Contains(lower, "code error")
}
