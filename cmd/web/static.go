package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
)

const minPrecompressBytes = 256

type staticAsset struct {
	raw          []byte
	gz           []byte
	etag         string
	contentType  string
	cacheControl string
}

type staticHandler struct {
	assets map[string]*staticAsset
	dirs   map[string]bool
}

func newStaticHandler(staticFS fs.FS) http.Handler {
	h := &staticHandler{
		assets: make(map[string]*staticAsset),
		dirs:   make(map[string]bool),
	}
	if staticFS == nil {
		return h
	}

	_ = fs.WalkDir(staticFS, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || p == "." {
			return nil
		}
		if hasDotSegment(p) {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			h.dirs[p] = true
			return nil
		}
		data, rErr := fs.ReadFile(staticFS, p)
		if rErr != nil {
			return nil
		}
		sum := sha256.Sum256(data)
		etag := `"` + hex.EncodeToString(sum[:8]) + `"`
		asset := &staticAsset{
			raw:          data,
			etag:         etag,
			contentType:  detectStaticContentType(p, data),
			cacheControl: staticCacheControl(p),
		}
		if isCompressibleExt(path.Ext(p)) && len(data) >= minPrecompressBytes {
			if gz := precompressGzip(data); len(gz) > 0 && len(gz) < len(data) {
				asset.gz = gz
			}
		}
		h.assets[p] = asset
		return nil
	})
	return h
}

func (h *staticHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
		return
	}

	reqPath := r.URL.Path
	if isReservedNonStaticPath(reqPath) || hasDotSegment(reqPath) {
		http.NotFound(w, r)
		return
	}

	clean := strings.TrimPrefix(path.Clean(reqPath), "/")
	if hasDotSegment(clean) {
		http.NotFound(w, r)
		return
	}

	// Reject explicit directory paths (e.g. /assets/ or /assets) rather than listing or SPA fallback.
	if reqPath != "/" && strings.HasSuffix(reqPath, "/") {
		http.NotFound(w, r)
		return
	}
	if h.dirs[clean] {
		http.NotFound(w, r)
		return
	}

	if clean == "" || clean == "." || clean == "index.html" {
		if idx := h.assets["index.html"]; idx != nil {
			serveStaticAsset(w, r, idx)
			return
		}
		http.NotFound(w, r)
		return
	}

	if asset, ok := h.assets[clean]; ok {
		serveStaticAsset(w, r, asset)
		return
	}

	// Missing hashed assets or any missing path with a file extension must return 404, never index.html.
	if strings.HasPrefix(clean, "assets/") || path.Ext(clean) != "" {
		http.NotFound(w, r)
		return
	}

	// Clean extensionless SPA routes fall back to index.html.
	if idx := h.assets["index.html"]; idx != nil {
		serveStaticAsset(w, r, idx)
		return
	}
	http.NotFound(w, r)
}

func serveStaticAsset(w http.ResponseWriter, r *http.Request, asset *staticAsset) {
	w.Header().Set("Content-Type", asset.contentType)
	w.Header().Set("Cache-Control", asset.cacheControl)
	w.Header().Set("ETag", asset.etag)
	if len(asset.gz) > 0 {
		appendVary(w.Header(), "Accept-Encoding")
	}

	if etagMatches(r.Header.Get("If-None-Match"), asset.etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	body := asset.raw
	if len(asset.gz) > 0 && acceptsGzip(r) {
		w.Header().Set("Content-Encoding", "gzip")
		body = asset.gz
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodHead {
		return
	}
	_, _ = w.Write(body)
}

func isReservedNonStaticPath(p string) bool {
	if p == "/api" || strings.HasPrefix(p, "/api/") {
		return true
	}
	if p == "/openapi" || strings.HasPrefix(p, "/openapi.") || strings.HasPrefix(p, "/openapi/") {
		return true
	}
	if p == "/schemas" || strings.HasPrefix(p, "/schemas/") {
		return true
	}
	return false
}

func hasDotSegment(p string) bool {
	for _, seg := range strings.Split(p, "/") {
		if strings.HasPrefix(seg, ".") && seg != "." && seg != "" {
			return true
		}
	}
	return false
}

func staticCacheControl(rel string) string {
	switch {
	case strings.HasPrefix(rel, "assets/"):
		return "public, max-age=31536000, immutable"
	case rel == "index.html" || rel == "theme-init.js":
		return "no-cache"
	default:
		return "public, max-age=3600"
	}
}

func isCompressibleExt(ext string) bool {
	switch strings.ToLower(ext) {
	case ".js", ".mjs", ".css", ".html", ".htm", ".svg", ".txt", ".json", ".xml", ".webmanifest":
		return true
	default:
		return false
	}
}

func detectStaticContentType(rel string, data []byte) string {
	ext := strings.ToLower(path.Ext(rel))
	switch ext {
	case ".html", ".htm":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json", ".webmanifest":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".txt":
		return "text/plain; charset=utf-8"
	case ".webp":
		return "image/webp"
	case ".png":
		return "image/png"
	case ".ico":
		return "image/x-icon"
	}
	if mt := mime.TypeByExtension(ext); mt != "" {
		return mt
	}
	return http.DetectContentType(data)
}

func precompressGzip(raw []byte) []byte {
	var buf bytes.Buffer
	gz, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return nil
	}
	if _, err := gz.Write(raw); err != nil {
		_ = gz.Close()
		return nil
	}
	if err := gz.Close(); err != nil {
		return nil
	}
	return buf.Bytes()
}

func acceptsGzip(r *http.Request) bool {
	ae := strings.ToLower(r.Header.Get("Accept-Encoding"))
	for _, part := range strings.Split(ae, ",") {
		part = strings.TrimSpace(part)
		enc, params, _ := strings.Cut(part, ";")
		if strings.TrimSpace(enc) != "gzip" {
			continue
		}
		if strings.Contains(strings.ReplaceAll(params, " ", ""), "q=0") &&
			!strings.Contains(strings.ReplaceAll(params, " ", ""), "q=0.") {
			return false
		}
		return true
	}
	return false
}

func etagMatches(headerVal, targetETag string) bool {
	if strings.TrimSpace(headerVal) == "" {
		return false
	}
	target := strings.TrimPrefix(strings.TrimSpace(targetETag), "W/")
	for _, item := range strings.Split(headerVal, ",") {
		cand := strings.TrimSpace(item)
		if cand == "*" {
			return true
		}
		cand = strings.TrimPrefix(cand, "W/")
		if cand == target {
			return true
		}
	}
	return false
}
