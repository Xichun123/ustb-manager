package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
)

func newTestStore(t *testing.T) *storage.Store {
	t.Helper()
	keyStr, err := storage.GenerateKey()
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	rawKey, err := storage.ParseKey(keyStr)
	if err != nil {
		t.Fatalf("ParseKey: %v", err)
	}
	box, err := storage.NewCipherBox(rawKey)
	if err != nil {
		t.Fatalf("NewCipherBox: %v", err)
	}
	st, err := storage.Open(":memory:", box)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func newTestMockUpstream(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			_ = json.NewEncoder(w).Encode(map[string]any{"XH": "U202500001", "XM": "测试同学"})
		case "/user/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"role": []any{}})
		case "/component/queryTongZhiGongGaoPage":
			items := make([]map[string]any, 0, 25)
			for i := 0; i < 25; i++ {
				items = append(items, map[string]any{
					"id":   fmt.Sprintf("n-%d", i+1),
					"bt":   fmt.Sprintf("关于开展2026年度本科教学评优与课程检查工作的补充通知第 %d 号", i+1),
					"fsr":  "教务处",
					"fssj": "2026-12-20 10:00:00",
					"nr":   strings.Repeat("请各位同学按时查看教务安排并及时确认课程信息。", 6),
				})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"pageNum": 1, "pageSize": 25, "total": len(items), "list": items,
			})
		case "/Self/login/":
			w.Header().Set("Set-Cookie", "JSESSIONID=MOCK_WIFI_SID; Path=/")
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="8842"><div class="hide" id="randomDiv"></div></form>`))
		case "/Self/login/verify":
			w.Header().Set("Set-Cookie", "JSESSIONID=MOCK_WIFI_AUTH; Path=/")
			_, _ = w.Write([]byte("ok"))
		case "/Self/dashboard":
			_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202500001","leftMoney":12.5,"useFlow":100.0,"leftFlow":500.0,"userStatus":"正常","packageName":"校园网"});</script>`))
		case "/Self/dashboard/getOnlineList":
			_, _ = w.Write([]byte(`[]`))
		case "/Self/service/getMacList":
			_, _ = w.Write([]byte(`{"rows":[]}`))
		case "/Self/bill/getMonthPay", "/Self/bill/getPayMent":
			_, _ = w.Write([]byte(`{"rows":[]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func defaultTestOpts(st *storage.Store) serverOptions {
	return serverOptions{
		Store:          st,
		CookieSecure:   false,
		ExposeOpenAPI:  false,
		SessionTTL:     30 * 24 * time.Hour,
		TrustedProxies: parseTrustedProxies(""),
		AuthRateLimit:  rateLimitSpec{RatePerMinute: 20, Burst: 10},
		APIRateLimit:   rateLimitSpec{RatePerMinute: 240, Burst: 60},
		Logger:         func(string, ...any) {},
		Now:            time.Now,
	}
}

func findCookie(cookies []*http.Cookie, name string) *http.Cookie {
	for _, c := range cookies {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func TestWebServerHealthReadyzAndOpenAPIContract(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	fakeDist := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><div id='root'></div>")},
	}
	handler, api, _ := newServerHandler(svc, defaultTestOpts(st), fakeDist)

	for _, ep := range []string{"/healthz", "/readyz"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", ep, rec.Code)
		}
		if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
			t.Fatalf("GET %s expected application/json, got %q", ep, ct)
		}
		if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
			t.Fatalf("GET %s expected Cache-Control no-store, got %q", ep, cc)
		}
	}

	for _, ep := range []string{"/openapi.json", "/openapi.yaml", "/schemas/RuntimeInfo.json"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s expected 404 by default, got %d", ep, rec.Code)
		}
	}

	rawSpec, err := api.OpenAPI().MarshalJSON()
	if err != nil {
		t.Fatalf("MarshalJSON openapi: %v", err)
	}
	var spec struct {
		Paths map[string]any `json:"paths"`
	}
	if err := json.Unmarshal(rawSpec, &spec); err != nil {
		t.Fatalf("unmarshal openapi: %v", err)
	}
	if len(spec.Paths) != 42 {
		t.Fatalf("expected 42 OpenAPI paths, got %d", len(spec.Paths))
	}

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/runtime", nil))
	if rec.Code != http.StatusOK || len(rec.Result().Cookies()) != 0 {
		t.Fatalf("GET /api/runtime expected 200 without Set-Cookie, got %d / %+v", rec.Code, rec.Result().Cookies())
	}
	if rec.Header().Get("Link") != "" || strings.Contains(rec.Body.String(), "$schema") {
		t.Fatalf("unexpected Link/$schema in response: %q / %s", rec.Header().Get("Link"), rec.Body.String())
	}
	var rt map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &rt)
	if rt["mode"] != "web-server" || rt["platform"] != "" || rt["goVersion"] != "" {
		t.Fatalf("runtime should hide server fingerprint, got %+v", rt)
	}

	optsExposed := defaultTestOpts(st)
	optsExposed.ExposeOpenAPI = true
	hExposed, _, _ := newServerHandler(svc, optsExposed, fakeDist)
	recOA := httptest.NewRecorder()
	hExposed.ServeHTTP(recOA, httptest.NewRequest(http.MethodGet, "/openapi.json", nil))
	if recOA.Code != http.StatusOK {
		t.Fatalf("ExposeOpenAPI=true GET /openapi.json expected 200, got %d", recOA.Code)
	}
	recRT2 := httptest.NewRecorder()
	hExposed.ServeHTTP(recRT2, httptest.NewRequest(http.MethodGet, "/api/runtime", nil))
	if strings.Contains(recRT2.Body.String(), "$schema") {
		t.Fatalf("ExposeOpenAPI=true should still omit $schema: %s", recRT2.Body.String())
	}
}

func TestWebServerSecurityHeadersCSPAndCSRF(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	fakeDist := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><div id='root'></div>")},
	}
	opts := defaultTestOpts(st)
	opts.CookieSecure = true
	handler, _, _ := newServerHandler(svc, opts, fakeDist)

	for _, ep := range []string{"/", "/api/runtime", "/api/profile"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep, nil))
		h := rec.Header()
		if h.Get("X-Content-Type-Options") != "nosniff" || h.Get("X-Frame-Options") != "DENY" ||
			h.Get("Referrer-Policy") != "no-referrer" || h.Get("Permissions-Policy") == "" ||
			h.Get("Cross-Origin-Opener-Policy") != "same-origin" || h.Get("Strict-Transport-Security") == "" {
			t.Fatalf("%s missing required security headers: %+v", ep, h)
		}
		csp := h.Get("Content-Security-Policy")
		if !strings.Contains(csp, "script-src 'self';") || !strings.Contains(csp, "frame-ancestors 'none'") {
			t.Fatalf("%s unexpected CSP: %q", ep, csp)
		}
		if strings.HasPrefix(ep, "/api/") {
			if h.Get("Cache-Control") != "private, no-store" || !strings.Contains(h.Get("Vary"), "Cookie") {
				t.Fatalf("%s missing private no-store / Vary Cookie: %+v", ep, h)
			}
		}
	}

	for _, tc := range []struct {
		name    string
		headers map[string]string
	}{
		{"sec-fetch-site cross-site", map[string]string{"Sec-Fetch-Site": "cross-site"}},
		{"origin mismatch", map[string]string{"Origin": "https://evil.example"}},
	} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
		req.Host = "zio.cc.cd"
		for k, v := range tc.headers {
			req.Header.Set(k, v)
		}
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden || !strings.HasPrefix(rec.Header().Get("Content-Type"), "application/json") {
			t.Fatalf("CSRF %s expected 403 JSON, got %d / %q", tc.name, rec.Code, rec.Header().Get("Content-Type"))
		}
	}

	recSame := httptest.NewRecorder()
	reqSame := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	reqSame.Host = "zio.cc.cd"
	reqSame.Header.Set("Sec-Fetch-Site", "same-origin")
	reqSame.Header.Set("Origin", "https://zio.cc.cd")
	handler.ServeHTTP(recSame, reqSame)
	if recSame.Code != http.StatusOK {
		t.Fatalf("same-origin POST expected 200, got %d: %s", recSame.Code, recSame.Body.String())
	}
}

func TestWebServerSessionFixationRotationAndLogout(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{
		Mode:                   "web-server",
		BYYTBaseURL:            mock.URL,
		WifiDirectBaseURL:      mock.URL,
		DisableLocalWifiPortal: true,
	})
	t.Cleanup(func() { _ = svc.Close() })

	opts := defaultTestOpts(st)
	opts.SessionTTL = 7 * 24 * time.Hour
	handler, _, _ := newServerHandler(svc, opts, nil)

	recAnon := httptest.NewRecorder()
	handler.ServeHTTP(recAnon, httptest.NewRequest(http.MethodGet, "/api/auth/status", nil))
	if recAnon.Code != http.StatusOK || len(recAnon.Result().Cookies()) != 0 {
		t.Fatalf("anonymous /api/auth/status expected 200 & no cookie, got %d / %+v", recAnon.Code, recAnon.Result().Cookies())
	}

	// Planted session cookie must be rotated on login to defeat Session Fixation.
	plantedToken := "attacker_planted_session_token_1234567890"
	recLogin := httptest.NewRecorder()
	reqLogin := httptest.NewRequest(http.MethodPost, "/api/auth/cookie", bytes.NewBufferString(`{"cookie":"SESSION=mock-web-sess"}`))
	reqLogin.Header.Set("Content-Type", "application/json")
	reqLogin.AddCookie(&http.Cookie{Name: sessionCookieName, Value: plantedToken})
	handler.ServeHTTP(recLogin, reqLogin)
	if recLogin.Code != http.StatusOK {
		t.Fatalf("POST /api/auth/cookie expected 200, got %d: %s", recLogin.Code, recLogin.Body.String())
	}
	rotated := findCookie(recLogin.Result().Cookies(), sessionCookieName)
	if rotated == nil || !rotated.HttpOnly || rotated.Value == "" || rotated.Value == plantedToken {
		t.Fatalf("expected rotated HttpOnly cookie != planted token, got %+v", rotated)
	}
	if rotated.MaxAge != int(opts.SessionTTL.Seconds()) {
		t.Fatalf("expected MaxAge=%d, got %d", int(opts.SessionTTL.Seconds()), rotated.MaxAge)
	}

	recOld := httptest.NewRecorder()
	reqOld := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqOld.AddCookie(&http.Cookie{Name: sessionCookieName, Value: plantedToken})
	handler.ServeHTTP(recOld, reqOld)
	if recOld.Code != http.StatusUnauthorized {
		t.Fatalf("planted token should return 401, got %d", recOld.Code)
	}

	recNew := httptest.NewRecorder()
	reqNew := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqNew.AddCookie(rotated)
	handler.ServeHTTP(recNew, reqNew)
	if recNew.Code != http.StatusOK {
		t.Fatalf("rotated token GET /api/profile expected 200, got %d", recNew.Code)
	}

	// Adding WiFi session rotates cookie again while keeping BYYT.
	recWStart := httptest.NewRecorder()
	reqWStart := httptest.NewRequest(http.MethodPost, "/api/wifi/login/start", bytes.NewBufferString(`{"preferMode":"direct"}`))
	reqWStart.Header.Set("Content-Type", "application/json")
	reqWStart.AddCookie(rotated)
	handler.ServeHTTP(recWStart, reqWStart)
	var wch domain.WifiLoginChallenge
	_ = json.Unmarshal(recWStart.Body.Bytes(), &wch)

	recWVerify := httptest.NewRecorder()
	reqWVerify := httptest.NewRequest(http.MethodPost, "/api/wifi/login/verify",
		bytes.NewBufferString(fmt.Sprintf(`{"token":%q,"account":"U202500001","password":"secret","remember":true}`, wch.Token)))
	reqWVerify.Header.Set("Content-Type", "application/json")
	reqWVerify.AddCookie(rotated)
	handler.ServeHTTP(recWVerify, reqWVerify)
	if recWVerify.Code != http.StatusOK {
		t.Fatalf("verify wifi login expected 200, got %d: %s", recWVerify.Code, recWVerify.Body.String())
	}
	dualCookie := findCookie(recWVerify.Result().Cookies(), sessionCookieName)
	if dualCookie == nil || dualCookie.Value == rotated.Value {
		t.Fatalf("wifi login should rotate session cookie, got %+v", dualCookie)
	}

	// BYYT logout while WiFi remains active rotates cookie (old dead, new retains WiFi).
	recByytOut := httptest.NewRecorder()
	reqByytOut := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	reqByytOut.AddCookie(dualCookie)
	handler.ServeHTTP(recByytOut, reqByytOut)
	wifiOnlyCookie := findCookie(recByytOut.Result().Cookies(), sessionCookieName)
	if wifiOnlyCookie == nil || wifiOnlyCookie.MaxAge <= 0 || wifiOnlyCookie.Value == dualCookie.Value {
		t.Fatalf("BYYT logout with active WiFi should rotate cookie, got %+v", wifiOnlyCookie)
	}
	recOldWifi := httptest.NewRecorder()
	reqOldWifi := httptest.NewRequest(http.MethodGet, "/api/wifi/dashboard", nil)
	reqOldWifi.AddCookie(dualCookie)
	handler.ServeHTTP(recOldWifi, reqOldWifi)
	if recOldWifi.Code != http.StatusUnauthorized {
		t.Fatalf("old token must be rejected after BYYT logout, got %d", recOldWifi.Code)
	}
	recNewWifi := httptest.NewRecorder()
	reqNewWifi := httptest.NewRequest(http.MethodGet, "/api/wifi/dashboard", nil)
	reqNewWifi.AddCookie(wifiOnlyCookie)
	handler.ServeHTTP(recNewWifi, reqNewWifi)
	if recNewWifi.Code != http.StatusOK {
		t.Fatalf("rotated token should retain WiFi dashboard, got %d", recNewWifi.Code)
	}

	// Clearing remaining WiFi + remembered credentials clears the browser cookie.
	for _, ep := range []string{"/api/wifi/logout", "/api/wifi/credentials/forget"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, ep, nil)
		req.AddCookie(wifiOnlyCookie)
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("POST %s expected 200, got %d", ep, rec.Code)
		}
		if ep == "/api/wifi/credentials/forget" {
			cleared := findCookie(rec.Result().Cookies(), sessionCookieName)
			if cleared == nil || cleared.MaxAge >= 0 || cleared.Value != "" {
				t.Fatalf("final logout should clear cookie (MaxAge<0), got %+v", cleared)
			}
		}
	}
}
