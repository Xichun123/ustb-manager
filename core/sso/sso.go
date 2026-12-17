package sso

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"regexp"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

const (
	DefaultSSOBase  = "https://sso.ustb.edu.cn"
	DefaultSISBase  = "https://sis.ustb.edu.cn"
	DefaultBYYTBase = "https://byyt.ustb.edu.cn"
	BYYTClientID    = "YW2025006"
	BYYTRedirectURI = "https://byyt.ustb.edu.cn/oauth/login/code"
	BYYTOAuthState  = "null"
)

var (
	sidRegex           = regexp.MustCompile(`sid\s*=\s*["']?([A-Za-z0-9_-]{16,64})["']?`)
	actionTypeRegex    = regexp.MustCompile(`var\s+actionType\s*=\s*["']([^"']+)["']`)
	locationValueRegex = regexp.MustCompile(`var\s+locationValue\s*=\s*["']([^"']+)["']`)
	redirectURLRegex   = regexp.MustCompile(`(?i)(?:location(?:\.href)?\s*=\s*["']([^"']+)["']|action\s*=\s*["']([^"']+)["'])`)
)

// Client performs pure-HTTP USTB SSO authentication (WeChat QR and SMS + block puzzle captcha)
// without requiring a browser or WebView.
type Client struct {
	SSOBase    string
	SISBase    string
	HTTPClient *http.Client
}

// NewClient creates a new SSO client with an isolated in-memory cookie jar.
func NewClient(ssoBase, sisBase string, httpClient *http.Client) (*Client, error) {
	if ssoBase == "" {
		ssoBase = DefaultSSOBase
	}
	if sisBase == "" {
		sisBase = DefaultSISBase
	}
	if httpClient == nil {
		jar, err := cookiejar.New(nil)
		if err != nil {
			return nil, err
		}
		httpClient = &http.Client{
			Jar:     jar,
			Timeout: 25 * time.Second,
		}
	} else if httpClient.Jar == nil {
		jar, err := cookiejar.New(nil)
		if err != nil {
			return nil, err
		}
		cloned := *httpClient
		cloned.Jar = jar
		httpClient = &cloned
	}
	return &Client{
		SSOBase:    strings.TrimRight(ssoBase, "/"),
		SISBase:    strings.TrimRight(sisBase, "/"),
		HTTPClient: httpClient,
	}, nil
}

// CookiesFor extracts all cookies stored for the given target URL.
func (c *Client) CookiesFor(rawURL string) map[string]string {
	u, err := url.Parse(rawURL)
	if err != nil || c.HTTPClient == nil || c.HTTPClient.Jar == nil {
		return nil
	}
	out := make(map[string]string)
	for _, ck := range c.HTTPClient.Jar.Cookies(u) {
		if ck.Name != "" && ck.Value != "" {
			out[ck.Name] = ck.Value
		}
	}
	return out
}

func (c *Client) bootstrapLCK(ctx context.Context, clientID, redirectURI string) (string, error) {
	if clientID == "" {
		clientID = BYYTClientID
	}
	if redirectURI == "" {
		redirectURI = BYYTRedirectURI
	}

	authURL, err := url.Parse(c.SSOBase + "/idp/authCenter/authenticate")
	if err != nil {
		return "", err
	}
	q := authURL.Query()
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("login_return", "true")
	q.Set("state", BYYTOAuthState)
	q.Set("response_type", "code")
	authURL.RawQuery = q.Encode()

	noRedirect := *c.HTTPClient
	noRedirect.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, authURL.String(), nil)
	if err != nil {
		return "", err
	}
	resp, err := noRedirect.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()

	loc := resp.Header.Get("Location")
	if loc == "" {
		return "", fmt.Errorf("统一身份认证入口未返回跳转地址 (%d)", resp.StatusCode)
	}
	lck := extractParamFromLocation(loc, "lck")
	if lck == "" {
		return "", errors.New("未能从统一身份认证跳转地址中提取会话标识")
	}
	return lck, nil
}

// queryAuthMethods initializes SSO auth method metadata and returns a map of moduleCode -> authChainCode.
func (c *Client) queryAuthMethods(ctx context.Context, lck, clientID string) map[string]string {
	chains := make(map[string]string)
	body, _ := json.Marshal(map[string]string{
		"lck":      lck,
		"entityId": clientID,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.SSOBase+"/idp/authn/queryAuthMethods", bytes.NewReader(body))
	if err != nil {
		return chains
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return chains
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return chains
	}
	var payload any
	if err := json.Unmarshal(raw, &payload); err != nil {
		return chains
	}
	collectAuthChains(payload, chains)
	return chains
}

func collectAuthChains(node any, out map[string]string) {
	switch v := node.(type) {
	case map[string]any:
		mod, _ := v["moduleCode"].(string)
		if mod == "" {
			mod, _ = v["authModuleCode"].(string)
		}
		chain, _ := v["authChainCode"].(string)
		if mod != "" && chain != "" {
			out[mod] = chain
		}
		for _, child := range v {
			collectAuthChains(child, out)
		}
	case []any:
		for _, item := range v {
			collectAuthChains(item, out)
		}
	}
}

// finishAuthDestination mirrors USTB-SSO's AuthProcedureBase._complete_auth:
// SSO auth endpoints return an HTML handoff page containing JS variables
// `var actionType = "GET"; var locationValue = "<url-encoded-target>";`.
// Decoding and requesting that destination lands on byyt.ustb.edu.cn/oauth/login/code
// and plants the BYYT session cookies into the jar.
func (c *Client) finishAuthDestination(ctx context.Context, body []byte) error {
	text := string(body)

	// 1. Primary USTB-SSO JS handoff format: var actionType / var locationValue
	if locMatch := locationValueRegex.FindStringSubmatch(text); len(locMatch) >= 2 {
		actionType := "GET"
		if actMatch := actionTypeRegex.FindStringSubmatch(text); len(actMatch) >= 2 {
			actionType = strings.ToUpper(strings.TrimSpace(decodeSSOHandoffValue(actMatch[1])))
		}
		target := strings.TrimSpace(decodeSSOHandoffValue(locMatch[1]))
		if target == "" {
			return errors.New("认证跳转目标地址为空")
		}
		if actionType != "" && actionType != http.MethodGet {
			return fmt.Errorf("不支持的认证跳转方式: %s", actionType)
		}
		return c.followURL(ctx, target)
	}

	// 2. Fallback: generic location.href or form action handoff
	if m := redirectURLRegex.FindSubmatch(body); len(m) >= 2 {
		target := string(m[1])
		if target == "" && len(m) >= 3 {
			target = string(m[2])
		}
		target = strings.TrimSpace(decodeSSOHandoffValue(target))
		if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
			return c.followURL(ctx, target)
		}
	}
	return nil
}

func (c *Client) followURL(ctx context.Context, target string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 128*1024))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("教务系统认证落地失败 (%d)", resp.StatusCode)
	}
	return nil
}

func decodeSSOHandoffValue(raw string) string {
	decoded := raw
	if unq, err := url.QueryUnescape(decoded); err == nil {
		decoded = unq
	}
	return html.UnescapeString(decoded)
}

// StartQR initializes a pure-HTTP WeChat QR login challenge and returns the PNG QR image.
func (c *Client) StartQR(ctx context.Context, clientID, redirectURI string) (*domain.QRChallenge, error) {
	if clientID == "" {
		clientID = BYYTClientID
	}
	lck, err := c.bootstrapLCK(ctx, clientID, redirectURI)
	if err != nil {
		return nil, err
	}
	// Follow USTB-SSO open_auth sequence before fetching WeChat QR metadata.
	_ = c.queryAuthMethods(ctx, lck, clientID)

	bodyBytes, _ := json.Marshal(map[string]string{
		"entityId": clientID,
		"lck":      lck,
	})
	qrReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.SSOBase+"/idp/authn/getMicroQr", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	qrReq.Header.Set("Content-Type", "application/json")
	qrResp, err := c.HTTPClient.Do(qrReq)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer qrResp.Body.Close()

	var qrMeta struct {
		Code    any    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			AppID       string `json:"appId"`
			ReturnURL   string `json:"returnUrl"`
			URL         string `json:"url"`
			RandomToken string `json:"randomToken"`
		} `json:"data"`
	}
	if err := json.NewDecoder(qrResp.Body).Decode(&qrMeta); err != nil {
		return nil, fmt.Errorf("解析二维码初始化响应失败: %w", err)
	}
	if fmt.Sprint(qrMeta.Code) != "200" {
		return nil, fmt.Errorf("获取微信登录二维码失败: %s", qrMeta.Message)
	}

	qrPageBase := qrMeta.Data.URL
	if qrPageBase == "" {
		qrPageBase = c.SISBase + "/connect/qrpage"
	}
	pageURL, err := url.Parse(qrPageBase)
	if err != nil {
		return nil, err
	}
	pq := pageURL.Query()
	pq.Set("appid", qrMeta.Data.AppID)
	pq.Set("return_url", qrMeta.Data.ReturnURL)
	pq.Set("rand_token", qrMeta.Data.RandomToken)
	pq.Set("embed_flag", "1")
	pageURL.RawQuery = pq.Encode()

	pageReq, err := http.NewRequestWithContext(ctx, http.MethodGet, pageURL.String(), nil)
	if err != nil {
		return nil, err
	}
	pageResp, err := c.HTTPClient.Do(pageReq)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer pageResp.Body.Close()
	pageHTML, err := io.ReadAll(io.LimitReader(pageResp.Body, 256*1024))
	if err != nil {
		return nil, err
	}
	matches := sidRegex.FindSubmatch(pageHTML)
	if len(matches) < 2 {
		return nil, errors.New("未能解析二维码会话标识")
	}
	sid := string(matches[1])

	imgURL := fmt.Sprintf("%s/connect/qrimg?sid=%s", c.SISBase, url.QueryEscape(sid))
	imgReq, err := http.NewRequestWithContext(ctx, http.MethodGet, imgURL, nil)
	if err != nil {
		return nil, err
	}
	imgResp, err := c.HTTPClient.Do(imgReq)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer imgResp.Body.Close()
	imgBytes, err := io.ReadAll(io.LimitReader(imgResp.Body, 512*1024))
	if err != nil {
		return nil, err
	}
	if len(imgBytes) == 0 {
		return nil, errors.New("学校返回了空的二维码图片")
	}

	return &domain.QRChallenge{
		SID:           sid,
		LCK:           lck,
		AppID:         qrMeta.Data.AppID,
		RandomToken:   qrMeta.Data.RandomToken,
		ReturnURL:     qrMeta.Data.ReturnURL,
		QRImageBase64: "data:image/png;base64," + base64.StdEncoding.EncodeToString(imgBytes),
	}, nil
}

// PollQR checks the current WeChat scan state once.
func (c *Client) PollQR(ctx context.Context, sid string) (*domain.QRPollResult, error) {
	if strings.TrimSpace(sid) == "" {
		return nil, domain.ErrInvalidInput
	}
	stateURL := fmt.Sprintf("%s/connect/state?sid=%s", c.SISBase, url.QueryEscape(sid))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, stateURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()

	var payload struct {
		Code    int    `json:"code"`
		Data    string `json:"data"`
		Message string `json:"message"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("解析扫码状态失败: %w", err)
	}

	switch payload.Code {
	case 1:
		return &domain.QRPollResult{Status: "confirmed", AuthCode: payload.Data, Message: "已确认，正在建立教务会话"}, nil
	case 2:
		return &domain.QRPollResult{Status: "scanned", Message: "已扫码，请在微信端点击确认"}, nil
	case 3, 202:
		return &domain.QRPollResult{Status: "expired", Message: "二维码已过期，请刷新"}, nil
	case 4:
		return &domain.QRPollResult{Status: "pending", Message: "请使用微信扫一扫登录"}, nil
	default:
		msg := strings.TrimSpace(payload.Message)
		if msg == "" {
			msg = fmt.Sprintf("扫码状态异常 (%d)", payload.Code)
		}
		return nil, errors.New(msg)
	}
}

// CompleteQR exchanges a confirmed WeChat authCode through ReturnURL (thirdPartyAuthEngine)
// and executes the JS handoff (`var actionType` / `var locationValue`) so BYYT cookies land in the jar.
func (c *Client) CompleteQR(ctx context.Context, ch *domain.QRChallenge, authCode string) error {
	if ch == nil || strings.TrimSpace(authCode) == "" {
		return domain.ErrInvalidInput
	}

	target := strings.TrimSpace(ch.ReturnURL)
	if target == "" {
		target = c.SSOBase + "/idp/authCenter/thirdPartyAuthEngine"
	} else if strings.HasPrefix(target, "/") {
		target = c.SSOBase + target
	}
	u, err := url.Parse(target)
	if err != nil {
		return err
	}
	q := u.Query()
	if q.Get("thirdPartyAuthCode") == "" {
		q.Set("thirdPartyAuthCode", "microQr")
	}
	if q.Get("lck") == "" && ch.LCK != "" {
		q.Set("lck", ch.LCK)
	}
	q.Set("appid", ch.AppID)
	q.Set("auth_code", authCode)
	q.Set("rand_token", ch.RandomToken)
	u.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return err
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("完成微信登录跳转失败 (%d)", resp.StatusCode)
	}
	return c.finishAuthDestination(ctx, body)
}

// StartSMS initializes an SMS login session and fetches the block-puzzle captcha images for user slider verification.
func (c *Client) StartSMS(ctx context.Context, clientID, redirectURI string) (*domain.SMSChallenge, error) {
	if clientID == "" {
		clientID = BYYTClientID
	}
	lck, err := c.bootstrapLCK(ctx, clientID, redirectURI)
	if err != nil {
		return nil, err
	}

	chains := c.queryAuthMethods(ctx, lck, clientID)
	authChainCode := chains["userAndSms"]

	// Check SMS captcha endpoint as part of standard SSO flow.
	if chkReq, err := http.NewRequestWithContext(ctx, http.MethodGet, c.SSOBase+"/idp/captcha/checkOpen?type=sms", nil); err == nil {
		if chkResp, err := c.HTTPClient.Do(chkReq); err == nil {
			_, _ = io.Copy(io.Discard, io.LimitReader(chkResp.Body, 32*1024))
			_ = chkResp.Body.Close()
		}
	}

	// Fetch block puzzle captcha.
	pReq, err := http.NewRequestWithContext(ctx, http.MethodGet, c.SSOBase+"/idp/captcha/getBlockPuzzle", nil)
	if err != nil {
		return nil, err
	}
	pResp, err := c.HTTPClient.Do(pReq)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer pResp.Body.Close()

	var puzzle struct {
		Code    any    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			OriginalImageBase64 string `json:"originalImageBase64"`
			JigsawImageBase64   string `json:"jigsawImageBase64"`
			Token               string `json:"token"`
		} `json:"data"`
	}
	if err := json.NewDecoder(pResp.Body).Decode(&puzzle); err != nil {
		return nil, fmt.Errorf("解析拼图验证码失败: %w", err)
	}
	if fmt.Sprint(puzzle.Code) != "200" || puzzle.Data.Token == "" {
		msg := strings.TrimSpace(puzzle.Message)
		if msg == "" {
			msg = "获取滑动拼图验证码失败"
		}
		return nil, errors.New(msg)
	}

	return &domain.SMSChallenge{
		LCK:                 lck,
		AuthChainCode:       authChainCode,
		CaptchaToken:        puzzle.Data.Token,
		OriginalImageBase64: ensureDataURI(puzzle.Data.OriginalImageBase64),
		JigsawImageBase64:   ensureDataURI(puzzle.Data.JigsawImageBase64),
	}, nil
}

// SendSMSCode submits the user-solved slider coordinates (x, y) to trigger an SMS verification code.
func (c *Client) SendSMSCode(ctx context.Context, ch *domain.SMSChallenge, phone string, x, y int) error {
	phone = strings.TrimSpace(phone)
	if ch == nil || phone == "" || ch.LCK == "" || ch.CaptchaToken == "" {
		return domain.ErrInvalidInput
	}
	if y == 0 {
		y = 5
	}
	pointJSON, _ := json.Marshal(map[string]int{"x": x, "y": y})
	body, _ := json.Marshal(map[string]string{
		"loginName": phone,
		"pointJson": string(pointJSON),
		"token":     ch.CaptchaToken,
		"lck":       ch.LCK,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.SSOBase+"/idp/authn/sendSmsMsg", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()

	var result struct {
		Code    any    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			Code    any    `json:"code"`
			Message string `json:"message"`
			Data    struct {
				Code    any    `json:"code"`
				Message string `json:"message"`
			} `json:"data"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return fmt.Errorf("解析短信发送结果失败: %w", err)
	}

	innerCode := fmt.Sprint(result.Data.Data.Code)
	if innerCode == "" || innerCode == "<nil>" {
		innerCode = fmt.Sprint(result.Data.Code)
	}
	if innerCode == "" || innerCode == "<nil>" {
		innerCode = fmt.Sprint(result.Code)
	}
	if innerCode == "200" {
		return nil
	}
	if innerCode == "5054" {
		return errors.New("拼图验证未通过，请刷新后重试")
	}
	if innerCode == "201" {
		return errors.New("短信发送过于频繁，请稍后再试")
	}
	for _, msg := range []string{result.Data.Data.Message, result.Data.Message, result.Message} {
		if strings.TrimSpace(msg) != "" {
			return errors.New(strings.TrimSpace(msg))
		}
	}
	return fmt.Errorf("短信验证码发送失败 (%s)", innerCode)
}

// VerifySMS verifies the SMS code, posts loginToken to authnEngine, and completes the JS handoff into BYYT.
func (c *Client) VerifySMS(ctx context.Context, ch *domain.SMSChallenge, clientID, phone, smsCode string) error {
	phone = strings.TrimSpace(phone)
	smsCode = strings.TrimSpace(smsCode)
	if ch == nil || phone == "" || smsCode == "" {
		return domain.ErrInvalidInput
	}
	if clientID == "" {
		clientID = BYYTClientID
	}

	body, _ := json.Marshal(map[string]any{
		"authModuleCode": "userAndSms",
		"authChainCode":  ch.AuthChainCode,
		"entityId":       clientID,
		"requestType":    "chain_type",
		"lck":            ch.LCK,
		"authPara": map[string]string{
			"loginName":  phone,
			"smsCode":    smsCode,
			"verifyCode": "",
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.SSOBase+"/idp/authn/authExecute", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()

	var result struct {
		Code       any    `json:"code"`
		Message    string `json:"message"`
		LoginToken string `json:"loginToken"`
		Data       struct {
			Code        any    `json:"code"`
			Message     string `json:"message"`
			RedirectURL string `json:"redirectUrl"`
			URL         string `json:"url"`
			LoginToken  string `json:"loginToken"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return fmt.Errorf("解析短信认证响应失败: %w", err)
	}
	code := fmt.Sprint(result.Code)
	if code != "200" && code != "0" {
		msg := strings.TrimSpace(result.Message)
		if msg == "" {
			msg = strings.TrimSpace(result.Data.Message)
		}
		if msg == "" {
			msg = "短信验证码校验失败"
		}
		return errors.New(msg)
	}

	loginToken := strings.TrimSpace(result.LoginToken)
	if loginToken == "" {
		loginToken = strings.TrimSpace(result.Data.LoginToken)
	}
	if loginToken != "" {
		form := url.Values{"loginToken": {loginToken}}
		engReq, err := http.NewRequestWithContext(
			ctx,
			http.MethodPost,
			c.SSOBase+"/idp/authCenter/authnEngine?locale=zh-CN",
			strings.NewReader(form.Encode()),
		)
		if err != nil {
			return err
		}
		engReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		engResp, err := c.HTTPClient.Do(engReq)
		if err != nil {
			return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
		}
		defer engResp.Body.Close()
		engHTML, err := io.ReadAll(io.LimitReader(engResp.Body, 256*1024))
		if err != nil {
			return err
		}
		if engResp.StatusCode >= 400 {
			return fmt.Errorf("完成短信登录跳转失败 (%d)", engResp.StatusCode)
		}
		return c.finishAuthDestination(ctx, engHTML)
	}

	nextURL := strings.TrimSpace(result.Data.RedirectURL)
	if nextURL == "" {
		nextURL = strings.TrimSpace(result.Data.URL)
	}
	if nextURL == "" {
		return errors.New("短信认证成功但未返回登录令牌或跳转地址")
	}
	finalReq, err := http.NewRequestWithContext(ctx, http.MethodGet, nextURL, nil)
	if err != nil {
		return err
	}
	finalResp, err := c.HTTPClient.Do(finalReq)
	if err != nil {
		return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer finalResp.Body.Close()
	bodyHTML, _ := io.ReadAll(io.LimitReader(finalResp.Body, 256*1024))
	if finalResp.StatusCode >= 400 {
		return fmt.Errorf("完成短信登录跳转失败 (%d)", finalResp.StatusCode)
	}
	return c.finishAuthDestination(ctx, bodyHTML)
}

func ensureDataURI(b64 string) string {
	trimmed := strings.TrimSpace(b64)
	if trimmed == "" || strings.HasPrefix(trimmed, "data:image/") {
		return trimmed
	}
	return "data:image/png;base64," + trimmed
}

func extractParamFromLocation(location, key string) string {
	normalized := strings.ReplaceAll(location, "/#/", "/")
	if idx := strings.Index(normalized, "?"); idx >= 0 {
		if vals, err := url.ParseQuery(normalized[idx+1:]); err == nil {
			if v := vals.Get(key); v != "" {
				return v
			}
		}
	}
	if u, err := url.Parse(normalized); err == nil {
		if v := u.Query().Get(key); v != "" {
			return v
		}
	}
	return ""
}
