package wifi

import (
	"context"
	"crypto/md5"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

const (
	DefaultDirectBaseURL = "https://zifuwu.ustb.edu.cn"
	webVPNQueryKey       = "vpn-12-o2-zifuwu.ustb.edu.cn"
)

var (
	checkcodeInputRe   = regexp.MustCompile(`(?i)name=["']checkcode["'][^>]*value=["']([^"']+)["']`)
	checkcodeRevRe     = regexp.MustCompile(`(?i)value=["']([^"']+)["'][^>]*name=["']checkcode["']`)
	checkcodeVarRe     = regexp.MustCompile(`checkcode\s*=\s*["']([^"']+)["']`)
	randomDivHiddenRe  = regexp.MustCompile(`(?is)<div[^>]*class=["'][^"']*\bhide\b[^"']*["'][^>]*id=["']randomDiv["']|<div[^>]*id=["']randomDiv["'][^>]*class=["'][^"']*\bhide\b[^"']*["']`)
	csrfTokenRe        = regexp.MustCompile(`(?i)(?:ajaxCsrfToken|csrfToken)["']?\s*[:=]\s*(?:["']\s*\+\s*)?["']([A-Za-z0-9_-]{8,128})["']`)
	macCleanRe         = regexp.MustCompile(`[^0-9A-Fa-f]`)
)

// ChallengeState holds server-side or client-side ephemeral captcha state before login verification.
type ChallengeState struct {
	Token           string
	Mode            string // direct | webvpn
	BaseURL         string
	Cookie          string
	Checkcode       string
	CaptchaRequired bool
	VerifyURL       string
	Referer         string
	CreatedAt       time.Time
}

// Client communicates with USTB Campus WiFi Self-Service (direct on-campus or HTTPS WebVPN off-campus).
type Client struct {
	DirectBaseURL string
	WebVPNBaseURL string
	PortalURL     string
	HTTPClient    *http.Client
}

// NewClient constructs a Campus WiFi client supporting both direct and WebVPN endpoints.
func NewClient(directBaseURL, webVPNBaseURL string, httpClient *http.Client) *Client {
	if strings.TrimSpace(directBaseURL) == "" {
		directBaseURL = DefaultDirectBaseURL
	}
	if strings.TrimSpace(webVPNBaseURL) == "" {
		webVPNBaseURL = strings.TrimRight(ConvertToWebVPN(DefaultDirectBaseURL+"/"), "/")
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second}
	}
	return &Client{
		DirectBaseURL: strings.TrimRight(directBaseURL, "/"),
		WebVPNBaseURL: strings.TrimRight(webVPNBaseURL, "/"),
		PortalURL:     DefaultPortalURL,
		HTTPClient:    httpClient,
	}
}

// StartLoginChallenge fetches checkcode and optional captcha PNG from campus self-service.
// When preferMode is explicitly "direct" or "webvpn", only that channel is tried so real diagnostics are never masked.
func (c *Client) StartLoginChallenge(ctx context.Context, preferMode string) (*domain.WifiLoginChallenge, *ChallengeState, error) {
	switch strings.TrimSpace(preferMode) {
	case "direct":
		ch, state, err := c.startLoginChallengeMode(ctx, "direct")
		if err != nil {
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
		ch, state, directErr := c.startLoginChallengeMode(ctx, "direct")
		if directErr == nil {
			return ch, state, nil
		}
		ch, state, vpnErr := c.startLoginChallengeMode(ctx, "webvpn")
		if vpnErr == nil {
			return ch, state, nil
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

	base := c.DirectBaseURL
	if mode == "webvpn" {
		base = c.WebVPNBaseURL
	}

	loginURL := buildWifiURL(base, "/Self/login/", mode == "webvpn", nil)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, loginURL, nil)
	if err != nil {
		return nil, nil, err
	}
	resp, err := hc.Do(req)
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()
	htmlBytes, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, nil, err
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
	captchaURL := buildWifiURL(base, "/Self/login/randomCode", mode == "webvpn", url.Values{"t": {strconv.FormatInt(time.Now().UnixMilli(), 10)}})
	if capReq, err := http.NewRequestWithContext(ctx, http.MethodGet, captchaURL, nil); err == nil {
		if capResp, err := hc.Do(capReq); err == nil {
			capBytes, rErr := io.ReadAll(io.LimitReader(capResp.Body, 256*1024))
			capResp.Body.Close()
			if rErr == nil && len(capBytes) > 0 && capResp.StatusCode == http.StatusOK {
				captchaBase64 = "data:image/png;base64," + base64.StdEncoding.EncodeToString(capBytes)
			}
		} else if captchaRequired {
			return nil, nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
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
		CreatedAt:       time.Now(),
	}
	ch := &domain.WifiLoginChallenge{
		Mode:            mode,
		CaptchaRequired: captchaRequired,
		CaptchaBase64:   captchaBase64,
	}
	return ch, state, nil
}

// HashPassword computes the MD5 hex digest expected by USTB Campus WiFi Self-Service.
func HashPassword(password string) string {
	sum := md5.Sum([]byte(password))
	return hex.EncodeToString(sum[:])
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
	if state.Cookie != "" {
		req.Header.Set("Cookie", buildCookieHeader(state.Cookie, state.Mode))
	}

	resp, err := hc.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 256*1024))
	if resp.StatusCode >= 400 {
		return "", "", fmt.Errorf("校园网登录失败 (%d)", resp.StatusCode)
	}

	u, _ := url.Parse(state.VerifyURL)
	sessionCookie := extractSessionCookie(jar.Cookies(u), state.Mode)
	if sessionCookie == "" {
		sessionCookie = state.Cookie
	}
	if sessionCookie == "" {
		return "", "", errors.New("校园网登录未返回有效会话")
	}

	// Verify dashboard access immediately to confirm credentials and captcha.
	dashHTML, finalURL, err := c.fetchText(ctx, state.BaseURL, sessionCookie, state.Mode, "/Self/dashboard", nil, false)
	if err != nil {
		return "", "", err
	}
	if strings.Contains(strings.ToLower(finalURL), "/self/login") || ParseAccount(dashHTML) == nil {
		return "", "", errors.New("校园网账号、密码或验证码错误")
	}
	return sessionCookie, state.Mode, nil
}

// FetchDashboard retrieves campus network account summary, online/bound devices, bills, and payments.
func (c *Client) FetchDashboard(ctx context.Context, cookie, mode string, year int) (*domain.WifiDashboard, error) {
	if strings.TrimSpace(cookie) == "" {
		return nil, domain.ErrSessionExpired
	}
	if mode == "" {
		mode = "direct"
	}
	if year <= 0 {
		year = time.Now().Year()
	}
	base := c.DirectBaseURL
	if mode == "webvpn" {
		base = c.WebVPNBaseURL
	}

	dashHTML, finalURL, err := c.fetchText(ctx, base, cookie, mode, "/Self/dashboard", nil, false)
	if err != nil {
		return nil, err
	}
	if strings.Contains(strings.ToLower(finalURL), "/self/login") {
		return nil, domain.ErrSessionExpired
	}
	account := ParseAccount(dashHTML)
	if account == nil {
		return nil, domain.ErrSessionExpired
	}

	nowSec := fmt.Sprintf("%.3f", float64(time.Now().UnixMilli())/1000.0)
	nowMs := strconv.FormatInt(time.Now().UnixMilli(), 10)

	onlineDevices := []domain.WifiOnlineDevice{}
	if raw, _, err := c.fetchText(ctx, base, cookie, mode, "/Self/dashboard/getOnlineList", url.Values{
		"t":     {nowSec},
		"order": {"asc"},
		"_":     {nowMs},
	}, true); err == nil {
		onlineDevices = ParseOnlineDevices(raw)
	}

	boundDevices := []domain.WifiBoundDevice{}
	if raw, _, err := c.fetchText(ctx, base, cookie, mode, "/Self/service/getMacList", url.Values{
		"pageSize":   {"100"},
		"pageNumber": {"1"},
		"sortName":   {"2"},
		"sortOrder":  {"DESC"},
		"_":          {nowMs},
	}, true); err == nil {
		boundDevices = ParseBoundDevices(raw)
	}

	monthlyBills := []domain.WifiMonthlyBill{}
	if raw, _, err := c.fetchText(ctx, base, cookie, mode, "/Self/bill/getMonthPay", url.Values{
		"pageSize":   {"100"},
		"pageNumber": {"1"},
		"sortName":   {"0"},
		"sortOrder":  {"DESC"},
		"year":       {strconv.Itoa(year)},
		"_":          {nowMs},
	}, true); err == nil {
		monthlyBills = ParseMonthlyBills(raw)
	}

	endDate := time.Now()
	startDate := endDate.AddDate(-1, 0, 0)
	payments := []domain.WifiPaymentRecord{}
	if raw, _, err := c.fetchText(ctx, base, cookie, mode, "/Self/bill/getPayMent", url.Values{
		"pageSize":   {"100"},
		"pageNumber": {"1"},
		"sortName":   {"0"},
		"sortOrder":  {"DESC"},
		"startTime":  {startDate.Format("2006-01-02")},
		"endTime":    {endDate.Format("2006-01-02")},
		"_":          {nowMs},
	}, true); err == nil {
		payments = ParsePayments(raw)
	}

	return &domain.WifiDashboard{
		Mode:          mode,
		Account:       *account,
		OnlineDevices: onlineDevices,
		BoundDevices:  boundDevices,
		MonthlyBills:  monthlyBills,
		Payments:      payments,
	}, nil
}

// UnbindMAC unbinds a MAC address after retrieving the CSRF token from /Self/service/myMac (strictly no auto-retry).
func (c *Client) UnbindMAC(ctx context.Context, cookie, mode, rawMAC string) error {
	if strings.TrimSpace(cookie) == "" {
		return domain.ErrSessionExpired
	}
	clean := strings.ToUpper(macCleanRe.ReplaceAllString(rawMAC, ""))
	if len(clean) != 12 {
		return fmt.Errorf("%w: 无效的设备 MAC 地址", domain.ErrInvalidInput)
	}
	base := c.DirectBaseURL
	if mode == "webvpn" {
		base = c.WebVPNBaseURL
	}
	myMacHTML, _, err := c.fetchText(ctx, base, cookie, mode, "/Self/service/myMac", nil, false)
	if err != nil {
		return err
	}
	csrf := extractCSRFToken(myMacHTML)
	if csrf == "" {
		return errors.New("未能获取校园网解绑安全令牌，请刷新后重试")
	}
	_, _, err = c.fetchText(ctx, base, cookie, mode, "/Self/service/unbindmac", url.Values{
		"mac":           {clean},
		"ajaxCsrfToken": {csrf},
	}, true)
	return err
}

func (c *Client) fetchText(ctx context.Context, base, cookie, mode, path string, query url.Values, acceptJSON bool) (string, string, error) {
	target := buildWifiURL(base, path, mode == "webvpn", query)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Cookie", buildCookieHeader(cookie, mode))
	req.Header.Set("Referer", base)
	if acceptJSON {
		req.Header.Set("Accept", "application/json, text/javascript, */*; q=0.01")
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
	} else {
		req.Header.Set("Accept", "text/html,application/xhtml+xml,*/*;q=0.8")
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	if resp.StatusCode == http.StatusUnauthorized {
		return "", resp.Request.URL.String(), domain.ErrSessionExpired
	}
	if resp.StatusCode >= 500 {
		return "", resp.Request.URL.String(), fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	}
	return string(raw), resp.Request.URL.String(), nil
}

// ParseAccount extracts campus network account info from dashboard HTML (window.user balanced-brace JSON).
func ParseAccount(htmlStr string) *domain.WifiAccount {
	rawJSON := ExtractWindowUserJSON(htmlStr)
	if rawJSON == "" {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(rawJSON), &m); err != nil {
		return nil
	}
	status := strVal(m["userStatus"])
	if status == "" {
		status = "正常"
	}
	pkg := strVal(m["packageName"])
	if pkg == "" {
		pkg = strVal(m["groupName"])
	}
	if pkg == "" {
		pkg = "校园网"
	}
	acc := strVal(m["userName"])
	if acc == "" {
		acc = strVal(m["account"])
	}
	return &domain.WifiAccount{
		Account:         acc,
		BalanceYuan:     floatVal(m["leftMoney"]),
		UsedFlowMB:      floatVal(m["useFlow"]),
		AvailableFlowMB: floatPtrVal(m["leftFlow"]),
		StatusText:      status,
		IsNormal:        strings.Contains(status, "正常") || status == "0",
		PackageName:     pkg,
		ExpireDate:      strVal(m["expireDate"]),
	}
}

// ExtractWindowUserJSON extracts the balanced-brace JSON object passed into `window.user = (function(){...})({...})`.
func ExtractWindowUserJSON(htmlStr string) string {
	anchor := strings.Index(htmlStr, "window.user")
	if anchor < 0 {
		return ""
	}
	searchFrom := anchor
	if idx := strings.Index(htmlStr[anchor:], "})("); idx >= 0 {
		searchFrom = anchor + idx + 3
	}
	relStart := strings.IndexByte(htmlStr[searchFrom:], '{')
	if relStart < 0 {
		return ""
	}
	start := searchFrom + relStart
	depth := 0
	inStr := false
	var quote byte
	escaped := false

	for i := start; i < len(htmlStr); i++ {
		ch := htmlStr[i]
		if inStr {
			if escaped {
				escaped = false
			} else if ch == '\\' {
				escaped = true
			} else if ch == quote {
				inStr = false
			}
			continue
		}
		switch ch {
		case '"', '\'':
			inStr = true
			quote = ch
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return htmlStr[start : i+1]
			}
		}
	}
	return ""
}

// ParseOnlineDevices parses JSON array or rows wrapper of online devices.
func ParseOnlineDevices(raw string) []domain.WifiOnlineDevice {
	rows := extractRows(raw)
	out := make([]domain.WifiOnlineDevice, 0, len(rows))
	for _, m := range rows {
		down := floatVal(m["downFlow"])
		up := floatVal(m["upFlow"])
		total := floatVal(m["useFlow"])
		if total == 0 {
			total = down + up
		}
		loginRaw := strVal(m["loginTime"])
		if ms, err := strconv.ParseInt(loginRaw, 10, 64); err == nil && ms > 1_000_000_000 {
			if ms > 1_000_000_000_000 {
				loginRaw = time.UnixMilli(ms).Format("2006-01-02 15:04")
			} else {
				loginRaw = time.Unix(ms, 0).Format("2006-01-02 15:04")
			}
		}
		out = append(out, domain.WifiOnlineDevice{
			IP:        strVal(m["ip"]),
			MAC:       strVal(m["mac"]),
			LoginTime: loginRaw,
			UsedMB:    total,
			SessionID: strVal(m["sessionId"]),
		})
	}
	return out
}

// ParseBoundDevices parses bound MAC list (supports both Dr.COM 2D array rows and JSON object rows).
func ParseBoundDevices(raw string) []domain.WifiBoundDevice {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiBoundDevice, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: ["onlineFlag", "mac", "terminalInfo", "lastLoginTime", "lastLoginIP", "isDumb", "terminalName"]
			if len(row) < 2 {
				continue
			}
			mac := formatMACAddress(strVal(row[1]))
			if mac == "" {
				continue
			}
			termInfo := ""
			if len(row) > 2 {
				termInfo = strVal(row[2])
			}
			lastTime := ""
			if len(row) > 3 {
				lastTime = strVal(row[3])
			}
			termName := ""
			if len(row) > 6 {
				termName = strVal(row[6])
			}
			name := termName
			if name == "" {
				name = termInfo
			}
			parts := make([]string, 0, 3)
			if strVal(row[0]) == "1" {
				parts = append(parts, "在线")
			}
			if termInfo != "" && termInfo != name {
				parts = append(parts, termInfo)
			}
			if lastTime != "" {
				parts = append(parts, "最近登录 "+lastTime)
			}
			out = append(out, domain.WifiBoundDevice{
				MAC:    mac,
				Name:   name,
				Vendor: strings.Join(parts, " · "),
			})
		case map[string]any:
			mac := formatMACAddress(firstStr(row, "mac", "fldmac"))
			if mac == "" {
				continue
			}
			name := firstStr(row, "name", "fldterminalname", "terminalName", "terminalInfo")
			out = append(out, domain.WifiBoundDevice{
				MAC:    mac,
				Name:   name,
				Vendor: strVal(row["vendor"]),
			})
		}
	}
	return out
}

// ParseMonthlyBills parses monthly campus network bill rows (supports both Dr.COM 2D array rows and object rows).
func ParseMonthlyBills(raw string) []domain.WifiMonthlyBill {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiMonthlyBill, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: [startMs, endMs, package, baseFee, usageFee, durationMin, usedFlowMB, billTimeMs]
			if len(row) < 7 {
				continue
			}
			startDate := formatTimestamp(row[0], "2006-01-02")
			endDate := formatTimestamp(row[1], "2006-01-02")
			month := ""
			if len(startDate) >= 7 {
				month = startDate[:7]
			} else if len(row) > 7 {
				bt := formatTimestamp(row[7], "2006-01")
				month = bt
			}
			amount := round2(floatVal(row[3]) + floatVal(row[4]))
			out = append(out, domain.WifiMonthlyBill{
				Month:     month,
				Amount:    amount,
				UsedMB:    floatVal(row[6]),
				StartDate: startDate,
				EndDate:   endDate,
			})
		case map[string]any:
			out = append(out, domain.WifiMonthlyBill{
				Month:     firstStr(row, "month", "billMonth", "createTime"),
				Amount:    firstFloat(row, "payMoney", "money", "amount"),
				UsedMB:    firstFloat(row, "useFlow", "flow"),
				StartDate: strVal(row["startDate"]),
				EndDate:   strVal(row["endDate"]),
			})
		}
	}
	return out
}

// ParsePayments parses recharge payment records (supports both Dr.COM 2D array rows and object rows).
func ParsePayments(raw string) []domain.WifiPaymentRecord {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiPaymentRecord, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: [payTimeMs, amount, payType, terminal, remark]
			if len(row) < 3 {
				continue
			}
			date := formatTimestamp(row[0], "2006-01-02 15:04")
			method := strVal(row[2])
			terminal := ""
			if len(row) > 3 {
				terminal = strVal(row[3])
			}
			remark := ""
			if len(row) > 4 {
				remark = strVal(row[4])
			}
			if remark == "" && terminal != "" {
				remark = terminal
			}
			out = append(out, domain.WifiPaymentRecord{
				Date:   date,
				Amount: floatVal(row[1]),
				Method: method,
				Remark: remark,
			})
		case map[string]any:
			out = append(out, domain.WifiPaymentRecord{
				Date:   firstStr(row, "payTime", "createTime", "date"),
				Amount: firstFloat(row, "payMoney", "money", "amount"),
				Method: firstStr(row, "payType", "method", "channel"),
				Remark: firstStr(row, "remark", "note"),
			})
		}
	}
	return out
}

func extractRawRowItems(raw string) []any {
	var decoded any
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		return nil
	}
	switch x := decoded.(type) {
	case []any:
		return x
	case map[string]any:
		for _, k := range []string{"rows", "list", "data"} {
			if a, ok := x[k].([]any); ok {
				return a
			}
		}
	}
	return nil
}

func formatMACAddress(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	clean := strings.ToUpper(macCleanRe.ReplaceAllString(s, ""))
	if len(clean) == 12 {
		return fmt.Sprintf("%s-%s-%s-%s-%s-%s", clean[0:2], clean[2:4], clean[4:6], clean[6:8], clean[8:10], clean[10:12])
	}
	return s
}

func formatTimestamp(v any, layout string) string {
	s := strVal(v)
	if s == "" {
		return ""
	}
	if ms, err := strconv.ParseInt(s, 10, 64); err == nil && ms > 1_000_000_000 {
		if ms > 1_000_000_000_000 {
			return time.UnixMilli(ms).Format(layout)
		}
		return time.Unix(ms, 0).Format(layout)
	}
	return s
}

func extractRows(raw string) []map[string]any {
	arr := extractRawRowItems(raw)
	out := make([]map[string]any, 0, len(arr))
	for _, item := range arr {
		if m, ok := item.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func buildWifiURL(base, path string, isWebVPN bool, query url.Values) string {
	u, err := url.Parse(strings.TrimRight(base, "/") + "/" + strings.TrimLeft(path, "/"))
	if err != nil {
		return base + path
	}
	q := u.Query()
	if isWebVPN {
		q.Set(webVPNQueryKey, "")
	}
	for k, vals := range query {
		for _, v := range vals {
			q.Add(k, v)
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func buildCookieHeader(cookie, mode string) string {
	if strings.Contains(cookie, "=") {
		return cookie
	}
	if mode == "webvpn" {
		return "show_vpn=0; show_faq=0; " + WebVPNCookieName + "=" + cookie
	}
	return "JSESSIONID=" + cookie
}

func extractSessionCookie(cookies []*http.Cookie, mode string) string {
	target := "JSESSIONID"
	if mode == "webvpn" {
		target = WebVPNCookieName
	}
	for _, ck := range cookies {
		if ck.Name == target && ck.Value != "" {
			return ck.Value
		}
	}
	return ""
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

func extractCSRFToken(htmlStr string) string {
	if m := csrfTokenRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		return m[1]
	}
	return ""
}

func strVal(v any) string {
	if v == nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x)
	case float64:
		if x == float64(int64(x)) {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	default:
		return strings.TrimSpace(fmt.Sprint(x))
	}
}

func floatPtrVal(v any) *float64 {
	s := strVal(v)
	if s == "" {
		return nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return nil
	}
	return &f
}

func floatVal(v any) float64 {
	if p := floatPtrVal(v); p != nil {
		return *p
	}
	return 0
}

func firstStr(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := strVal(m[k]); s != "" {
			return s
		}
	}
	return ""
}

func firstFloat(m map[string]any, keys ...string) float64 {
	for _, k := range keys {
		if p := floatPtrVal(m[k]); p != nil {
			return *p
		}
	}
	return 0
}
