package sso

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"ustb-manager/core/domain"
)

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
		return nil, wrapTransportError(ctx, err)
	}
	defer drainAndClose(qrResp.Body)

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
	if err := readLimitedJSON(qrResp, maxSSOJSONBytes, &qrMeta, "解析二维码初始化响应失败"); err != nil {
		return nil, err
	}
	if fmt.Sprint(qrMeta.Code) != "200" {
		return nil, fmt.Errorf("获取微信登录二维码失败: %s", qrMeta.Message)
	}

	qrPageBase := qrMeta.Data.URL
	if qrPageBase == "" {
		qrPageBase = c.SISBase + "/connect/qrpage"
	}
	pageURL, err := c.resolveAndValidateURL(qrPageBase, c.SISBase)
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
		return nil, wrapTransportError(ctx, err)
	}
	defer drainAndClose(pageResp.Body)
	if err := checkHTTPStatus(pageResp, "获取微信二维码页面失败"); err != nil {
		return nil, err
	}
	pageHTML, err := readLimitedBody(pageResp.Body, maxSSOHTMLBytes)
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
		return nil, wrapTransportError(ctx, err)
	}
	defer drainAndClose(imgResp.Body)
	if err := checkHTTPStatus(imgResp, "获取微信二维码图片失败"); err != nil {
		return nil, err
	}
	if strings.Contains(strings.ToLower(imgResp.Header.Get("Content-Type")), "text/html") {
		return nil, &domain.UpstreamError{StatusCode: imgResp.StatusCode, Message: "学校返回了非图片格式的二维码响应"}
	}
	imgBytes, err := readLimitedBody(imgResp.Body, maxSSOImageBytes)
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
// Because /connect/state is a pure read and mobile OSes frequently abort idle pooled sockets
// when the user switches to WeChat to scan, a single stale-connection retry is performed on a fresh dial.
func (c *Client) PollQR(ctx context.Context, sid string) (*domain.QRPollResult, error) {
	if strings.TrimSpace(sid) == "" {
		return nil, domain.ErrInvalidInput
	}
	stateURL := fmt.Sprintf("%s/connect/state?sid=%s", c.SISBase, url.QueryEscape(sid))

	var (
		resp *http.Response
		err  error
	)
	for attempt := 0; attempt < 2; attempt++ {
		req, reqErr := http.NewRequestWithContext(ctx, http.MethodGet, stateURL, nil)
		if reqErr != nil {
			return nil, reqErr
		}
		resp, err = c.HTTPClient.Do(req)
		if err == nil {
			break
		}
		if attempt == 0 && (ctx == nil || ctx.Err() == nil) {
			c.HTTPClient.CloseIdleConnections()
			continue
		}
		return nil, wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

	var payload struct {
		Code    int    `json:"code"`
		Data    string `json:"data"`
		Message string `json:"message"`
	}
	if err := readLimitedJSON(resp, maxSSOJSONBytes, &payload, "解析扫码状态失败"); err != nil {
		return nil, err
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
	}
	u, err := c.resolveAndValidateURL(target, c.SSOBase)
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
		return wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)
	if err := checkHTTPStatus(resp, "完成微信登录跳转失败"); err != nil {
		return err
	}
	body, err := readLimitedBody(resp.Body, maxSSOHTMLBytes)
	if err != nil {
		return err
	}
	return c.finishAuthDestination(ctx, body)
}
