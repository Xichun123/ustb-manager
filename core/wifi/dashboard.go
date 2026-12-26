package wifi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"

	"ustb-manager/core/domain"
)

// FetchDashboard retrieves campus network account summary, online/bound devices, bills, and payments.
// After verifying the session on /Self/dashboard, the 4 independent telemetry lists are fetched concurrently.
func (c *Client) FetchDashboard(ctx context.Context, cookie, mode string, year int) (*domain.WifiDashboard, error) {
	if strings.TrimSpace(cookie) == "" {
		return nil, domain.ErrSessionExpired
	}
	if mode == "" {
		mode = "direct"
	}
	now := beijingNow()
	if year <= 0 {
		year = now.Year()
	}
	base := c.baseURLForMode(mode)

	dashHTML, finalURL, err := c.fetchText(ctx, base, cookie, mode, "/Self/dashboard", nil, false)
	if err != nil {
		return nil, err
	}
	if isLoginRedirectURL(finalURL) {
		return nil, domain.ErrSessionExpired
	}
	account := ParseAccount(dashHTML)
	if account == nil {
		return nil, domain.ErrSessionExpired
	}

	nowSec := fmt.Sprintf("%.3f", float64(now.UnixMilli())/1000.0)
	nowMs := strconv.FormatInt(now.UnixMilli(), 10)
	startDate := now.AddDate(-1, 0, 0)

	onlineDevices := []domain.WifiOnlineDevice{}
	boundDevices := []domain.WifiBoundDevice{}
	monthlyBills := []domain.WifiMonthlyBill{}
	payments := []domain.WifiPaymentRecord{}

	subCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		wg        sync.WaitGroup
		subErrors [4]error
	)

	runSub := func(idx int, fn func(context.Context) error) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := fn(subCtx); err != nil {
				subErrors[idx] = err
				if errors.Is(err, domain.ErrSessionExpired) {
					cancel()
				}
			}
		}()
	}

	runSub(0, func(qCtx context.Context) error {
		raw, _, err := c.fetchText(qCtx, base, cookie, mode, "/Self/dashboard/getOnlineList", url.Values{
			"t":     {nowSec},
			"order": {"asc"},
			"_":     {nowMs},
		}, true)
		if err != nil {
			return err
		}
		onlineDevices = ParseOnlineDevices(raw)
		return nil
	})

	runSub(1, func(qCtx context.Context) error {
		raw, _, err := c.fetchText(qCtx, base, cookie, mode, "/Self/service/getMacList", url.Values{
			"pageSize":   {"100"},
			"pageNumber": {"1"},
			"sortName":   {"2"},
			"sortOrder":  {"DESC"},
			"_":          {nowMs},
		}, true)
		if err != nil {
			return err
		}
		boundDevices = ParseBoundDevices(raw)
		return nil
	})

	runSub(2, func(qCtx context.Context) error {
		raw, _, err := c.fetchText(qCtx, base, cookie, mode, "/Self/bill/getMonthPay", url.Values{
			"pageSize":   {"100"},
			"pageNumber": {"1"},
			"sortName":   {"0"},
			"sortOrder":  {"DESC"},
			"year":       {strconv.Itoa(year)},
			"_":          {nowMs},
		}, true)
		if err != nil {
			return err
		}
		monthlyBills = ParseMonthlyBills(raw)
		return nil
	})

	runSub(3, func(qCtx context.Context) error {
		raw, _, err := c.fetchText(qCtx, base, cookie, mode, "/Self/bill/getPayMent", url.Values{
			"pageSize":   {"100"},
			"pageNumber": {"1"},
			"sortName":   {"0"},
			"sortOrder":  {"DESC"},
			"startTime":  {startDate.Format("2006-01-02")},
			"endTime":    {now.Format("2006-01-02")},
			"_":          {nowMs},
		}, true)
		if err != nil {
			return err
		}
		payments = ParsePayments(raw)
		return nil
	})

	wg.Wait()

	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	for _, subErr := range subErrors {
		if errors.Is(subErr, domain.ErrSessionExpired) {
			return nil, domain.ErrSessionExpired
		}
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

// UnbindMAC unbinds a MAC address after retrieving the CSRF token from /Self/service/myMac.
// This write operation is strictly single-shot (never auto-retried) and validates both final URLs
// and business response payloads before reporting success.
func (c *Client) UnbindMAC(ctx context.Context, cookie, mode, rawMAC string) error {
	if strings.TrimSpace(cookie) == "" {
		return domain.ErrSessionExpired
	}
	clean := strings.ToUpper(macCleanRe.ReplaceAllString(rawMAC, ""))
	if len(clean) != 12 {
		return fmt.Errorf("%w: 无效的设备 MAC 地址", domain.ErrInvalidInput)
	}
	base := c.baseURLForMode(mode)

	myMacHTML, myMacURL, err := c.fetchText(ctx, base, cookie, mode, "/Self/service/myMac", nil, false)
	if err != nil {
		return err
	}
	if isLoginRedirectURL(myMacURL) {
		return domain.ErrSessionExpired
	}
	csrf := extractCSRFToken(myMacHTML)
	if csrf == "" {
		lower := strings.ToLower(myMacHTML)
		if strings.Contains(lower, "/self/login") || strings.Contains(lower, "checkcode") {
			return domain.ErrSessionExpired
		}
		return errors.New("未能获取校园网解绑安全令牌，请刷新后重试")
	}

	body, unbindURL, err := c.fetchText(ctx, base, cookie, mode, "/Self/service/unbindmac", url.Values{
		"mac":           {clean},
		"ajaxCsrfToken": {csrf},
	}, true)
	if err != nil {
		return err
	}
	if isLoginRedirectURL(unbindURL) {
		return domain.ErrSessionExpired
	}
	return validateUnbindResponse(body)
}

func validateUnbindResponse(body string) error {
	trimmed := strings.TrimSpace(body)
	if trimmed == "" {
		return &domain.UpstreamError{StatusCode: http.StatusOK, Message: "校园网解绑未返回确认结果"}
	}
	lower := strings.ToLower(trimmed)
	if strings.Contains(lower, "/self/login") || strings.Contains(lower, "checkcode") {
		return domain.ErrSessionExpired
	}
	if strings.Contains(lower, "<html") {
		return &domain.UpstreamError{StatusCode: http.StatusOK, Message: "校园网解绑返回了意外的网页内容"}
	}

	var decoded map[string]any
	if err := json.Unmarshal([]byte(trimmed), &decoded); err != nil {
		return &domain.UpstreamError{StatusCode: http.StatusOK, Message: "无法解析校园网解绑响应", Err: err}
	}
	msg := firstStr(decoded, "msg", "message", "error", "info")

	if rawSuccess, exists := decoded["success"]; exists {
		if ok, known := boolVal(rawSuccess); known {
			if ok {
				return nil
			}
			if msg == "" {
				msg = "校园网设备解绑失败"
			}
			return &domain.UpstreamError{StatusCode: http.StatusOK, Message: msg}
		}
	}
	if res := strings.ToLower(strVal(decoded["result"])); res != "" {
		if res == "success" || res == "ok" || res == "true" || res == "1" {
			return nil
		}
		if msg == "" {
			msg = "校园网设备解绑失败"
		}
		return &domain.UpstreamError{StatusCode: http.StatusOK, Message: msg}
	}
	if code := strVal(decoded["code"]); code != "" {
		if code == "0" || code == "200" || code == "1" {
			return nil
		}
		if msg == "" {
			msg = fmt.Sprintf("校园网设备解绑失败 (%s)", code)
		}
		return &domain.UpstreamError{StatusCode: http.StatusOK, Code: code, Message: msg}
	}
	if rawStatus, exists := decoded["status"]; exists {
		if ok, known := boolVal(rawStatus); known {
			if ok {
				return nil
			}
			if msg == "" {
				msg = "校园网设备解绑失败"
			}
			return &domain.UpstreamError{StatusCode: http.StatusOK, Message: msg}
		}
	}
	if msg == "" {
		msg = "校园网解绑返回状态不明，请刷新确认"
	}
	return &domain.UpstreamError{StatusCode: http.StatusOK, Message: msg}
}
