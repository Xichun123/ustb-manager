package wifi

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"ustb-manager/core/domain"
)

var (
	checkcodeInputRe  = regexp.MustCompile(`(?i)name=["']checkcode["'][^>]*value=["']([^"']+)["']`)
	checkcodeRevRe    = regexp.MustCompile(`(?i)value=["']([^"']+)["'][^>]*name=["']checkcode["']`)
	checkcodeVarRe    = regexp.MustCompile(`checkcode\s*=\s*["']([^"']+)["']`)
	randomDivHiddenRe = regexp.MustCompile(`(?is)<div[^>]*class=["'][^"']*\bhide\b[^"']*["'][^>]*id=["']randomDiv["']|<div[^>]*id=["']randomDiv["'][^>]*class=["'][^"']*\bhide\b[^"']*["']`)
)

// StartLoginChallenge fetches checkcode and optional captcha PNG from campus self-service.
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

	finalURL := ""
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

	captchaRequired := !randomDivHiddenRe.MatchString(htmlStr)
	captchaBase64 := ""
	if captchaRequired {
		captchaURL := buildWifiURL(base, "/Self/login/randomCode", mode == "webvpn", url.Values{
			"t": {strconv.FormatInt(beijingNow().UnixMilli(), 10)},
		})
		capReq, err := http.NewRequestWithContext(ctx, http.MethodGet, captchaURL, nil)
		if err != nil {
			return nil, nil, err
		}
		capResp, err := hc.Do(capReq)
		if err != nil {
			return nil, nil, wrapWifiTransportError(ctx, err)
		}
		capBytes, rErr := io.ReadAll(io.LimitReader(capResp.Body, maxWifiChallengeBytes))
		drainAndClose(capResp.Body)
		if rErr != nil {
			return nil, nil, wrapWifiTransportError(ctx, rErr)
		}
		if capResp.StatusCode >= 500 {
			return nil, nil, fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, capResp.StatusCode)
		}
		if capResp.StatusCode == http.StatusOK && len(capBytes) > 0 {
			captchaBase64 = "data:image/png;base64," + base64.StdEncoding.EncodeToString(capBytes)
		}
	}

	u, _ := url.Parse(loginURL)
	cookieVal := extractSessionCookie(jar.Cookies(u), mode)
	verifyURL := buildWifiURL(base, "/Self/login/verify", mode == "webvpn", nil)

	state := &ChallengeState{
		Mode:            mode,
		BaseURL:         base,
		Cookie:          cookieVal,
		Checkcode:       checkcode,
		CaptchaRequired: captchaRequired,
		VerifyURL:       verifyURL,
		Referer:         loginURL,
		CreatedAt:       beijingNow(),
	}
	ch := &domain.WifiLoginChallenge{
		Mode:            mode,
		CaptchaRequired: captchaRequired,
		CaptchaBase64:   captchaBase64,
	}
	return ch, state, nil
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
		jar.SetCookies(verifyU, parseCookiesForJar(state.Cookie, state.Mode))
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
	req.Header.Set("Referer", state.Referer)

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

	sessionCookie := extractSessionCookie(resp.Cookies(), state.Mode)
	if sessionCookie == "" {
		sessionCookie = extractSessionCookie(jar.Cookies(verifyU), state.Mode)
	}
	if sessionCookie == "" {
		sessionCookie = state.Cookie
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
