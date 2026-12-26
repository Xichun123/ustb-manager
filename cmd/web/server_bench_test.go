package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func BenchmarkStaticAssetGzipAndETag(b *testing.B) {
	jsPayload := []byte(strings.Repeat("export function renderCourseCard(id){return id+'-ustb-manager';}\n", 1500))
	h := newStaticHandler(fstest.MapFS{"assets/app.js": &fstest.MapFile{Data: jsPayload}})

	probe := httptest.NewRecorder()
	probeReq := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	probeReq.Header.Set("Accept-Encoding", "gzip")
	h.ServeHTTP(probe, probeReq)
	etag := probe.Header().Get("ETag")

	b.Run("PrecompressedGzip", func(b *testing.B) {
		req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				b.Fatalf("unexpected status %d", rec.Code)
			}
		}
	})

	b.Run("ETag304", func(b *testing.B) {
		req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
		req.Header.Set("If-None-Match", etag)
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusNotModified {
				b.Fatalf("unexpected status %d", rec.Code)
			}
		}
	})
}

func BenchmarkAPIDynamicGzip(b *testing.B) {
	payload, _ := json.Marshal(map[string]any{
		"items": strings.Split(strings.Repeat("操作系统原理,", 400), ","),
	})
	h := apiGzipMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(payload)
	}))
	req := httptest.NewRequest(http.MethodGet, "/api/notices", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Header().Get("Content-Encoding") != "gzip" {
			b.Fatalf("unexpected response %d / %q", rec.Code, rec.Header().Get("Content-Encoding"))
		}
	}
}
