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

	for _, ep := range []string{"/assets/", "/assets", "/assets/missing.js", "/missing.png", "/.keep", "/.env", "/api", "/openapi.yaml", "/schemas/Foo.json"} {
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

func TestWebServerLocalWifiPortalDisabledByDefault(t *testing.T) {
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	handler, _, _ := newServerHandler(svc, defaultTestOpts(st), nil)

	start := time.Now()
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/wifi/portal", nil))
	if rec.Code != http.StatusOK || time.Since(start) > 100*time.Millisecond {
		t.Fatalf("GET /api/wifi/portal expected fast 200, got %d in %s", rec.Code, time.Since(start))
	}
	var status domain.WifiPortalStatus
	_ = json.Unmarshal(rec.Body.Bytes(), &status)
	if status.Reachable || status.Authenticated {
		t.Fatalf("expected reachable=false when disabled, got %+v", status)
	}
}

func TestWebServerTrustedProxiesAndRateLimiting(t *testing.T) {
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
	opts.TrustedProxies = parseTrustedProxies("127.0.0.1,10.0.0.0/8")
	opts.AuthRateLimit = rateLimitSpec{RatePerMinute: 6, Burst: 2}
	opts.APIRateLimit = rateLimitSpec{RatePerMinute: 60, Burst: 3}
	opts.Now = nowFn

	handler, _, limiter := newServerHandler(svc, opts, nil)
	ctx, cancel := context.WithCancel(context.Background())
	limiter.StartCleanup(ctx)
	t.Cleanup(func() {
		cancel()
		limiter.Close()
	})

	for i := 0; i < 3; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
		req.RemoteAddr = "127.0.0.1:43210"
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("1.1.1.%d, 203.0.113.9, 10.0.0.5", i+1))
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
	if err != nil || sess1 == nil {
		t.Fatalf("LoadSession after login failed: %v", err)
	}
	if sess1.ExpiresAt.Unix() != curTime.Add(opts.SessionTTL).Unix() {
		t.Fatalf("expected initial ExpiresAt=%d, got %d", curTime.Add(opts.SessionTTL).Unix(), sess1.ExpiresAt.Unix())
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

func TestWebServerMultipleXForwardedForHeadersPreventSpoofing(t *testing.T) {
	mock := newTestMockUpstream(t)
	st := newTestStore(t)
	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: mock.URL, DisableLocalWifiPortal: true})
	t.Cleanup(func() { _ = svc.Close() })

	opts := defaultTestOpts(st)
	opts.TrustedProxies = parseTrustedProxies("127.0.0.1,10.0.0.0/8")
	opts.AuthRateLimit = rateLimitSpec{RatePerMinute: 6, Burst: 2}
	handler, _, _ := newServerHandler(svc, opts, nil)

	// Direct unit check on multi-header X-Forwarded-For parsing.
	probeReq := httptest.NewRequest(http.MethodGet, "/api/runtime", nil)
	probeReq.RemoteAddr = "127.0.0.1:43210"
	probeReq.Header.Add("X-Forwarded-For", "198.51.100.1")
	probeReq.Header.Add("X-Forwarded-For", "203.0.113.77, 10.0.0.9")
	if got := opts.TrustedProxies.clientIP(probeReq); got != "203.0.113.77" {
		t.Fatalf("expected rightmost untrusted IP across multiple XFF headers (203.0.113.77), got %q", got)
	}

	// Attacker rotates the first spoofed XFF header while proxy appends a second XFF header;
	// all requests still map to 203.0.113.77 and trip the burst=2 limit on the 3rd attempt.
	for i := 0; i < 3; i++ {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
		req.RemoteAddr = "127.0.0.1:43210"
		req.Header.Add("X-Forwarded-For", fmt.Sprintf("1.2.3.%d", i+1))
		req.Header.Add("X-Forwarded-For", "203.0.113.77, 10.0.0.9")
		handler.ServeHTTP(rec, req)
		if i < 2 && rec.Code != http.StatusOK {
			t.Fatalf("multi-XFF attempt %d expected 200, got %d", i+1, rec.Code)
		}
		if i == 2 && rec.Code != http.StatusTooManyRequests {
			t.Fatalf("multi-XFF spoof should hit 429 on 3rd attempt, got %d", rec.Code)
		}
	}
}

func TestIPRateLimiterLRUEvictionAndFullTableLatency(t *testing.T) {
	curTime := time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return curTime }

	// 1. Small-table LRU semantics: promoting oldest IP preserves it when full table evicts.
	small := newIPRateLimiter(rateLimitSpec{RatePerMinute: 60, Burst: 10}, nowFn)
	small.maxBuckets = 10
	for i := 0; i < 10; i++ {
		curTime = curTime.Add(time.Second)
		if ok, _ := small.allow(fmt.Sprintf("ip-%d", i)); !ok {
			t.Fatalf("unexpected deny for ip-%d", i)
		}
	}
	// Promote ip-0 to MRU so ip-1 becomes LRU tail.
	curTime = curTime.Add(time.Second)
	small.allow("ip-0")
	curTime = curTime.Add(time.Second)
	small.allow("ip-10")

	if _, ok := small.buckets["ip-0"]; !ok {
		t.Fatal("expected recently touched ip-0 to survive LRU eviction")
	}
	if _, ok := small.buckets["ip-1"]; ok {
		t.Fatal("expected least-recently-used ip-1 to be evicted")
	}
	if len(small.buckets) != small.order.Len() {
		t.Fatalf("bucket map (%d) and LRU list (%d) diverged", len(small.buckets), small.order.Len())
	}

	// Idle tail purge drops expired buckets while keeping freshly touched ones.
	curTime = curTime.Add(rateBucketIdleTTL + time.Minute)
	small.allow("ip-fresh")
	small.purgeIdle(curTime)
	if len(small.buckets) != 1 || small.order.Len() != 1 {
		t.Fatalf("expected only ip-fresh after purgeIdle, got map=%d list=%d", len(small.buckets), small.order.Len())
	}

	// 2. Full 16384-bucket random-IP flood eviction must execute in O(k) milliseconds, not O(N^2).
	full := newIPRateLimiter(rateLimitSpec{RatePerMinute: 60, Burst: 5}, nowFn)
	for i := 0; i < maxRateLimitBuckets; i++ {
		ip := fmt.Sprintf("10.%d.%d.%d", (i>>16)&0xff, (i>>8)&0xff, i&0xff)
		full.allow(ip)
	}
	if len(full.buckets) != maxRateLimitBuckets || full.order.Len() != maxRateLimitBuckets {
		t.Fatalf("expected full table %d, got map=%d list=%d", maxRateLimitBuckets, len(full.buckets), full.order.Len())
	}

	start := time.Now()
	full.allow("198.51.100.250")
	elapsed := time.Since(start)

	wantLen := maxRateLimitBuckets - (maxRateLimitBuckets / 10) + 1
	if len(full.buckets) != wantLen || full.order.Len() != wantLen {
		t.Fatalf("expected post-eviction size %d, got map=%d list=%d", wantLen, len(full.buckets), full.order.Len())
	}
	if elapsed > 200*time.Millisecond {
		t.Fatalf("full-table LRU eviction took too long (%v), expected O(k) ms-level latency", elapsed)
	}
}

func TestWebServerConcurrentQRPollNeverIssuesEmptySessionCookie(t *testing.T) {
	var completeCalls atomic.Int32
	var completeGateMu sync.Mutex
	var completeStarted chan struct{}
	var completeRelease chan struct{}
	var gateOnce sync.Once

	resetGate := func() {
		completeGateMu.Lock()
		completeStarted = make(chan struct{})
		completeRelease = make(chan struct{})
		gateOnce = sync.Once{}
		completeGateMu.Unlock()
	}

	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/login/code":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "qr-web-ok", Path: "/"})
			fmt.Fprint(w, `{"code":200}`)
		case "/UserManager/queryxsxx":
			fmt.Fprint(w, `{"XH":"U202500099","XM":"网页扫码同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer byytSrv.Close()

	sisSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/connect/qrpage":
			fmt.Fprint(w, `<script>var sid = "mockabcdef1234567890abcdef123456";</script>`)
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			fmt.Fprint(w, `{"code":1,"data":"qr-web-code"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer sisSrv.Close()

	var ssoSrv *httptest.Server
	ssoSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklckabcdef1234", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			fmt.Fprint(w, `{"code":200,"data":{}}`)
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app1",
					"returnUrl":   ssoSrv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mocklckabcdef1234",
					"url":         sisSrv.URL + "/connect/qrpage",
					"randomToken": "rand-web",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			completeCalls.Add(1)
			completeGateMu.Lock()
			started := completeStarted
			release := completeRelease
			gateOnce.Do(func() { close(started) })
			completeGateMu.Unlock()
			<-release
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=ok&state=null")
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprintf(w, `<script>var actionType="GET";var locationValue="%s";</script>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ssoSrv.Close()

	st := newTestStore(t)
	svc := app.NewService(st, app.Options{
		Mode:                   "web-server",
		SSOBaseURL:             ssoSrv.URL,
		SISBaseURL:             sisSrv.URL,
		BYYTBaseURL:            byytSrv.URL,
		DisableLocalWifiPortal: true,
	})
	t.Cleanup(func() { _ = svc.Close() })

	opts := defaultTestOpts(st)
	opts.AuthRateLimit = rateLimitSpec{}
	opts.APIRateLimit = rateLimitSpec{}
	handler, _, _ := newServerHandler(svc, opts, nil)

	startChallenge := func() string {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/auth/qr/start", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("POST /api/auth/qr/start expected 200, got %d: %s", rec.Code, rec.Body.String())
		}
		var ch domain.QRChallenge
		if err := json.Unmarshal(rec.Body.Bytes(), &ch); err != nil || ch.ChallengeID == "" {
			t.Fatalf("unexpected QR challenge: %v / %+v", err, ch)
		}
		return ch.ChallengeID
	}

	type pollResult struct {
		code   int
		status string
		cookie *http.Cookie
	}
	doPoll := func(chID string, existingCookie *http.Cookie) pollResult {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/auth/qr/poll", bytes.NewBufferString(fmt.Sprintf(`{"challengeId":%q}`, chID)))
		req.Header.Set("Content-Type", "application/json")
		if existingCookie != nil {
			req.AddCookie(existingCookie)
		}
		handler.ServeHTTP(rec, req)
		var out domain.QRPollResult
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return pollResult{
			code:   rec.Code,
			status: out.Status,
			cookie: findCookie(rec.Result().Cookies(), sessionCookieName),
		}
	}

	// Case 1: Anonymous concurrent double-poll (no existing ustb_session cookie).
	// Exactly one response may issue a valid authenticated cookie; the concurrent peer must NEVER emit an empty session cookie.
	resetGate()
	ch1 := startChallenge()
	resCh1 := make(chan pollResult, 2)
	go func() { resCh1 <- doPoll(ch1, nil) }()
	<-completeStarted
	go func() { resCh1 <- doPoll(ch1, nil) }()
	time.Sleep(20 * time.Millisecond)
	close(completeRelease)

	var anonCookies []*http.Cookie
	confirmedAnon := 0
	for i := 0; i < 2; i++ {
		r := <-resCh1
		if r.code != http.StatusOK {
			t.Fatalf("anonymous poll expected 200, got %d", r.code)
		}
		if r.status == "confirmed" {
			confirmedAnon++
		}
		if r.cookie != nil {
			anonCookies = append(anonCookies, r.cookie)
		}
	}
	if confirmedAnon != 1 || len(anonCookies) != 1 {
		t.Fatalf("anonymous concurrent poll expected 1 confirmed & 1 Set-Cookie, got confirmed=%d cookies=%d", confirmedAnon, len(anonCookies))
	}
	recProfile1 := httptest.NewRecorder()
	reqProfile1 := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqProfile1.AddCookie(anonCookies[0])
	handler.ServeHTTP(recProfile1, reqProfile1)
	if recProfile1.Code != http.StatusOK {
		t.Fatalf("issued anonymous QR session cookie failed /api/profile: %d", recProfile1.Code)
	}

	// Case 2: Concurrent double-poll WITH an existing cookie (session rotation).
	// Exactly one response rotates and emits Set-Cookie; the second never emits an empty rotated cookie.
	resetGate()
	ch2 := startChallenge()
	existingTok := "existing_pre_login_session_token_1234567890"
	existingCk := &http.Cookie{Name: sessionCookieName, Value: existingTok}
	resCh2 := make(chan pollResult, 2)
	go func() { resCh2 <- doPoll(ch2, existingCk) }()
	<-completeStarted
	go func() { resCh2 <- doPoll(ch2, existingCk) }()
	time.Sleep(20 * time.Millisecond)
	close(completeRelease)

	var rotCookies []*http.Cookie
	for i := 0; i < 2; i++ {
		r := <-resCh2
		if r.code != http.StatusOK {
			t.Fatalf("existing-cookie poll expected 200, got %d", r.code)
		}
		if r.cookie != nil {
			rotCookies = append(rotCookies, r.cookie)
		}
	}
	if len(rotCookies) != 1 || rotCookies[0].Value == existingTok {
		t.Fatalf("existing-cookie concurrent poll expected exactly 1 rotated Set-Cookie, got %+v", rotCookies)
	}
	recProfile2 := httptest.NewRecorder()
	reqProfile2 := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	reqProfile2.AddCookie(rotCookies[0])
	handler.ServeHTTP(recProfile2, reqProfile2)
	if recProfile2.Code != http.StatusOK {
		t.Fatalf("rotated QR session cookie failed /api/profile: %d", recProfile2.Code)
	}
	if got := completeCalls.Load(); got != 2 {
		t.Fatalf("expected exactly 2 CompleteQR calls across 2 challenges, got %d", got)
	}
}
