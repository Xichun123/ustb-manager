package wifi_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ustb-manager/core/domain"
	"ustb-manager/core/wifi"
)

func TestWebVPNConverter(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{
			in:   "http://202.204.60.7/",
			want: "https://elib.ustb.edu.cn/http/77726476706e69737468656265737421a2a713d275603c1e2858c7fb/",
		},
		{
			in:   "http://202.204.48.66:801/eportal/portal/visitor/loadUserFlow",
			want: "https://elib.ustb.edu.cn/http-801/77726476706e69737468656265737421a2a713d275603c1e2a50c7face/eportal/portal/visitor/loadUserFlow",
		},
		{
			in:   "https://zifuwu.ustb.edu.cn/Self/login/",
			want: "https://elib.ustb.edu.cn/https/77726476706e69737468656265737421eafe4789302526456d1c8be29d51367b8ada/Self/login/",
		},
		{
			in:   "https://zifuwu.ustb.edu.cn/Self/login/?a=1#top",
			want: "https://elib.ustb.edu.cn/https/77726476706e69737468656265737421eafe4789302526456d1c8be29d51367b8ada/Self/login/?a=1#top",
		},
	}
	for _, tc := range cases {
		if got := wifi.ConvertToWebVPN(tc.in); got != tc.want {
			t.Fatalf("ConvertToWebVPN(%q) mismatch:\ngot:  %s\nwant: %s", tc.in, got, tc.want)
		}
	}

	invalid := []string{
		"",
		"   ",
		"javascript:alert(1)",
		"file:///etc/passwd",
		"data:text/html,<script>alert(1)</script>",
		"https://user:pass@zifuwu.ustb.edu.cn/Self/login/",
		"http://:80/Self/",
		"http://zifuwu.ustb.edu.cn:99999/Self/",
		"zifuwu.ustb.edu.cn/Self/",
	}
	for _, raw := range invalid {
		if got := wifi.ConvertToWebVPN(raw); got != "" {
			t.Fatalf("ConvertToWebVPN(%q) should reject invalid URL, got %q", raw, got)
		}
	}
}

func TestWifiLoginDashboardAndUnbind(t *testing.T) {
	var unbindMAC string
	var duplicateCookieHeader atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "mock-jsess", Path: "/"})
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="chk-999"></form>`))
		case "/Self/login/randomCode":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G'})
		case "/Self/login/verify":
			if strings.Count(r.Header.Get("Cookie"), "JSESSIONID=") != 1 {
				duplicateCookieHeader.Store(true)
			}
			_ = r.ParseForm()
			if r.FormValue("checkcode") != "chk-999" || r.FormValue("code") != "4321" {
				http.Error(w, "bad captcha", http.StatusBadRequest)
				return
			}
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "mock-jsess-rotated", Path: "/"})
			http.Redirect(w, r, "/Self/login/verify-done", http.StatusFound)
		case "/Self/login/verify-done":
			if strings.Count(r.Header.Get("Cookie"), "JSESSIONID=") != 1 || !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=mock-jsess-rotated") {
				duplicateCookieHeader.Store(true)
			}
			w.WriteHeader(http.StatusOK)
		case "/Self/dashboard":
			_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202500001","leftMoney":38.5,"useFlow":12400,"leftFlow":87600,"userStatus":"正常","packageName":"校园网包月"});</script>`))
		case "/Self/dashboard/getOnlineList":
			_ = json.NewEncoder(w).Encode([]any{
				map[string]any{"ip": "10.1.2.3", "mac": "AA:BB:CC:DD:EE:FF", "useFlow": 512, "loginTime": "2026-05-01 09:00"},
			})
		case "/Self/service/getMacList":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"rows": []any{map[string]any{"mac": "AA:BB:CC:DD:EE:FF", "name": "MacBook"}},
			})
		case "/Self/bill/getMonthPay":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"rows": []any{map[string]any{"month": "2026-04", "payMoney": 20, "useFlow": 45000}},
			})
		case "/Self/bill/getPayMent":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"rows": []any{map[string]any{"payTime": "2026-03-01", "payMoney": 50, "payType": "微信支付"}},
			})
		case "/Self/service/myMac":
			_, _ = w.Write([]byte(`<script>var ajaxCsrfToken = "csrf-token-123456";</script>`))
		case "/Self/service/unbindmac":
			if r.URL.Query().Get("ajaxCsrfToken") != "csrf-token-123456" {
				http.Error(w, "missing csrf", http.StatusForbidden)
				return
			}
			unbindMAC = r.URL.Query().Get("mac")
			_, _ = w.Write([]byte(`{"success":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := wifi.NewClient(srv.URL, srv.URL, nil)
	ctx := context.Background()

	ch, state, err := client.StartLoginChallenge(ctx, "direct")
	if err != nil || !strings.HasPrefix(ch.CaptchaBase64, "data:image/png;base64,") {
		t.Fatalf("StartLoginChallenge: ch=%+v err=%v", ch, err)
	}
	cookie, mode, err := client.VerifyLogin(ctx, state, "U202500001", "mock-pass", "4321")
	if err != nil || cookie != "mock-jsess-rotated" || mode != "direct" {
		t.Fatalf("VerifyLogin: cookie=%q mode=%q err=%v", cookie, mode, err)
	}
	if duplicateCookieHeader.Load() {
		t.Fatalf("VerifyLogin sent duplicate or stale JSESSIONID header across redirect")
	}

	dash, err := client.FetchDashboard(ctx, cookie, mode, 2026)
	if err != nil {
		t.Fatalf("FetchDashboard: %v", err)
	}
	if dash.Account.BalanceYuan != 38.5 || len(dash.OnlineDevices) != 1 || len(dash.BoundDevices) != 1 || len(dash.MonthlyBills) != 1 || len(dash.Payments) != 1 {
		t.Fatalf("unexpected dashboard: %+v", dash)
	}

	if err := client.UnbindMAC(ctx, cookie, mode, "aa:bb:cc:dd:ee:ff"); err != nil {
		t.Fatalf("UnbindMAC: %v", err)
	}
	if unbindMAC != "AABBCCDDEEFF" {
		t.Fatalf("expected normalized MAC AABBCCDDEEFF, got %q", unbindMAC)
	}
}

func TestUnbindMACErrorsAndNoRetry(t *testing.T) {
	var (
		scenario   atomic.Int32
		unbindHits atomic.Int32
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/service/myMac":
			if scenario.Load() == 2 {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			_, _ = w.Write([]byte(`<script>var ajaxCsrfToken = "csrf-token-abcdef";</script>`))
		case "/Self/login/":
			_, _ = w.Write([]byte(`<form><input name="checkcode" value="1234"></form>`))
		case "/Self/service/unbindmac":
			unbindHits.Add(1)
			switch scenario.Load() {
			case 1:
				http.Error(w, "csrf rejected", http.StatusForbidden)
			case 3:
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
			case 4:
				_, _ = w.Write([]byte(`{"success":false,"msg":"该设备已被解绑"}`))
			case 5:
				http.Error(w, "upstream down", http.StatusServiceUnavailable)
			case 6:
				<-r.Context().Done()
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := wifi.NewClient(srv.URL, srv.URL, nil)
	ctx := context.Background()

	// 1. HTTP 403 -> structured UpstreamError, strictly 1 attempt (zero retry)
	scenario.Store(1)
	unbindHits.Store(0)
	err := client.UnbindMAC(ctx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF")
	var ue *domain.UpstreamError
	if !errors.As(err, &ue) || ue.StatusCode != http.StatusForbidden {
		t.Fatalf("expected UpstreamError(403), got %v", err)
	}
	if unbindHits.Load() != 1 {
		t.Fatalf("expected 1 unbind hit on 403, got %d", unbindHits.Load())
	}

	// 2. myMac 302 -> /Self/login/ returns ErrSessionExpired without calling unbindmac
	scenario.Store(2)
	unbindHits.Store(0)
	if err := client.UnbindMAC(ctx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF"); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired on myMac login redirect, got %v", err)
	}
	if unbindHits.Load() != 0 {
		t.Fatalf("unbindmac must not run when myMac redirected to login")
	}

	// 3. unbindmac 302 -> /Self/login/ returns ErrSessionExpired, zero retry
	scenario.Store(3)
	unbindHits.Store(0)
	if err := client.UnbindMAC(ctx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF"); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired on unbindmac login redirect, got %v", err)
	}
	if unbindHits.Load() != 1 {
		t.Fatalf("expected 1 unbind hit on 302, got %d", unbindHits.Load())
	}

	// 4. JSON {"success":false,"msg":...} returns error with business message, zero retry
	scenario.Store(4)
	unbindHits.Store(0)
	if err := client.UnbindMAC(ctx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF"); err == nil || !strings.Contains(err.Error(), "该设备已被解绑") {
		t.Fatalf("expected business failure error, got %v", err)
	}
	if unbindHits.Load() != 1 {
		t.Fatalf("expected 1 unbind hit on business failure, got %d", unbindHits.Load())
	}

	// 5. HTTP 503 returns ErrUnavailable and NEVER auto-retries write
	scenario.Store(5)
	unbindHits.Store(0)
	if err := client.UnbindMAC(ctx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF"); !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable on 503, got %v", err)
	}
	if unbindHits.Load() != 1 {
		t.Fatalf("write operation UnbindMAC must NEVER retry, got %d hits", unbindHits.Load())
	}

	// 6. context.Canceled is preserved (NOT wrapped as ErrUnavailable)
	scenario.Store(6)
	unbindHits.Store(0)
	cancelCtx, cancel := context.WithTimeout(ctx, 80*time.Millisecond)
	defer cancel()
	err = client.UnbindMAC(cancelCtx, "valid-cookie", "direct", "AA-BB-CC-DD-EE-FF")
	if !errors.Is(err, context.DeadlineExceeded) || errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected raw context.DeadlineExceeded, got %v", err)
	}
	if unbindHits.Load() != 1 {
		t.Fatalf("expected 1 unbind hit on cancel, got %d", unbindHits.Load())
	}
}

func TestFetchDashboardParallelLatencyAndSessionExpiry(t *testing.T) {
	const delay = 100 * time.Millisecond
	var expireSub atomic.Bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(delay)
		switch r.URL.Path {
		case "/Self/dashboard":
			_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202500001","leftMoney":12.5,"useFlow":500,"userStatus":"正常","packageName":"校园网"});</script>`))
		case "/Self/dashboard/getOnlineList":
			if expireSub.Load() {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			_, _ = w.Write([]byte(`[{"ip":"10.0.0.1","mac":"AA:BB:CC:DD:EE:FF","useFlow":10}]`))
		case "/Self/service/getMacList":
			_, _ = w.Write([]byte(`{"rows":[{"mac":"AA:BB:CC:DD:EE:FF","name":"Laptop"}]}`))
		case "/Self/bill/getMonthPay":
			_, _ = w.Write([]byte(`{"rows":[{"month":"2026-04","payMoney":20,"useFlow":1000}]}`))
		case "/Self/bill/getPayMent":
			_, _ = w.Write([]byte(`{"rows":[{"payTime":"2026-04-01","payMoney":50,"payType":"微信"}]}`))
		case "/Self/login/":
			_, _ = w.Write([]byte(`login`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := wifi.NewClient(srv.URL, srv.URL, nil)
	start := time.Now()
	dash, err := client.FetchDashboard(context.Background(), "sid-1", "direct", 2026)
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("FetchDashboard: %v", err)
	}
	if len(dash.OnlineDevices) != 1 || len(dash.BoundDevices) != 1 || len(dash.MonthlyBills) != 1 || len(dash.Payments) != 1 {
		t.Fatalf("missing parallel sub-query data: %+v", dash)
	}
	// Sequential execution takes >= 500ms; parallel should finish in ~200ms.
	t.Logf("parallel FetchDashboard (5x 100ms mock) elapsed: %v", elapsed)
	if elapsed >= 400*time.Millisecond {
		t.Fatalf("expected parallel FetchDashboard < 400ms (serial would be >=500ms), got %v", elapsed)
	}

	// Sub-query login redirect must surface ErrSessionExpired.
	expireSub.Store(true)
	if _, err := client.FetchDashboard(context.Background(), "sid-1", "direct", 2026); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired when sub-query redirects to login, got %v", err)
	}
}

func TestParsePortalStatusAndHiddenCaptcha(t *testing.T) {
	portalHTML := `
	<script>
	time='49026     ';flow='37563285  ';fsele=1;fee='125000    ';
	pwm=1;v6af=276991996;v6df=211228166;uid='U202400001';pwd='';v4ip='10.0.0.10';v6ip='2001:db8::1';
	</script>`
	st := wifi.ParsePortalStatus(portalHTML)
	if !st.Reachable || !st.Authenticated || st.Account != "U202400001" {
		t.Fatalf("unexpected portal status: %+v", st)
	}
	if st.BalanceYuan != 12.5 || st.FlowV4MB != 36682.9 || st.FlowV6MB != 51569.38 || st.TimeMinutes != 49026 {
		t.Fatalf("unexpected portal metrics: %+v", st)
	}
	if st.IPv4 != "10.0.0.10" || st.IPv6 != "2001:db8::1" {
		t.Fatalf("unexpected portal IPs: %+v", st)
	}

	// Non-Dr.COM splash HTML must NOT be treated as reachable campus gateway.
	if foreign := wifi.ParsePortalStatus(`<html><body>Welcome to Coffee Shop Wi-Fi</body></html>`); foreign.Reachable {
		t.Fatalf("expected non-Dr.COM HTML to return Reachable=false, got %+v", foreign)
	}
	// Dr.COM unauthenticated login page IS reachable with Authenticated=false.
	if unauth := wifi.ParsePortalStatus(`<html><head><title>Dr.COM</title></head><body><input name="DDDDD"></body></html>`); !unauth.Reachable || unauth.Authenticated {
		t.Fatalf("expected unauthenticated Dr.COM page to be Reachable=true, Authenticated=false, got %+v", unauth)
	}

	// Portal redirects (captive portal hijack) must be rejected without following redirect.
	var redirectTargetHits atomic.Int32
	targetSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		redirectTargetHits.Add(1)
		_, _ = w.Write([]byte(portalHTML))
	}))
	defer targetSrv.Close()

	redirectPortalSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, targetSrv.URL, http.StatusFound)
	}))
	defer redirectPortalSrv.Close()

	portalClient := wifi.NewClient("", "", redirectPortalSrv.Client())
	portalClient.PortalURL = redirectPortalSrv.URL
	if got := portalClient.FetchPortalStatus(context.Background()); got.Reachable || redirectTargetHits.Load() != 0 {
		t.Fatalf("FetchPortalStatus must block redirects, got %+v targetHits=%d", got, redirectTargetHits.Load())
	}

	// Verify hidden randomDiv yields CaptchaRequired=false, SKIPS /Self/login/randomCode, and allows login without captcha.
	var randomCodeHits atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/Self/login/", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_HIDDEN", Path: "/"})
		w.Write([]byte(`<form><input type="hidden" name="checkcode" value="4321"><div class="form-group hide" id="randomDiv"></div></form>`))
	})
	mux.HandleFunc("/Self/login/randomCode", func(w http.ResponseWriter, r *http.Request) {
		randomCodeHits.Add(1)
		w.Write([]byte{0x89, 'P', 'N', 'G'})
	})
	mux.HandleFunc("/Self/login/verify", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_AUTH_OK", Path: "/"})
		w.WriteHeader(http.StatusOK)
	})
	mux.HandleFunc("/Self/dashboard", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":18.0,"useFlow":120.5,"userStatus":"正常","packageName":"校园网包月"});</script>`))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	c := wifi.NewClient(srv.URL, srv.URL, srv.Client())
	ch, state, err := c.StartLoginChallenge(context.Background(), "direct")
	if err != nil {
		t.Fatalf("StartLoginChallenge: %v", err)
	}
	if ch.CaptchaRequired || ch.CaptchaBase64 != "" {
		t.Fatalf("expected CaptchaRequired=false and empty captcha image, got %+v", ch)
	}
	if randomCodeHits.Load() != 0 {
		t.Fatalf("expected 0 /Self/login/randomCode requests when captcha is hidden, got %d", randomCodeHits.Load())
	}
	cookie, _, err := c.VerifyLogin(context.Background(), state, "U202400001", "secret", "")
	if err != nil || cookie == "" {
		t.Fatalf("VerifyLogin without captcha failed: cookie=%q err=%v", cookie, err)
	}
}

func TestAutoModeFastFallbackFromDirectBlackholeToWebVPN(t *testing.T) {
	directBlackhole := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer directBlackhole.Close()

	webvpnSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/Self/login/" {
			http.SetCookie(w, &http.Cookie{Name: wifi.WebVPNCookieName, Value: "VPN_TICKET_OK", Path: "/"})
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="vpn-chk"><div class="form-group hide" id="randomDiv"></div></form>`))
			return
		}
		http.NotFound(w, r)
	}))
	defer webvpnSrv.Close()

	// HTTP client has a 20s timeout; auto mode must probe direct with 3.5s and switch to webvpn well under 4s.
	c := wifi.NewClient(directBlackhole.URL, webvpnSrv.URL, &http.Client{Timeout: 20 * time.Second})
	start := time.Now()
	ch, state, err := c.StartLoginChallenge(context.Background(), "")
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("StartLoginChallenge auto fallback failed: %v", err)
	}
	if ch.Mode != "webvpn" || state.Mode != "webvpn" || state.Cookie != "VPN_TICKET_OK" {
		t.Fatalf("expected webvpn fallback challenge, got ch=%+v state=%+v", ch, state)
	}
	if elapsed >= 4*time.Second {
		t.Fatalf("expected fast fallback <4s from direct blackhole, took %v", elapsed)
	}
	t.Logf("auto-mode direct blackhole -> webvpn fallback elapsed: %v", elapsed)

	// Caller cancellation must abort immediately without attempting WebVPN.
	cancelCtx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	cStart := time.Now()
	if _, _, err := c.StartLoginChallenge(cancelCtx, ""); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected caller DeadlineExceeded, got %v", err)
	}
	if time.Since(cStart) >= time.Second {
		t.Fatalf("caller cancellation should return immediately")
	}
}

func TestParseDrCom2DArrayResponsesAndBeijingTimezone(t *testing.T) {
	macRaw := `{"rows":[["1","AA11BB22CC33","MacOS","2026-12-17 22:17:03","10.0.0.10","否","MacBook Pro"],["0","AABBCCDDEEFF","iOS","2026-12-16 10:00:00","10.0.0.11","否",""]]}`
	bound := wifi.ParseBoundDevices(macRaw)
	if len(bound) != 2 {
		t.Fatalf("expected 2 bound devices, got %+v", bound)
	}
	if bound[0].MAC != "AA-11-BB-22-CC-33" || bound[0].Name != "MacBook Pro" || bound[1].Name != "iOS" {
		t.Fatalf("unexpected bound devices: %+v", bound)
	}

	// 2026-05-01T18:30:00Z -> 2026-05-02 02:30 Asia/Shanghai (crosses date boundary in UTC vs CST!)
	tsUTC := time.Date(2026, 5, 1, 18, 30, 0, 0, time.UTC).UnixMilli()
	tsEndUTC := time.Date(2026, 5, 31, 18, 30, 0, 0, time.UTC).UnixMilli()

	billRaw := `{"rows":[[` + jsonInt64(tsUTC) + `,` + jsonInt64(tsEndUTC) + `,"校园网包月",20.0,5.5,12000,45200.5,` + jsonInt64(tsEndUTC) + `]]}`
	bills := wifi.ParseMonthlyBills(billRaw)
	if len(bills) != 1 || bills[0].Amount != 25.5 || bills[0].UsedMB != 45200.5 || bills[0].StartDate != "2026-05-02" || bills[0].EndDate != "2026-06-01" || bills[0].Month != "2026-05" {
		t.Fatalf("unexpected bills (must use Beijing time): %+v", bills)
	}

	payRaw := `{"rows":[[` + jsonInt64(tsUTC) + `,50.0,"微信充值","线上自助","校园网续费"]]}`
	pays := wifi.ParsePayments(payRaw)
	if len(pays) != 1 || pays[0].Amount != 50.0 || pays[0].Method != "微信充值" || pays[0].Remark != "校园网续费" || pays[0].Date != "2026-05-02 02:30" {
		t.Fatalf("unexpected payments (must use Beijing time): %+v", pays)
	}

	onlineRaw := `[{"ip":"10.1.2.3","mac":"AA:BB:CC:DD:EE:FF","useFlow":128,"loginTime":` + jsonInt64(tsUTC) + `}]`
	online := wifi.ParseOnlineDevices(onlineRaw)
	if len(online) != 1 || online[0].LoginTime != "2026-05-02 02:30" {
		t.Fatalf("unexpected online device Beijing loginTime: %+v", online)
	}
}

func jsonInt64(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}
