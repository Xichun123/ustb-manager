package byyt

import (
	"bytes"
	"container/list"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"ustb-manager/core/domain"
)

const (
	DefaultBaseURL     = "https://byyt.ustb.edu.cn"
	DefaultRoleCode    = "01"
	maxShortCacheSize  = 64
	maxReadConcurrency = 3
	maxNoticePlainRune = 4000
	maxJSONBodyBytes   = 4 * 1024 * 1024
	defaultPageSizeCap = 200
	maxNoticePageSize  = 100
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
	done        chan struct{}
	val         any
	err         error
	waiters     int
	completed   bool
	invalidated bool
	cancel      context.CancelFunc
}

// Client is the single HTTP boundary for USTB BYYT endpoints.
type Client struct {
	baseURL    string
	httpClient *http.Client
	cookies    CookieProvider
	now        func() time.Time

	// Optional DNS lookup hook used by unit tests to verify private-IP SSRF blocking without real network calls.
	noticeLookupIP func(ctx context.Context, host string) ([]net.IPAddr, error)

	// Bounded read concurrency with exclusive write scheduling.
	limiter *sessionLimiter
	// Serializes multi-step course selection write flows (preflight -> write).
	selectionWriteSlot chan struct{}

	// Keep pre-write list/schedule results out of subsequent selections.
	selectionRevision atomic.Uint64

	sfMu             sync.Mutex
	inflight         map[string]*flightCall
	cacheOrder       *list.List
	cacheMap         map[string]*list.Element
	lastScheduleWeek map[string]string
}

// NewClient creates a BYYT client with redirect blocking, ref-counted single-flight coalescing, and bounded LRU short cache.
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
		baseURL:            strings.TrimRight(baseURL, "/"),
		limiter:            newSessionLimiter(maxReadConcurrency),
		selectionWriteSlot: make(chan struct{}, 1),
		httpClient:         &cloned,
		cookies:            cookies,
		now:                time.Now,
		inflight:           make(map[string]*flightCall),
		cacheOrder:         list.New(),
		cacheMap:           make(map[string]*list.Element),
		lastScheduleWeek:   make(map[string]string),
	}
}

// ClearShortCache drops all short-lived query cache entries (e.g. on memory pressure or logout).
func (c *Client) ClearShortCache() {
	c.selectionRevision.Add(1)
	c.sfMu.Lock()
	defer c.sfMu.Unlock()
	for _, call := range c.inflight {
		call.invalidated = true
	}
	c.cacheOrder.Init()
	c.cacheMap = make(map[string]*list.Element)
	c.lastScheduleWeek = make(map[string]string)
}

func (c *Client) bumpSelectionRevision() {
	c.selectionRevision.Add(1)
	c.sfMu.Lock()
	c.lastScheduleWeek = make(map[string]string)
	c.sfMu.Unlock()
}

func (c *Client) acquireSelectionWrite(ctx context.Context) (func(), error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	select {
	case c.selectionWriteSlot <- struct{}{}:
		return func() { <-c.selectionWriteSlot }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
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
	bypassCache     bool
	exclusive       bool // true for write endpoints
	retryAttempts   int  // strictly 1 for all write operations
}

func (c *Client) doJSON(ctx context.Context, opt requestOptions) (any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	attempts := opt.retryAttempts
	if attempts < 1 {
		attempts = 1
	}
	if attempts > 3 {
		attempts = 3
	}
	if opt.exclusive {
		attempts = 1
	}

	exec := func(callCtx context.Context) (any, error) {
		var lastErr error
		for i := 0; i < attempts; i++ {
			val, err := c.doOnce(callCtx, opt)
			if err == nil {
				return val, nil
			}
			lastErr = err
			if !domain.IsUnavailable(err) || i+1 >= attempts {
				return nil, err
			}
			select {
			case <-callCtx.Done():
				return nil, callCtx.Err()
			case <-time.After(time.Duration(i+1) * 200 * time.Millisecond):
			}
		}
		return nil, lastErr
	}

	if opt.singleFlightKey == "" {
		return exec(ctx)
	}

	c.sfMu.Lock()
	if !opt.bypassCache {
		if val, ok := c.getCachedLocked(opt.singleFlightKey); ok {
			c.sfMu.Unlock()
			return val, nil
		}
	}
	call, exists := c.inflight[opt.singleFlightKey]
	if !exists {
		flightCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
		call = &flightCall{
			done:    make(chan struct{}),
			waiters: 1,
			cancel:  cancel,
		}
		c.inflight[opt.singleFlightKey] = call
		c.sfMu.Unlock()

		go func() {
			defer cancel()
			val, err := exec(flightCtx)
			c.sfMu.Lock()
			call.val = val
			call.err = err
			call.completed = true
			if c.inflight[opt.singleFlightKey] == call {
				delete(c.inflight, opt.singleFlightKey)
			}
			if err == nil && opt.cacheTTL > 0 && !call.invalidated {
				c.setCachedLocked(opt.singleFlightKey, val, opt.cacheTTL)
			}
			close(call.done)
			c.sfMu.Unlock()
		}()
	} else {
		call.waiters++
		c.sfMu.Unlock()
	}

	select {
	case <-call.done:
		return call.val, call.err
	case <-ctx.Done():
		c.sfMu.Lock()
		call.waiters--
		var cancelFn context.CancelFunc
		if call.waiters == 0 && !call.completed {
			cancelFn = call.cancel
			if c.inflight[opt.singleFlightKey] == call {
				delete(c.inflight, opt.singleFlightKey)
			}
		}
		c.sfMu.Unlock()
		if cancelFn != nil {
			cancelFn()
		}
		return nil, ctx.Err()
	}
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
	if err := c.limiter.acquire(ctx, opt.exclusive); err != nil {
		return nil, err
	}
	defer c.limiter.release(opt.exclusive)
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
	defer drainAndClose(resp.Body)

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
	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, domain.ErrRateLimited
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

	rawBody, err := io.ReadAll(io.LimitReader(resp.Body, maxJSONBodyBytes+1))
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
	}
	if len(rawBody) > maxJSONBodyBytes {
		return nil, &domain.UpstreamError{StatusCode: resp.StatusCode, Message: "教务系统响应体积超出限制"}
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/html") || looksLikeHTML(rawBody) {
		lower := strings.ToLower(string(rawBody))
		if looksLikeLoginHTML(lower) {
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
		if looksLikeLoginHTML(strings.ToLower(string(rawBody))) {
			return nil, domain.ErrSessionExpired
		}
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
			switch codeStr {
			case "401":
				return nil, domain.ErrSessionExpired
			case "429":
				return nil, domain.ErrRateLimited
			case "403":
				if msg == "" {
					msg = "教务系统拒绝访问该资源"
				}
				return nil, &domain.UpstreamError{StatusCode: http.StatusForbidden, Code: codeStr, Message: msg}
			case "500":
				if msg == "" {
					msg = "教务系统内部错误 (500)"
				}
				return nil, &domain.UpstreamError{StatusCode: http.StatusInternalServerError, Code: codeStr, Message: msg}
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
