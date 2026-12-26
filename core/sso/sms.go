package sso

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"ustb-manager/core/domain"
)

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
			drainAndClose(chkResp.Body)
		}
	}

	// Fetch block puzzle captcha.
	pReq, err := http.NewRequestWithContext(ctx, http.MethodGet, c.SSOBase+"/idp/captcha/getBlockPuzzle", nil)
	if err != nil {
		return nil, err
	}
	pResp, err := c.HTTPClient.Do(pReq)
	if err != nil {
		return nil, wrapTransportError(ctx, err)
	}
	defer drainAndClose(pResp.Body)

	var puzzle struct {
		Code    any    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			OriginalImageBase64 string `json:"originalImageBase64"`
			JigsawImageBase64   string `json:"jigsawImageBase64"`
			Token               string `json:"token"`
		} `json:"data"`
	}
	if err := readLimitedJSON(pResp, maxSSOJSONBytes, &puzzle, "解析拼图验证码失败"); err != nil {
		return nil, err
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
		return wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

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
	if err := readLimitedJSON(resp, maxSSOJSONBytes, &result, "解析短信发送结果失败"); err != nil {
		return err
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
		return wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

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
	if err := readLimitedJSON(resp, maxSSOJSONBytes, &result, "解析短信认证响应失败"); err != nil {
		return err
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
			return wrapTransportError(ctx, err)
		}
		defer drainAndClose(engResp.Body)
		if err := checkHTTPStatus(engResp, "完成短信登录跳转失败"); err != nil {
			return err
		}
		engHTML, err := readLimitedBody(engResp.Body, maxSSOHTMLBytes)
		if err != nil {
			return err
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
	validatedNext, err := c.resolveAndValidateURL(nextURL, c.SSOBase)
	if err != nil {
		return err
	}
	finalReq, err := http.NewRequestWithContext(ctx, http.MethodGet, validatedNext.String(), nil)
	if err != nil {
		return err
	}
	finalResp, err := c.HTTPClient.Do(finalReq)
	if err != nil {
		return wrapTransportError(ctx, err)
	}
	defer drainAndClose(finalResp.Body)
	if err := checkHTTPStatus(finalResp, "完成短信登录跳转失败"); err != nil {
		return err
	}
	bodyHTML, err := readLimitedBody(finalResp.Body, maxSSOHTMLBytes)
	if err != nil {
		return err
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
