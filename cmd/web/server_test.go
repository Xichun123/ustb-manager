package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/danielgtaylor/huma/v2"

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
		case "/Self/service/getMacList", "/Self/bill/getMonthPay", "/Self/bill/getPayMent":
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
		if rec.Code != http.StatusOK || !strings.HasPrefix(rec.Header().Get("Content-Type"), "application/json") || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("GET %s unexpected probe response: %d / %+v", ep, rec.Code, rec.Header())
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
	if rotated == nil || !rotated.HttpOnly || rotated.Value == "" || rotated.Value == plantedToken || rotated.MaxAge != int(opts.SessionTTL.Seconds()) {
		t.Fatalf("expected rotated HttpOnly cookie != planted token with MaxAge=%d, got %+v", int(opts.SessionTTL.Seconds()), rotated)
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

func TestWebServerStaticBoundariesGzipAndETag304(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	bigJS := strings.Repeat("export const ustbManagerChunk = 'hello world';\n", 120)
	fakeDist := fstest.MapFS{
		"index.html":    &fstest.MapFile{Data: []byte("<!doctype html><script src='/theme-init.js'></script><div id='root'></div>")},
		"theme-init.js": &fstest.MapFile{Data: []byte("!function(){document.documentElement.classList.add('ready')}();")},
		".keep":         &fstest.MapFile{Data: []byte("")},
		"assets/app.js": &fstest.MapFile{Data: []byte(bigJS)},
	}
	handler, _, _ := newServerHandler(svc, defaultTestOpts(st), fakeDist)

	for _, ep := range []string{"/assets/", "/assets", "/assets/missing.js", "/missing.png", "/.keep", "/.env", "/api"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s expected 404, got %d", ep, rec.Code)
		}
	}

	recPost := httptest.NewRecorder()
	handler.ServeHTTP(recPost, httptest.NewRequest(http.MethodPost, "/schedule", nil))
	if recPost.Code != http.StatusMethodNotAllowed || recPost.Header().Get("Allow") != "GET, HEAD" {
		t.Fatalf("POST /schedule expected 405 Allow GET, HEAD, got %d / %q", recPost.Code, recPost.Header().Get("Allow"))
	}

	for _, ep := range []string{"/", "/schedule", "/theme-init.js"} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, ep, nil))
		if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-cache" || rec.Header().Get("ETag") == "" {
			t.Fatalf("GET %s expected 200 no-cache + ETag, got %d / %q / %q", ep, rec.Code, rec.Header().Get("Cache-Control"), rec.Header().Get("ETag"))
		}
	}

	recAsset := httptest.NewRecorder()
	reqAsset := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	reqAsset.Header.Set("Accept-Encoding", "gzip")
	handler.ServeHTTP(recAsset, reqAsset)
	if recAsset.Code != http.StatusOK ||
		recAsset.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" ||
		recAsset.Header().Get("Content-Encoding") != "gzip" ||
		!strings.Contains(recAsset.Header().Get("Vary"), "Accept-Encoding") ||
		recAsset.Body.Len() >= len(bigJS) {
		t.Fatalf("unexpected static gzip response: code=%d hdr=%+v len=%d", recAsset.Code, recAsset.Header(), recAsset.Body.Len())
	}
	zr, err := gzip.NewReader(bytes.NewReader(recAsset.Body.Bytes()))
	if err != nil {
		t.Fatalf("gzip reader: %v", err)
	}
	decoded, _ := io.ReadAll(zr)
	_ = zr.Close()
	if string(decoded) != bigJS {
		t.Fatalf("decompressed static asset mismatch")
	}

	rec304 := httptest.NewRecorder()
	req304 := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	req304.Header.Set("If-None-Match", recAsset.Header().Get("ETag"))
	handler.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified || rec304.Body.Len() != 0 {
		t.Fatalf("If-None-Match expected 304 empty body, got %d (%d bytes)", rec304.Code, rec304.Body.Len())
	}

	recLogin := httptest.NewRecorder()
	reqLogin := httptest.NewRequest(http.MethodPost, "/api/auth/cookie", bytes.NewBufferString(`{"cookie":"SESSION=mock-gzip"}`))
	reqLogin.Header.Set("Content-Type", "application/json")
	handler.ServeHTTP(recLogin, reqLogin)
	sessCookie := findCookie(recLogin.Result().Cookies(), sessionCookieName)

	recAPI := httptest.NewRecorder()
	reqAPI := httptest.NewRequest(http.MethodGet, "/api/notices?page=1&pageSize=25", nil)
	reqAPI.Header.Set("Accept-Encoding", "gzip")
	reqAPI.AddCookie(sessCookie)
	handler.ServeHTTP(recAPI, reqAPI)
	if recAPI.Code != http.StatusOK || recAPI.Header().Get("Content-Encoding") != "gzip" ||
		!strings.Contains(recAPI.Header().Get("Vary"), "Accept-Encoding") ||
		!strings.Contains(recAPI.Header().Get("Vary"), "Cookie") {
		t.Fatalf("expected gzipped API response with Vary Accept-Encoding & Cookie, got %d / %+v", recAPI.Code, recAPI.Header())
	}
	azr, err := gzip.NewReader(bytes.NewReader(recAPI.Body.Bytes()))
	if err != nil {
		t.Fatalf("api gzip reader: %v", err)
	}
	apiDecoded, _ := io.ReadAll(azr)
	_ = azr.Close()
	if !strings.Contains(string(apiDecoded), "本科教学评优") {
		t.Fatalf("unexpected decoded API gzip payload")
	}
}

func TestWebServerBodyLimitPanicRecoveryAndErrorSanitization(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	var logMu sync.Mutex
	var logs []string
	opts := defaultTestOpts(st)
	opts.Logger = func(format string, args ...any) {
		logMu.Lock()
		logs = append(logs, fmt.Sprintf(format, args...))
		logMu.Unlock()
	}
	handler, _, _ := newServerHandler(svc, opts, nil)

	oversized := `{"cookie":"` + strings.Repeat("a", maxRequestBodyBytes+128) + `"}`
	for _, chunked := range []bool{false, true} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/cookie", bytes.NewBufferString(oversized))
		req.Header.Set("Content-Type", "application/json")
		if chunked {
			req.ContentLength = -1
		}
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("chunked=%v oversized body expected 413, got %d", chunked, rec.Code)
		}
	}

	panicWrapped := recoveryAndLogMiddleware(parseTrustedProxies(""), opts.Logger, http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("sensitive internal panic token=super-secret-value")
	}))
	recPanic := httptest.NewRecorder()
	reqPanic := httptest.NewRequest(http.MethodGet, "/api/profile?phone=13800138000", nil)
	reqPanic.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "super_secret_session_cookie_1234567890"})
	panicWrapped.ServeHTTP(recPanic, reqPanic)
	if recPanic.Code != http.StatusInternalServerError || strings.Contains(recPanic.Body.String(), "super-secret") {
		t.Fatalf("panic recovery failed: %d / %s", recPanic.Code, recPanic.Body.String())
	}
	logMu.Lock()
	joinedLogs := strings.Join(logs, "\n")
	logMu.Unlock()
	if strings.Contains(joinedLogs, "13800138000") || strings.Contains(joinedLogs, "super_secret") || strings.Contains(joinedLogs, "super-secret") {
		t.Fatalf("sanitized logs leaked secret material: %s", joinedLogs)
	}

	_ = st.Close()
	recReady := httptest.NewRecorder()
	handler.ServeHTTP(recReady, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if recReady.Code != http.StatusServiceUnavailable || !strings.HasPrefix(recReady.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("closed DB /readyz expected 503 JSON, got %d / %q", recReady.Code, recReady.Header().Get("Content-Type"))
	}

	recDBErr := httptest.NewRecorder()
	reqDBErr := httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	reqDBErr.AddCookie(&http.Cookie{Name: sessionCookieName, Value: "valid_session_token_for_closed_db_check_123"})
	handler.ServeHTTP(recDBErr, reqDBErr)
	if recDBErr.Code != http.StatusInternalServerError {
		t.Fatalf("closed DB expected 500, got %d", recDBErr.Code)
	}
	lowerBody := strings.ToLower(recDBErr.Body.String())
	for _, leak := range []string{"sqlite", "sql:", "database", "decrypt", "cipher"} {
		if strings.Contains(lowerBody, leak) {
			t.Fatalf("500 response leaked internal keyword %q: %s", leak, recDBErr.Body.String())
		}
	}

	cases := []struct {
		err        error
		wantStatus int
	}{
		{context.DeadlineExceeded, http.StatusGatewayTimeout},
		{context.Canceled, 499},
		{domain.ErrSessionExpired, http.StatusUnauthorized},
		{domain.ErrRateLimited, http.StatusTooManyRequests},
		{domain.ErrUnavailable, http.StatusServiceUnavailable},
		{domain.ErrInvalidInput, http.StatusBadRequest},
		{domain.ErrCourseConflict, http.StatusConflict},
		{domain.ErrCourseBlocked, http.StatusForbidden},
		{errors.New("滑块验证会话已过期，请刷新拼图"), http.StatusBadRequest},
		{errors.New("decrypt session: cipher: message authentication failed"), http.StatusInternalServerError},
		{errors.New("SQLITE_BUSY: database is locked"), http.StatusInternalServerError},
	}
	for _, tc := range cases {
		mapped := mapServiceError(tc.err, func(string, ...any) {})
		var se huma.StatusError
		if !errors.As(mapped, &se) || se.GetStatus() != tc.wantStatus {
			t.Fatalf("mapServiceError(%v) expected %d, got %v", tc.err, tc.wantStatus, mapped)
		}
	}
}

func TestWebServerTrustedProxiesAndRateLimiting(t *testing.T) {
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	var nowMu sync.Mutex
	curTime := time.Now().UTC().Truncate(time.Second)
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return curTime
	}

	opts := defaultTestOpts(st)
	opts.TrustedProxies = parseTrustedProxies("127.0.0.1,10.0.0.0/8")
	opts.AuthRateLimit = rateLimitSpec{RatePerMinute: 6, Burst: 2}
	opts.APIRateLimit = rateLimitSpec{RatePerMinute: 60, Burst: 3}
	opts.Now = nowFn
	handler, _, _ := newServerHandler(svc, opts, nil)

	// Multi-header X-Forwarded-For uses rightmost untrusted hop and defeats rotating spoofed headers.
	probeReq := httptest.NewRequest(http.MethodGet, "/api/runtime", nil)
	probeReq.RemoteAddr = "127.0.0.1:43210"
	probeReq.Header.Add("X-Forwarded-For", "198.51.100.1")
	probeReq.Header.Add("X-Forwarded-For", "203.0.113.77, 10.0.0.9")
	if got := opts.TrustedProxies.clientIP(probeReq); got != "203.0.113.77" {
		t.Fatalf("expected rightmost untrusted IP across multiple XFF headers, got %q", got)
	}

	for i := 0; i < 3; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
		req.RemoteAddr = "127.0.0.1:43210"
		req.Header.Add("X-Forwarded-For", fmt.Sprintf("1.1.1.%d", i+1))
		req.Header.Add("X-Forwarded-For", "203.0.113.9, 10.0.0.5")
		handler.ServeHTTP(rec, req)
		if i < 2 && rec.Code != http.StatusOK {
			t.Fatalf("attempt %d expected 200, got %d", i+1, rec.Code)
		}
		if i == 2 {
			ra, err := strconv.Atoi(rec.Header().Get("Retry-After"))
			if rec.Code != http.StatusTooManyRequests || err != nil || ra < 1 {
				t.Fatalf("3rd auth request expected 429 + Retry-After>=1, got %d / %q", rec.Code, rec.Header().Get("Retry-After"))
			}
		}
	}

	// Untrusted peer cannot spoof XFF to bypass rate limit.
	for i := 0; i < 3; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
		req.RemoteAddr = "198.51.100.20:55555"
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("198.51.100.%d", i+50))
		handler.ServeHTTP(rec, req)
		if i == 2 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("untrusted XFF spoof should hit 429, got %d", rec.Code)
		}
	}

	nowMu.Lock()
	curTime = curTime.Add(15 * time.Second)
	nowMu.Unlock()
	recRefilled := httptest.NewRecorder()
	reqRefilled := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	reqRefilled.RemoteAddr = "198.51.100.20:55555"
	handler.ServeHTTP(recRefilled, reqRefilled)
	if recRefilled.Code != http.StatusOK {
		t.Fatalf("after refill expected 200, got %d", recRefilled.Code)
	}

	for i := 0; i < 4; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/runtime", nil)
		req.RemoteAddr = "198.51.100.99:40000"
		handler.ServeHTTP(rec, req)
		if i == 3 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("4th api attempt expected 429, got %d", rec.Code)
		}
	}
	for i := 0; i < 5; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		req.RemoteAddr = "198.51.100.99:40000"
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("/healthz must never be rate limited, got %d", rec.Code)
		}
	}
}

func TestWebServerSlidingSessionTTLAndValidationBounds(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	var nowMu sync.Mutex
	curTime := time.Now().UTC().Truncate(time.Second)
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return curTime
	}

	opts := defaultTestOpts(st)
	opts.SessionTTL = 10 * 24 * time.Hour
	opts.Now = nowFn
	handler, _, _ := newServerHandler(svc, opts, nil)

	recLogin := httptest.NewRecorder()
	reqLogin := httptest.NewRequest(http.MethodPost, "/api/auth/cookie", bytes.NewBufferString(`{"cookie":"SESSION=slide-test"}`))
	reqLogin.Header.Set("Content-Type", "application/json")
	handler.ServeHTTP(recLogin, reqLogin)
	ck := findCookie(recLogin.Result().Cookies(), sessionCookieName)
	if recLogin.Code != http.StatusOK || ck == nil {
		t.Fatalf("login expected 200 + cookie, got %d / %+v", recLogin.Code, ck)
	}
	sess1, err := st.LoadSession(context.Background(), storage.HashToken(ck.Value))
	if err != nil || sess1 == nil || sess1.ExpiresAt.Unix() != curTime.Add(opts.SessionTTL).Unix() {
		t.Fatalf("unexpected initial session: %+v err=%v", sess1, err)
	}

	nowMu.Lock()
	curTime = curTime.Add(time.Hour)
	nowMu.Unlock()
	recEarly := httptest.NewRecorder()
	reqEarly := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqEarly.AddCookie(ck)
	handler.ServeHTTP(recEarly, reqEarly)
	if recEarly.Code != http.StatusOK || len(recEarly.Result().Cookies()) != 0 {
		t.Fatalf("early request should not re-issue cookie, got %d / %+v", recEarly.Code, recEarly.Result().Cookies())
	}

	nowMu.Lock()
	curTime = curTime.Add(6 * 24 * time.Hour)
	nowMu.Unlock()
	recSlide := httptest.NewRecorder()
	reqSlide := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqSlide.AddCookie(ck)
	handler.ServeHTTP(recSlide, reqSlide)
	refreshed := findCookie(recSlide.Result().Cookies(), sessionCookieName)
	if recSlide.Code != http.StatusOK || refreshed == nil || refreshed.Value != ck.Value {
		t.Fatalf("sliding profile expected 200 + refreshed cookie, got %d / %+v", recSlide.Code, refreshed)
	}
	sess2, _ := st.LoadSession(context.Background(), storage.HashToken(ck.Value))
	if sess2 == nil || !sess2.ExpiresAt.After(sess1.ExpiresAt) {
		t.Fatalf("expected ExpiresAt to slide forward: before=%v after=%v", sess1.ExpiresAt, sess2)
	}

	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/grades?pageSize=9999", ""},
		{http.MethodGet, "/api/academic/calendar?month=13", ""},
		{http.MethodPost, "/api/selection/select", `{"methodCode":"bx"}`},
		{http.MethodPost, "/api/selection/cart/remove", `{"methodCode":"bx","actionIds":[]}`},
		{http.MethodPost, "/api/selection/cart/submit", `{}`},
	} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
		if tc.body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		req.AddCookie(ck)
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s %s expected 422, got %d", tc.method, tc.path, rec.Code)
		}
	}
}

func TestWebServerEnvParsingAndMalformedCookieRejection(t *testing.T) {
	if d := envDuration("USTB_NONEXISTENT_TEST_KEY", 30*24*time.Hour); d != 30*24*time.Hour {
		t.Fatalf("expected fallback duration, got %v", d)
	}
	t.Setenv("USTB_TEST_TTL_DAYS", "14d")
	if d := envDuration("USTB_TEST_TTL_DAYS", time.Hour); d != 14*24*time.Hour {
		t.Fatalf("expected 14d, got %v", d)
	}
	spec := parseRateLimitSpec("40/m:12", rateLimitSpec{RatePerMinute: 20, Burst: 10})
	if spec.RatePerMinute != 40 || spec.Burst != 12 {
		t.Fatalf("unexpected rate limit spec: %+v", spec)
	}
	if parseRateLimitSpec("off", spec).enabled() {
		t.Fatalf("expected disabled spec for 'off'")
	}
	for _, bad := range []string{"", "short", strings.Repeat("a", 200), "has space in token 12345678901234567890"} {
		if isValidSessionToken(bad) {
			t.Fatalf("token %q should be rejected", bad)
		}
	}
	if tok, _ := storage.RandomToken(); !isValidSessionToken(tok) {
		t.Fatalf("RandomToken should be accepted")
	}
}

func TestWebServerConcurrentQRPollNeverIssuesEmptySessionCookie(t *testing.T) {
	var (
		completeCalls   atomic.Int32
		gateMu          sync.Mutex
		completeStarted chan struct{}
		completeRelease chan struct{}
		gateOnce        sync.Once
		srv             *httptest.Server
	)
	resetGate := func() {
		gateMu.Lock()
		completeStarted = make(chan struct{})
		completeRelease = make(chan struct{})
		gateOnce = sync.Once{}
		gateMu.Unlock()
	}

	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/login/code":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "qr-web-ok", Path: "/"})
			fmt.Fprint(w, `{"code":200}`)
		case "/UserManager/queryxsxx":
			fmt.Fprint(w, `{"XH":"U202500099","XM":"网页扫码同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		case "/connect/qrpage":
			fmt.Fprint(w, `<script>var sid = "mockabcdef1234567890abcdef123456";</script>`)
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			fmt.Fprint(w, `{"code":1,"data":"qr-web-code"}`)
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklckabcdef1234", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			fmt.Fprint(w, `{"code":200,"data":{}}`)
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app1",
					"returnUrl":   srv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mocklckabcdef1234",
					"url":         srv.URL + "/connect/qrpage",
					"randomToken": "rand-web",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			completeCalls.Add(1)
			gateMu.Lock()
			started, release := completeStarted, completeRelease
			gateOnce.Do(func() { close(started) })
			gateMu.Unlock()
			<-release
			dest := url.QueryEscape(srv.URL + "/oauth/login/code?code=ok&state=null")
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprintf(w, `<script>var actionType="GET";var locationValue="%s";</script>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	svc := app.NewService(st, app.Options{
		Mode:                   "web-server",
		SSOBaseURL:             srv.URL,
		SISBaseURL:             srv.URL,
		BYYTBaseURL:            srv.URL,
		DisableLocalWifiPortal: true,
	})
	t.Cleanup(func() { _ = svc.Close() })

	opts := defaultTestOpts(st)
	opts.AuthRateLimit = rateLimitSpec{}
	opts.APIRateLimit = rateLimitSpec{}
	handler, _, _ := newServerHandler(svc, opts, nil)

	type pollResult struct {
		code   int
		status string
		cookie *http.Cookie
	}
	for _, tc := range []struct {
		name           string
		existingCookie *http.Cookie
	}{
		{"anonymous", nil},
		{"existing-cookie", &http.Cookie{Name: sessionCookieName, Value: "existing_pre_login_session_token_1234567890"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			resetGate()
			recStart := httptest.NewRecorder()
			handler.ServeHTTP(recStart, httptest.NewRequest(http.MethodPost, "/api/auth/qr/start", nil))
			var ch domain.QRChallenge
			if recStart.Code != http.StatusOK || json.Unmarshal(recStart.Body.Bytes(), &ch) != nil || ch.ChallengeID == "" {
				t.Fatalf("POST /api/auth/qr/start failed: %d / %s", recStart.Code, recStart.Body.String())
			}

			doPoll := func() pollResult {
				rec := httptest.NewRecorder()
				req := httptest.NewRequest(http.MethodPost, "/api/auth/qr/poll", bytes.NewBufferString(fmt.Sprintf(`{"challengeId":%q}`, ch.ChallengeID)))
				req.Header.Set("Content-Type", "application/json")
				if tc.existingCookie != nil {
					req.AddCookie(tc.existingCookie)
				}
				handler.ServeHTTP(rec, req)
				var out domain.QRPollResult
				_ = json.Unmarshal(rec.Body.Bytes(), &out)
				return pollResult{code: rec.Code, status: out.Status, cookie: findCookie(rec.Result().Cookies(), sessionCookieName)}
			}

			resCh := make(chan pollResult, 2)
			go func() { resCh <- doPoll() }()
			<-completeStarted
			go func() { resCh <- doPoll() }()
			time.Sleep(20 * time.Millisecond)
			close(completeRelease)

			var cookies []*http.Cookie
			confirmed := 0
			for i := 0; i < 2; i++ {
				r := <-resCh
				if r.code != http.StatusOK {
					t.Fatalf("poll expected 200, got %d", r.code)
				}
				if r.status == "confirmed" {
					confirmed++
				}
				if r.cookie != nil {
					cookies = append(cookies, r.cookie)
				}
			}
			if len(cookies) != 1 || cookies[0].Value == "" || (tc.existingCookie != nil && cookies[0].Value == tc.existingCookie.Value) {
				t.Fatalf("expected exactly 1 non-empty rotated Set-Cookie, got confirmed=%d cookies=%+v", confirmed, cookies)
			}
			if tc.existingCookie == nil && confirmed != 1 {
				t.Fatalf("anonymous concurrent poll expected 1 confirmed, got %d", confirmed)
			}
			recProf := httptest.NewRecorder()
			reqProf := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
			reqProf.AddCookie(cookies[0])
			handler.ServeHTTP(recProf, reqProf)
			if recProf.Code != http.StatusOK {
				t.Fatalf("issued QR cookie failed /api/profile: %d", recProf.Code)
			}
		})
	}
	if got := completeCalls.Load(); got != 2 {
		t.Fatalf("expected exactly 2 CompleteQR calls across 2 challenges, got %d", got)
	}
}
