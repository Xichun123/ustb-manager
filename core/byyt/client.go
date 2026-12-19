package byyt

import (
	"bytes"
	"container/list"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/net/html"

	"ustb-manager/core/domain"
)

const (
	DefaultBaseURL     = "https://byyt.ustb.edu.cn"
	DefaultRoleCode    = "01"
	maxShortCacheSize  = 16
	maxNoticePlainRune = 4000
)

// CookieProvider supplies and updates upstream BYYT cookies without tying core/byyt to a specific storage engine.
type CookieProvider interface {
	ByytCookies() map[string]string
	UpdateByytCookies(updates map[string]string)
}

// MemoryCookieProvider is a simple thread-safe CookieProvider for tests and ephemeral sessions.
type MemoryCookieProvider struct {
	mu      sync.RWMutex
	cookies map[string]string
}

func NewMemoryCookieProvider(initial map[string]string) *MemoryCookieProvider {
	cp := make(map[string]string, len(initial))
	for k, v := range initial {
		cp[k] = v
	}
	return &MemoryCookieProvider{cookies: cp}
}

func (m *MemoryCookieProvider) ByytCookies() map[string]string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	cp := make(map[string]string, len(m.cookies))
	for k, v := range m.cookies {
		cp[k] = v
	}
	return cp
}

func (m *MemoryCookieProvider) UpdateByytCookies(updates map[string]string) {
	if len(updates) == 0 {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for k, v := range updates {
		if k != "" && v != "" {
			m.cookies[k] = v
		}
	}
}

type cacheEntry struct {
	key       string
	value     any
	expiresAt time.Time
}

type flightCall struct {
	done chan struct{}
	val  any
	err  error
}

// Client is the single HTTP boundary for USTB BYYT endpoints.
type Client struct {
	baseURL    string
	httpClient *http.Client
	cookies    CookieProvider
	now        func() time.Time

	// Preserve session ordering while allowing a queued read to time out.
	requestSlot chan struct{}

	// Keep pre-write list results (including in-flight reads) out of subsequent selections.
	selectionRevision atomic.Uint64

	sfMu       sync.Mutex
	inflight   map[string]*flightCall
	cacheOrder *list.List
	cacheMap   map[string]*list.Element
}

// NewClient creates a BYYT client with redirect blocking, single-flight coalescing, and bounded LRU short cache.
func NewClient(baseURL string, cookies CookieProvider, httpClient *http.Client) *Client {
	if strings.TrimSpace(baseURL) == "" {
		baseURL = DefaultBaseURL
	}
	if httpClient == nil {
		httpClient = &http.Client{
			Timeout: 20 * time.Second,
		}
	}
	cloned := *httpClient
	cloned.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &Client{
		baseURL:     strings.TrimRight(baseURL, "/"),
		requestSlot: make(chan struct{}, 1),
		httpClient:  &cloned,
		cookies:     cookies,
		now:         time.Now,
		inflight:    make(map[string]*flightCall),
		cacheOrder:  list.New(),
		cacheMap:    make(map[string]*list.Element),
	}
}

// ClearShortCache drops all short-lived query cache entries (e.g. on memory pressure or logout).
func (c *Client) ClearShortCache() {
	c.sfMu.Lock()
	defer c.sfMu.Unlock()
	c.cacheOrder.Init()
	c.cacheMap = make(map[string]*list.Element)
}

type requestOptions struct {
	method          string
	path            string
	query           url.Values
	form            url.Values
	jsonBody        any
	extraHeaders    map[string]string
	allowEmpty      bool
	unwrapContent   bool
	singleFlightKey string
	cacheTTL        time.Duration
	retryAttempts   int // strictly 1 for all write operations
}

func (c *Client) doJSON(ctx context.Context, opt requestOptions) (any, error) {
	attempts := opt.retryAttempts
	if attempts < 1 {
		attempts = 1
	}
	if attempts > 3 {
		attempts = 3
	}

	exec := func() (any, error) {
		var lastErr error
		for i := 0; i < attempts; i++ {
			val, err := c.doOnce(ctx, opt)
			if err == nil {
				return val, nil
			}
			lastErr = err
			if !domain.IsUnavailable(err) || i+1 >= attempts {
				return nil, err
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Duration(i+1) * 200 * time.Millisecond):
			}
		}
		return nil, lastErr
	}

	if opt.singleFlightKey == "" {
		return exec()
	}

	c.sfMu.Lock()
	if val, ok := c.getCachedLocked(opt.singleFlightKey); ok {
		c.sfMu.Unlock()
		return val, nil
	}
	if call, ok := c.inflight[opt.singleFlightKey]; ok {
		c.sfMu.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-call.done:
			return call.val, call.err
		}
	}
	call := &flightCall{done: make(chan struct{})}
	c.inflight[opt.singleFlightKey] = call
	c.sfMu.Unlock()

	val, err := exec()
	call.val = val
	call.err = err
	close(call.done)

	c.sfMu.Lock()
	delete(c.inflight, opt.singleFlightKey)
	if err == nil && opt.cacheTTL > 0 {
		c.setCachedLocked(opt.singleFlightKey, val, opt.cacheTTL)
	}
	c.sfMu.Unlock()

	return val, err
}

func (c *Client) getCachedLocked(key string) (any, bool) {
	el, ok := c.cacheMap[key]
	if !ok {
		return nil, false
	}
	ent := el.Value.(*cacheEntry)
	if c.now().After(ent.expiresAt) {
		c.cacheOrder.Remove(el)
		delete(c.cacheMap, key)
		return nil, false
	}
	c.cacheOrder.MoveToFront(el)
	return ent.value, true
}

func (c *Client) setCachedLocked(key string, val any, ttl time.Duration) {
	if el, ok := c.cacheMap[key]; ok {
		ent := el.Value.(*cacheEntry)
		ent.value = val
		ent.expiresAt = c.now().Add(ttl)
		c.cacheOrder.MoveToFront(el)
		return
	}
	el := c.cacheOrder.PushFront(&cacheEntry{
		key:       key,
		value:     val,
		expiresAt: c.now().Add(ttl),
	})
	c.cacheMap[key] = el
	for c.cacheOrder.Len() > maxShortCacheSize {
		oldest := c.cacheOrder.Back()
		if oldest == nil {
			break
		}
		c.cacheOrder.Remove(oldest)
		delete(c.cacheMap, oldest.Value.(*cacheEntry).key)
	}
}

func (c *Client) doOnce(ctx context.Context, opt requestOptions) (any, error) {
	select {
	case c.requestSlot <- struct{}{}:
		defer func() { <-c.requestSlot }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	target := c.baseURL + "/" + strings.TrimLeft(opt.path, "/")
	u, err := url.Parse(target)
	if err != nil {
		return nil, err
	}
	if len(opt.query) > 0 {
		q := u.Query()
		for k, vals := range opt.query {
			for _, v := range vals {
				q.Add(k, v)
			}
		}
		u.RawQuery = q.Encode()
	}

	var body io.Reader
	contentType := ""
	if opt.jsonBody != nil {
		raw, err := json.Marshal(opt.jsonBody)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(raw)
		contentType = "application/json; charset=UTF-8"
	} else if opt.form != nil {
		body = strings.NewReader(opt.form.Encode())
		contentType = "application/x-www-form-urlencoded; charset=UTF-8"
	}

	req, err := http.NewRequestWithContext(ctx, opt.method, u.String(), body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json, text/plain, */*")
	req.Header.Set("X-Requested-With", "XMLHttpRequest")
	req.Header.Set("RoleCode", DefaultRoleCode)
	req.Header.Set("Referer", c.baseURL+"/")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range opt.extraHeaders {
		req.Header.Set(k, v)
	}

	if c.cookies != nil {
		if header := formatCookieHeader(c.cookies.ByytCookies()); header != "" {
			req.Header.Set("Cookie", header)
		}
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	defer resp.Body.Close()

	// Rotate cookies only on successful 2xx responses; never clear cookies on transient 5xx.
	if resp.StatusCode >= 200 && resp.StatusCode < 300 && c.cookies != nil {
		updates := make(map[string]string)
		for _, ck := range resp.Cookies() {
			if ck.Name != "" && ck.Value != "" {
				updates[ck.Name] = ck.Value
			}
		}
		if len(updates) > 0 {
			c.cookies.UpdateByytCookies(updates)
		}
	}

	loc := strings.ToLower(resp.Header.Get("Location"))
	if resp.StatusCode == http.StatusUnauthorized ||
		(resp.StatusCode >= 300 && resp.StatusCode < 400 && (strings.Contains(loc, "authentication") || strings.Contains(loc, "sso.ustb") || strings.Contains(loc, "login"))) {
		return nil, domain.ErrSessionExpired
	}
	if resp.StatusCode >= 500 {
		return nil, fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return nil, &domain.UpstreamError{
			StatusCode: resp.StatusCode,
			Message:    fmt.Sprintf("教务系统返回错误 (%d)", resp.StatusCode),
		}
	}

	rawBody, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/html") {
		lower := strings.ToLower(string(rawBody))
		if strings.Contains(lower, "authentication") || strings.Contains(lower, "统一身份认证") || strings.Contains(lower, "login") {
			return nil, domain.ErrSessionExpired
		}
		return nil, &domain.UpstreamError{StatusCode: resp.StatusCode, Message: "教务系统返回了意外的网页内容"}
	}

	if len(bytes.TrimSpace(rawBody)) == 0 {
		if opt.allowEmpty {
			return nil, nil
		}
		return nil, &domain.UpstreamError{StatusCode: resp.StatusCode, Message: "教务系统返回了空响应"}
	}

	var decoded any
	if err := json.Unmarshal(rawBody, &decoded); err != nil {
		return nil, &domain.UpstreamError{StatusCode: resp.StatusCode, Message: "教务系统返回了无法解析的 JSON", Err: err}
	}

	if m, ok := decoded.(map[string]any); ok {
		msg := strings.TrimSpace(strings.Join([]string{
			asString(m["msg"]),
			asString(m["msg_en"]),
			asString(m["message"]),
		}, " "))
		if strings.Contains(msg, "请求频率过高") || strings.Contains(strings.ToLower(msg), "rate limit") || strings.Contains(msg, "操作过于频繁") {
			return nil, domain.ErrRateLimited
		}
		if strings.Contains(msg, "未登录") || strings.Contains(msg, "登录超时") || strings.Contains(msg, "会话失效") {
			return nil, domain.ErrSessionExpired
		}
		if codeStr := asString(m["code"]); codeStr != "" && codeStr != "200" && codeStr != "0" && codeStr != "1" {
			if codeStr == "401" {
				return nil, domain.ErrSessionExpired
			}
			if codeStr == "429" {
				return nil, domain.ErrRateLimited
			}
			if codeStr == "500" && msg != "" {
				return nil, &domain.UpstreamError{StatusCode: 500, Code: codeStr, Message: msg}
			}
		}
		if opt.unwrapContent {
			if content, exists := m["content"]; exists {
				return content, nil
			}
		}
	}

	return decoded, nil
}

func formatCookieHeader(cookies map[string]string) string {
	if len(cookies) == 0 {
		return ""
	}
	parts := make([]string, 0, len(cookies))
	for k, v := range cookies {
		if k != "" && v != "" {
			parts = append(parts, k+"="+v)
		}
	}
	return strings.Join(parts, "; ")
}

func asMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return nil
}

func asSlice(v any) []any {
	if s, ok := v.([]any); ok {
		return s
	}
	return nil
}

func asString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return strings.TrimSpace(x)
	case float64:
		if x == float64(int64(x)) {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	case bool:
		if x {
			return "true"
		}
		return "false"
	default:
		return strings.TrimSpace(fmt.Sprint(x))
	}
}

func asFloatPtr(v any) *float64 {
	s := asString(v)
	if s == "" {
		return nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return nil
	}
	return &f
}

func asIntPtr(v any) *int {
	f := asFloatPtr(v)
	if f == nil {
		return nil
	}
	n := int(*f)
	return &n
}

func asBoolFlagPtr(v any) *bool {
	s := asString(v)
	if s == "1" || strings.EqualFold(s, "true") {
		t := true
		return &t
	}
	if s == "0" || strings.EqualFold(s, "false") {
		f := false
		return &f
	}
	return nil
}

var multiSpaceRe = regexp.MustCompile(`[ \t\r]+`)
var multiNewlineRe = regexp.MustCompile(`\n{3,}`)

// stripHTMLToPlainText converts notice HTML to compact plain text with a rune cap so we never retain duplicate HTML.
func stripHTMLToPlainText(raw string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	doc, err := html.Parse(strings.NewReader(raw))
	if err != nil {
		return truncateRunes(strings.TrimSpace(raw), maxNoticePlainRune)
	}
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			switch n.Data {
			case "script", "style":
				return
			case "br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4":
				if b.Len() > 0 {
					b.WriteByte('\n')
				}
			}
		}
		if n.Type == html.TextNode {
			text := multiSpaceRe.ReplaceAllString(n.Data, " ")
			b.WriteString(text)
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
	}
	walk(doc)
	cleaned := strings.TrimSpace(multiNewlineRe.ReplaceAllString(b.String(), "\n\n"))
	return truncateRunes(cleaned, maxNoticePlainRune)
}

func truncateRunes(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max]) + "…"
}
