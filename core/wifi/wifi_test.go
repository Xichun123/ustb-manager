package wifi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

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
	}
	for _, tc := range cases {
		if got := wifi.ConvertToWebVPN(tc.in); got != tc.want {
			t.Fatalf("ConvertToWebVPN(%q) mismatch:\ngot:  %s\nwant: %s", tc.in, got, tc.want)
		}
	}
}

func TestWifiLoginDashboardAndUnbind(t *testing.T) {
	var unbindMAC string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "mock-jsess"})
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="chk-999"></form>`))
		case "/Self/login/randomCode":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G'})
		case "/Self/login/verify":
			_ = r.ParseForm()
			if r.FormValue("checkcode") != "chk-999" || r.FormValue("code") != "4321" {
				http.Error(w, "bad captcha", http.StatusBadRequest)
				return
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
	if err != nil || cookie != "mock-jsess" || mode != "direct" {
		t.Fatalf("VerifyLogin: cookie=%q mode=%q err=%v", cookie, mode, err)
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

	// Verify hidden randomDiv yields CaptchaRequired=false and allows login without captcha code.
	mux := http.NewServeMux()
	mux.HandleFunc("/Self/login/", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_HIDDEN", Path: "/"})
		w.Write([]byte(`<form><input type="hidden" name="checkcode" value="4321"><div class="form-group hide" id="randomDiv"></div></form>`))
	})
	mux.HandleFunc("/Self/login/randomCode", func(w http.ResponseWriter, r *http.Request) {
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
	if ch.CaptchaRequired {
		t.Fatalf("expected CaptchaRequired=false when randomDiv is hidden")
	}
	cookie, _, err := c.VerifyLogin(context.Background(), state, "U202400001", "secret", "")
	if err != nil || cookie == "" {
		t.Fatalf("VerifyLogin without captcha failed: cookie=%q err=%v", cookie, err)
	}
}

func TestParseDrCom2DArrayResponses(t *testing.T) {
	macRaw := `{"rows":[["1","AA11BB22CC33","MacOS","2026-12-17 22:17:03","10.0.0.10","否","MacBook Pro"],["0","AABBCCDDEEFF","iOS","2026-12-16 10:00:00","10.0.0.11","否",""]]}`
	bound := wifi.ParseBoundDevices(macRaw)
	if len(bound) != 2 {
		t.Fatalf("expected 2 bound devices, got %+v", bound)
	}
	if bound[0].MAC != "AA-11-BB-22-CC-33" || bound[0].Name != "MacBook Pro" || bound[1].Name != "iOS" {
		t.Fatalf("unexpected bound devices: %+v", bound)
	}

	billRaw := `{"rows":[[1793462400000,1796054399000,"校园网包月",20.0,5.5,12000,45200.5,1796054400000]]}`
	bills := wifi.ParseMonthlyBills(billRaw)
	if len(bills) != 1 || bills[0].Amount != 25.5 || bills[0].UsedMB != 45200.5 || bills[0].StartDate == "" {
		t.Fatalf("unexpected bills: %+v", bills)
	}

	payRaw := `{"rows":[[1793462400000,50.0,"微信充值","线上自助","校园网续费"]]}`
	pays := wifi.ParsePayments(payRaw)
	if len(pays) != 1 || pays[0].Amount != 50.0 || pays[0].Method != "微信充值" || pays[0].Remark != "校园网续费" {
		t.Fatalf("unexpected payments: %+v", pays)
	}
}


