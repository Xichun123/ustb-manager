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
	var expireOnline atomic.Bool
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
			if expireOnline.Load() {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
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

	// Sub-query login redirect must surface ErrSessionExpired.
	expireOnline.Store(true)
	if _, err := client.FetchDashboard(ctx, cookie, mode, 2026); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired when sub-query redirects to login, got %v", err)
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

	// Verify hidden randomDiv yields CaptchaRequired=false while still priming /Self/login/randomCode
	// (matching Dr.COM's login page behavior) and allows login without captcha.
	var randomCodeHits atomic.Int32
	var randomCodeReferer atomic.Value
	mux := http.NewServeMux()
	mux.HandleFunc("/Self/login/", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_HIDDEN", Path: "/Self"})
		w.Write([]byte(`<form><input type="hidden" name="checkcode" value="4321"><div class="form-group hide" id="randomDiv" data-trytimes=""></div></form>`))
	})
	mux.HandleFunc("/Self/login/randomCode", func(w http.ResponseWriter, r *http.Request) {
		randomCodeHits.Add(1)
		randomCodeReferer.Store(r.Header.Get("Referer"))
		w.Header().Set("Content-Type", "image/png")
		w.Write([]byte{0x89, 'P', 'N', 'G'})
	})
	mux.HandleFunc("/Self/login/verify", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_AUTH_OK", Path: "/Self"})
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
	if randomCodeHits.Load() != 1 {
		t.Fatalf("expected 1 /Self/login/randomCode priming request even when captcha is hidden, got %d", randomCodeHits.Load())
	}
	if ref, _ := randomCodeReferer.Load().(string); !strings.Contains(ref, "/Self/login/") {
		t.Fatalf("expected /Self/login/ Referer on randomCode request, got %q", ref)
	}
	if state.CookiePath != "/Self" {
		t.Fatalf("expected preserved CookiePath=/Self, got %q", state.CookiePath)
	}
	cookie, _, err := c.VerifyLogin(context.Background(), state, "U202400001", "secret", "")
	if err != nil || cookie == "" {
		t.Fatalf("VerifyLogin without captcha failed: cookie=%q err=%v", cookie, err)
	}
}

func TestWifiLoginDynamicCaptchaEscalationAndPathCookie(t *testing.T) {
	var (
		duplicateCookie atomic.Bool
		randomCodeHits  atomic.Int32
		sessionFailed   atomic.Bool
	)
	mux := http.NewServeMux()
	mux.HandleFunc("/Self/login/", func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_INIT") {
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_INIT", Path: "/Self", HttpOnly: true})
		}
		if sessionFailed.Load() {
			_, _ = w.Write([]byte(`<form action="/Self/login/verify" method="post">
				<input type="hidden" name="checkcode" value="chk-2">
				<div class="form-group" id="randomDiv" data-trytimes="1"></div>
			</form>
			<script>
				(function (tip) {
					if (tip != null && tip != "" && tip != "null") {
						var html = ['<div>', tip, '</div>'].join("");
						$(html).appendTo("#errorTip");
					}
				})('请输入验证码');
			</script>`))
			return
		}
		_, _ = w.Write([]byte(`<form action="/Self/login/verify" method="post">
			<input type="hidden" name="checkcode" value="chk-1">
			<div class="form-group hide"
				 id="randomDiv" data-trytimes=""></div>
		</form>`))
	})
	mux.HandleFunc("/Self/login/randomCode", func(w http.ResponseWriter, r *http.Request) {
		if strings.Count(r.Header.Get("Cookie"), "JSESSIONID=") != 1 {
			duplicateCookie.Store(true)
		}
		n := randomCodeHits.Add(1)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', byte(n)})
	})
	mux.HandleFunc("/Self/login/verify", func(w http.ResponseWriter, r *http.Request) {
		if strings.Count(r.Header.Get("Cookie"), "JSESSIONID=") != 1 || !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_INIT") {
			duplicateCookie.Store(true)
		}
		_ = r.ParseForm()
		if r.FormValue("checkcode") == "chk-1" && r.FormValue("code") == "" {
			sessionFailed.Store(true)
			http.Redirect(w, r, "/Self/login/", http.StatusFound)
			return
		}
		if r.FormValue("checkcode") == "chk-2" && r.FormValue("code") == "8421" {
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_ROTATED", Path: "/Self", HttpOnly: true})
			http.Redirect(w, r, "/Self/dashboard", http.StatusFound)
			return
		}
		http.Redirect(w, r, "/Self/login/", http.StatusFound)
	})
	mux.HandleFunc("/Self/dashboard", func(w http.ResponseWriter, r *http.Request) {
		if strings.Count(r.Header.Get("Cookie"), "JSESSIONID=") != 1 || !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_ROTATED") {
			duplicateCookie.Store(true)
			http.Redirect(w, r, "/Self/login/", http.StatusFound)
			return
		}
		_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":25.0,"useFlow":512,"userStatus":"正常","packageName":"校园网"});</script>`))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	c := wifi.NewClient(srv.URL, srv.URL, srv.Client())
	ctx := context.Background()

	// 1. Initial GET hides #randomDiv, yet primes /Self/login/randomCode.
	ch, state, err := c.StartLoginChallenge(ctx, "direct")
	if err != nil {
		t.Fatalf("StartLoginChallenge: %v", err)
	}
	if ch.CaptchaRequired || randomCodeHits.Load() != 1 {
		t.Fatalf("expected hidden captcha + 1 randomCode hit, got ch=%+v hits=%d", ch, randomCodeHits.Load())
	}

	// 2. First verify redirects back to /Self/login/ with exact Dr.COM error tip & revealed #randomDiv.
	_, _, err = c.VerifyLogin(ctx, state, "U202400001", "secret", "")
	var lf *wifi.LoginFailedError
	if !errors.As(err, &lf) {
		t.Fatalf("expected *wifi.LoginFailedError, got %T: %v", err, err)
	}
	if lf.Message != "请输入验证码" {
		t.Fatalf("expected exact Dr.COM tip '请输入验证码', got %q", lf.Message)
	}
	if lf.NextChallenge == nil || !lf.NextChallenge.CaptchaRequired || !strings.HasPrefix(lf.NextChallenge.CaptchaBase64, "data:image/png;base64,") {
		t.Fatalf("expected revealed captcha challenge, got %+v", lf.NextChallenge)
	}
	if lf.NextState == nil || lf.NextState.Cookie != "SID_INIT" || lf.NextState.Checkcode != "chk-2" {
		t.Fatalf("expected preserved session state with chk-2, got %+v", lf.NextState)
	}

	// 3. In-place captcha refresh preserves SID_INIT and rotates the PNG.
	refreshedCh, refreshedState, err := c.RefreshChallengeCaptcha(ctx, lf.NextState)
	if err != nil || !refreshedCh.CaptchaRequired || refreshedCh.CaptchaBase64 == lf.NextChallenge.CaptchaBase64 {
		t.Fatalf("expected new captcha PNG on same session, got ch=%+v err=%v", refreshedCh, err)
	}

	// 4. Retry with captcha succeeds and rotates Path=/Self cookie without duplicates.
	cookie, mode, err := c.VerifyLogin(ctx, refreshedState, "U202400001", "secret", "8421")
	if err != nil || cookie != "SID_ROTATED" || mode != "direct" {
		t.Fatalf("expected rotated authenticated cookie, got cookie=%q mode=%q err=%v", cookie, mode, err)
	}
	if duplicateCookie.Load() {
		t.Fatalf("detected duplicate or stale JSESSIONID cookie across Path=/Self redirects")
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

func TestWebVPNTwoStageLoginCaptchaConfirmAndDrComEscalation(t *testing.T) {
	const (
		account  = "U202400001"
		password = "campus-plain-secret"
	)
	expectedMD5 := wifi.HashPassword(password)

	var (
		vpnAuthed      atomic.Bool
		drComAuthed    atomic.Bool
		needConfirm    atomic.Bool
		requireVpnCap  atomic.Bool
		requireDrCap   atomic.Bool
		vpnCapSeq      atomic.Int32
		doLoginHits    atomic.Int32
		confirmHits    atomic.Int32
		drVerifyHits   atomic.Int32
	)
	requireVpnCap.Store(true)
	needConfirm.Store(true)
	requireDrCap.Store(true)

	const vpnPrefix = "/https/mockhost"
	mux := http.NewServeMux()
	mux.HandleFunc("/login", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: wifi.WebVPNCookieName, Value: "VPN_INIT", Path: "/"})
		_, _ = w.Write([]byte(`
			<style>#captcha-wrap{display:none;}</style>
			<form id="form">
				<input name="auth_type" type="hidden" value="local"/>
				<input type="hidden" name="needCaptcha" value="false">
				<input type="hidden" name="captcha_id" value="cap123">
			</form>
			<script>$.post('/do-login', data)</script>
		`))
	})
	mux.HandleFunc("/captcha/cap123.png", func(w http.ResponseWriter, r *http.Request) {
		n := vpnCapSeq.Add(1)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 'V', byte(n)})
	})
	mux.HandleFunc("/do-login", func(w http.ResponseWriter, r *http.Request) {
		doLoginHits.Add(1)
		_ = r.ParseForm()
		if r.FormValue("username") != account || r.FormValue("password") != password || r.FormValue("auth_type") != "local" {
			_, _ = w.Write([]byte(`{"success":false,"error":"INVALID_ACCOUNT","message":"账号或密码错误"}`))
			return
		}
		if requireVpnCap.Load() && r.FormValue("captcha") != "V123" {
			_, _ = w.Write([]byte(`{"success":false,"error":"CAPTCHA_FAILED","message":"验证码错误"}`))
			return
		}
		if needConfirm.Load() {
			_, _ = w.Write([]byte(`{"success":false,"error":"NEED_CONFIRM","message":"已在别处登录"}`))
			return
		}
		vpnAuthed.Store(true)
		http.SetCookie(w, &http.Cookie{Name: wifi.WebVPNCookieName, Value: "VPN_AUTHED", Path: "/"})
		_, _ = w.Write([]byte(`{"success":true,"url":"/"}`))
	})
	mux.HandleFunc("/do-confirm-login", func(w http.ResponseWriter, r *http.Request) {
		confirmHits.Add(1)
		vpnAuthed.Store(true)
		http.SetCookie(w, &http.Cookie{Name: wifi.WebVPNCookieName, Value: "VPN_CONFIRMED", Path: "/"})
		_, _ = w.Write([]byte(`{"success":true,"url":"/"}`))
	})
	mux.HandleFunc(vpnPrefix+"/Self/login/", func(w http.ResponseWriter, r *http.Request) {
		if !vpnAuthed.Load() || (!strings.Contains(r.Header.Get("Cookie"), wifi.WebVPNCookieName+"=VPN_CONFIRMED") && !strings.Contains(r.Header.Get("Cookie"), wifi.WebVPNCookieName+"=VPN_AUTHED")) {
			http.Redirect(w, r, "/login", http.StatusFound)
			return
		}
		if requireDrCap.Load() {
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="dr-chk-1"><div class="form-group" id="randomDiv" data-trytimes="1"></div></form>`))
			return
		}
		_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="dr-chk-1"><div class="form-group hide" id="randomDiv"></div></form>`))
	})
	mux.HandleFunc(vpnPrefix+"/Self/login/randomCode", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 'D', 1})
	})
	mux.HandleFunc(vpnPrefix+"/Self/login/verify", func(w http.ResponseWriter, r *http.Request) {
		drVerifyHits.Add(1)
		_ = r.ParseForm()
		if r.FormValue("account") == account && r.FormValue("password") == expectedMD5 && r.FormValue("checkcode") == "dr-chk-1" && (!requireDrCap.Load() || r.FormValue("code") == "D456") {
			drComAuthed.Store(true)
			http.Redirect(w, r, vpnPrefix+"/Self/dashboard", http.StatusFound)
			return
		}
		http.Redirect(w, r, vpnPrefix+"/Self/login/", http.StatusFound)
	})
	mux.HandleFunc(vpnPrefix+"/Self/dashboard", func(w http.ResponseWriter, r *http.Request) {
		if !vpnAuthed.Load() || !drComAuthed.Load() || !strings.Contains(r.Header.Get("Cookie"), wifi.WebVPNCookieName+"=VPN_CONFIRMED") {
			http.Redirect(w, r, "/login", http.StatusFound)
			return
		}
		_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":12.34,"useFlow":256,"userStatus":"正常","packageName":"校园网"});</script>`))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	c := wifi.NewClient("http://127.0.0.1:1", srv.URL+vpnPrefix, srv.Client())
	ctx := context.Background()

	// 1. StartLoginChallenge follows 302 to /login and builds a pending WebVPN challenge without error.
	ch, state, err := c.StartLoginChallenge(ctx, "webvpn")
	if err != nil || ch.Mode != "webvpn" || ch.CaptchaRequired || !state.WebVPNAuthPending || state.WebVPNCaptchaID != "cap123" {
		t.Fatalf("unexpected WebVPN challenge: ch=%+v state=%+v err=%v", ch, state, err)
	}

	// 2. First submit hits CAPTCHA_FAILED -> returns LoginFailedError with refreshed WebVPN captcha.
	_, _, err = c.VerifyLogin(ctx, state, account, password, "")
	var lf *wifi.LoginFailedError
	if !errors.As(err, &lf) || lf.NextChallenge == nil || !lf.NextChallenge.CaptchaRequired || lf.NextState == nil || !lf.NextState.WebVPNAuthPending {
		t.Fatalf("expected WebVPN captcha escalation, got err=%v", err)
	}

	// 3. In-place WebVPN captcha refresh rotates PNG on /captcha/cap123.png.
	refCh, refState, err := c.RefreshChallengeCaptcha(ctx, lf.NextState)
	if err != nil || !refCh.CaptchaRequired || refCh.CaptchaBase64 == lf.NextChallenge.CaptchaBase64 || !refState.WebVPNAuthPending {
		t.Fatalf("expected rotated WebVPN captcha, got ch=%+v state=%+v err=%v", refCh, refState, err)
	}

	// 4. Retry with WebVPN captcha succeeds through NEED_CONFIRM takeover, then escalates to Dr.COM captcha without re-running /do-login later.
	_, _, err = c.VerifyLogin(ctx, refState, account, password, "V123")
	var drLF *wifi.LoginFailedError
	if !errors.As(err, &drLF) || drLF.NextState == nil || drLF.NextState.WebVPNAuthPending || !drLF.NextState.CaptchaRequired || drLF.NextState.Cookie != "VPN_CONFIRMED" {
		t.Fatalf("expected Stage-2 Dr.COM captcha escalation after WebVPN takeover, got err=%v", err)
	}
	if confirmHits.Load() != 1 {
		t.Fatalf("expected 1 /do-confirm-login takeover call, got %d", confirmHits.Load())
	}

	// 5. Final submit goes straight to Dr.COM verify (no extra /do-login) and returns authenticated WebVPN ticket.
	doLoginBefore := doLoginHits.Load()
	cookie, mode, err := c.VerifyLogin(ctx, drLF.NextState, account, password, "D456")
	if err != nil || cookie != "VPN_CONFIRMED" || mode != "webvpn" {
		t.Fatalf("expected final WebVPN cookie, got cookie=%q mode=%q err=%v", cookie, mode, err)
	}
	if doLoginHits.Load() != doLoginBefore || drVerifyHits.Load() != 1 {
		t.Fatalf("expected direct Stage-2 verify without re-hitting /do-login: doLogin=%d->%d drVerify=%d", doLoginBefore, doLoginHits.Load(), drVerifyHits.Load())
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
