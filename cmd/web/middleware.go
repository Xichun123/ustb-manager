package main

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	maxRequestBodyBytes  = 64 << 10 // 64 KiB
	minAPIGzipBytes      = 1024     // 1 KiB
	cspHeaderValue       = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
	permissionsPolicyVal = "camera=(), microphone=(), geolocation=(), payment=()"
)

func isAPIPath(p string) bool {
	return p == "/api" || strings.HasPrefix(p, "/api/")
}

func isSlidableAPIPath(p string) bool {
	if !isAPIPath(p) {
		return false
	}
	if strings.HasPrefix(p, "/api/auth/") || strings.HasPrefix(p, "/api/wifi/login/") {
		return false
	}
	return p != "/api/wifi/logout" && p != "/api/wifi/credentials/forget" && p != "/api/runtime"
}

func appendVary(h http.Header, token string) {
	existing := h.Values("Vary")
	for _, v := range existing {
		for _, item := range strings.Split(v, ",") {
			if strings.EqualFold(strings.TrimSpace(item), token) {
				return
			}
		}
	}
	if len(existing) == 0 {
		h.Set("Vary", token)
		return
	}
	h.Set("Vary", strings.Join(existing, ", ")+", "+token)
}

func writeJSONError(w http.ResponseWriter, status int, title, detail string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"title":  title,
		"status": status,
		"detail": detail,
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status      int
	bytes       int
	wroteHeader bool
}

func (r *statusRecorder) WriteHeader(code int) {
	if r.wroteHeader {
		return
	}
	r.status = code
	r.wroteHeader = true
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Write(p []byte) (int, error) {
	if !r.wroteHeader {
		r.WriteHeader(http.StatusOK)
	}
	n, err := r.ResponseWriter.Write(p)
	r.bytes += n
	return n, err
}

func (r *statusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

func recoveryAndLogMiddleware(proxies *trustedProxies, logger func(format string, args ...any), next http.Handler) http.Handler {
	if logger == nil {
		logger = log.Printf
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		defer func() {
			if rv := recover(); rv != nil {
				logger("level=ERROR event=panic method=%s path=%s ip=%s", r.Method, r.URL.Path, proxies.clientIP(r))
				if !rec.wroteHeader {
					writeJSONError(rec, http.StatusInternalServerError, "Internal Server Error", "服务器内部错误，请稍后重试")
				}
			}
			logger("method=%s path=%s status=%d bytes=%d dur=%s ip=%s",
				r.Method, r.URL.Path, rec.status, rec.bytes, time.Since(start).Round(time.Microsecond), proxies.clientIP(r))
		}()
		next.ServeHTTP(rec, r)
	})
}

func securityHeadersMiddleware(cookieSecure bool, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", permissionsPolicyVal)
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Content-Security-Policy", cspHeaderValue)
		if cookieSecure {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		if isAPIPath(r.URL.Path) {
			h.Set("Cache-Control", "private, no-store")
			appendVary(h, "Cookie")
		}
		next.ServeHTTP(w, r)
	})
}

func newCSRFMiddleware(next http.Handler) http.Handler {
	cop := http.NewCrossOriginProtection()
	cop.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeJSONError(w, http.StatusForbidden, "Forbidden", "拒绝跨站请求")
	}))
	return cop.Handler(next)
}

func maxBodyMiddleware(limit int64, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.ContentLength > limit {
			writeJSONError(w, http.StatusRequestEntityTooLarge, "Payload Too Large", "请求体超出大小限制")
			return
		}
		if r.Body != nil && r.Body != http.NoBody {
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}

var gzipWriterPool = sync.Pool{
	New: func() any {
		gw, _ := gzip.NewWriterLevel(io.Discard, gzip.DefaultCompression)
		return gw
	},
}

type apiGzipResponseWriter struct {
	http.ResponseWriter
	status    int
	hasStatus bool
	decided   bool
	useGzip   bool
	buf       bytes.Buffer
	gz        *gzip.Writer
}

func (g *apiGzipResponseWriter) WriteHeader(code int) {
	if g.decided {
		return
	}
	g.status = code
	g.hasStatus = true
	if code == http.StatusNoContent || code == http.StatusNotModified || code < 200 {
		g.decided = true
		g.ResponseWriter.WriteHeader(code)
	}
}

func (g *apiGzipResponseWriter) Write(p []byte) (int, error) {
	if !g.hasStatus {
		g.status = http.StatusOK
		g.hasStatus = true
	}
	if g.decided {
		if g.useGzip {
			return g.gz.Write(p)
		}
		return g.ResponseWriter.Write(p)
	}
	g.buf.Write(p)
	if g.buf.Len() >= minAPIGzipBytes {
		if err := g.flushDecision(true); err != nil {
			return 0, err
		}
	}
	return len(p), nil
}

func (g *apiGzipResponseWriter) flushDecision(allowCompress bool) error {
	if g.decided {
		return nil
	}
	g.decided = true
	h := g.ResponseWriter.Header()
	ct := strings.ToLower(h.Get("Content-Type"))
	compressible := allowCompress &&
		g.buf.Len() >= minAPIGzipBytes &&
		h.Get("Content-Encoding") == "" &&
		(strings.HasPrefix(ct, "application/json") || strings.HasPrefix(ct, "application/problem+json") || strings.HasPrefix(ct, "text/"))

	if compressible {
		h.Del("Content-Length")
		h.Set("Content-Encoding", "gzip")
		appendVary(h, "Accept-Encoding")
		g.useGzip = true
		g.ResponseWriter.WriteHeader(g.status)
		gw := gzipWriterPool.Get().(*gzip.Writer)
		gw.Reset(g.ResponseWriter)
		g.gz = gw
		_, err := g.gz.Write(g.buf.Bytes())
		g.buf.Reset()
		return err
	}

	if g.hasStatus {
		g.ResponseWriter.WriteHeader(g.status)
	}
	if g.buf.Len() > 0 {
		_, err := g.ResponseWriter.Write(g.buf.Bytes())
		g.buf.Reset()
		return err
	}
	return nil
}

func (g *apiGzipResponseWriter) Close() {
	if !g.decided {
		_ = g.flushDecision(false)
	}
	if g.gz != nil {
		_ = g.gz.Close()
		g.gz.Reset(io.Discard)
		gzipWriterPool.Put(g.gz)
		g.gz = nil
	}
}

func (g *apiGzipResponseWriter) Unwrap() http.ResponseWriter {
	return g.ResponseWriter
}

func apiGzipMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isAPIPath(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		appendVary(w.Header(), "Accept-Encoding")
		if r.Method == http.MethodHead || !acceptsGzip(r) {
			next.ServeHTTP(w, r)
			return
		}
		gw := &apiGzipResponseWriter{ResponseWriter: w}
		defer gw.Close()
		next.ServeHTTP(gw, r)
	})
}
