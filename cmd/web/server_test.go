package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
)

func TestWebServerHealthOpenAPIAndSessionCookieFlow(t *testing.T) {
	byytMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			_ = json.NewEncoder(w).Encode(map[string]any{"XH": "U202500001", "XM": "测试同学"})
		case "/user/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"role": []any{}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer byytMock.Close()

	keyStr, _ := storage.GenerateKey()
	rawKey, _ := storage.ParseKey(keyStr)
	box, _ := storage.NewCipherBox(rawKey)
	st, err := storage.Open(":memory:", box)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer st.Close()

	svc := app.NewService(st, app.Options{Mode: "web-server", BYYTBaseURL: byytMock.URL})
	fakeDist := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><div id='root'></div>")},
	}
	handler, _ := newServerHandler(svc, false, fakeDist)

	// 1. Healthz & Readyz
	for _, ep := range []string{"/healthz", "/readyz", "/openapi.json", "/"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, ep, nil)
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s expected 200, got %d", ep, rec.Code)
		}
	}

	// 2. Cookie import creates HttpOnly session cookie & authenticates subsequent profile request
	rec1 := httptest.NewRecorder()
	req1 := httptest.NewRequest(http.MethodPost, "/api/auth/cookie", bytes.NewBufferString(`{"cookie":"SESSION=mock-web-sess"}`))
	req1.Header.Set("Content-Type", "application/json")
	handler.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("POST /api/auth/cookie expected 200, got %d: %s", rec1.Code, rec1.Body.String())
	}
	cookies := rec1.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != sessionCookieName || !cookies[0].HttpOnly {
		t.Fatalf("expected HttpOnly %s cookie, got %+v", sessionCookieName, cookies)
	}

	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodGet, "/api/profile", nil)
	req2.AddCookie(cookies[0])
	handler.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("GET /api/profile expected 200, got %d: %s", rec2.Code, rec2.Body.String())
	}
	for _, signedIn := range []bool{false, true} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/academic/today-cache", nil)
		if signedIn {
			req.AddCookie(cookies[0])
		}
		handler.ServeHTTP(rec, req)
		if !signedIn && rec.Code != http.StatusUnauthorized {
			t.Fatalf("anonymous preview returned %d", rec.Code)
		}
		if signedIn && (rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "private, no-store") {
			t.Fatalf("unexpected preview response %d, cache control %q", rec.Code, rec.Header().Get("Cache-Control"))
		}
	}

	var prof map[string]any
	_ = json.Unmarshal(rec2.Body.Bytes(), &prof)
	if prof["studentId"] != "U202500001" {
		t.Fatalf("unexpected profile payload: %+v", prof)
	}
}
