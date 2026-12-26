package sso

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

const (
	DefaultSSOBase  = "https://sso.ustb.edu.cn"
	DefaultSISBase  = "https://sis.ustb.edu.cn"
	DefaultBYYTBase = "https://byyt.ustb.edu.cn"
	BYYTClientID    = "YW2025006"
	BYYTRedirectURI = "https://byyt.ustb.edu.cn/oauth/login/code"
	BYYTOAuthState  = "null"

	maxSSOJSONBytes  = 512 << 10 // 512 KiB
	maxSSOHTMLBytes  = 256 << 10 // 256 KiB
	maxSSOImageBytes = 512 << 10 // 512 KiB
	maxDrainBytes    = 64 << 10
	maxRedirects     = 10
)

var (
	sidRegex           = regexp.MustCompile(`sid\s*=\s*["']?([A-Za-z0-9_-]{16,64})["']?`)
	actionTypeRegex    = regexp.MustCompile(`var\s+actionType\s*=\s*["']([^"']+)["']`)
	locationValueRegex = regexp.MustCompile(`var\s+locationValue\s*=\s*["']([^"']+)["']`)
	redirectURLRegex   = regexp.MustCompile(`(?i)(?:location(?:\.href)?\s*=\s*["']([^"']+)["']|action\s*=\s*["']([^"']+)["'])`)

	errDisallowedTarget = errors.New("认证跳转目标地址不在允许的校内域名范围内")
	errResponseTooLarge = errors.New("统一身份认证响应体超出安全大小上限")
)

// Client performs pure-HTTP USTB SSO authentication (WeChat QR and SMS + block puzzle captcha)
// without requiring a browser or WebView.
type Client struct {
	SSOBase    string
	SISBase    string
	HTTPClient *http.Client

	allowedMu         sync.RWMutex
	allowedExactHosts map[string]struct{}
}

// NewClient creates a new SSO client with an isolated in-memory cookie jar while reusing
// the caller's HTTP Transport (connection pool) when httpClient is provided.
func NewClient(ssoBase, sisBase string, httpClient *http.Client) (*Client, error) {
	if strings.TrimSpace(ssoBase) == "" {
		ssoBase = DefaultSSOBase
	}
	if strings.TrimSpace(sisBase) == "" {
		sisBase = DefaultSISBase
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, err
	}

	var cloned http.Client
	if httpClient != nil {
		cloned = *httpClient
	}
	if cloned.Timeout == 0 {
		cloned.Timeout = 25 * time.Second
	}
	cloned.Jar = jar

	c := &Client{
		SSOBase:           strings.TrimRight(ssoBase, "/"),
		SISBase:           strings.TrimRight(sisBase, "/"),
		HTTPClient:        &cloned,
		allowedExactHosts: make(map[string]struct{}),
	}
	c.registerAllowedBase(c.SSOBase)
	c.registerAllowedBase(c.SISBase)
	c.registerAllowedBase(DefaultBYYTBase)

	prevCheckRedirect := c.HTTPClient.CheckRedirect
	c.HTTPClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= maxRedirects {
			return fmt.Errorf("%w: 认证跳转次数过多", errDisallowedTarget)
		}
		if err := c.validateURL(req.URL); err != nil {
			return err
		}
		if prevCheckRedirect != nil {
			return prevCheckRedirect(req, via)
		}
		return nil
	}
	return c, nil
}

func (c *Client) registerAllowedBase(rawURL string) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || u.Host == "" {
		return
	}
	c.allowedMu.Lock()
	c.allowedExactHosts[strings.ToLower(u.Host)] = struct{}{}
	c.allowedMu.Unlock()
}

func (c *Client) isAllowedExactHost(host string) bool {
	c.allowedMu.RLock()
	_, ok := c.allowedExactHosts[strings.ToLower(host)]
	c.allowedMu.RUnlock()
	return ok
}

func (c *Client) resolveAndValidateURL(rawTarget, base string) (*url.URL, error) {
	target := strings.TrimSpace(rawTarget)
	if target == "" {
		return nil, fmt.Errorf("%w: 目标地址为空", errDisallowedTarget)
	}
	if strings.HasPrefix(target, "/") {
		if strings.HasPrefix(target, "//") {
			return nil, fmt.Errorf("%w: 禁止协议相对跳转", errDisallowedTarget)
		}
		target = strings.TrimRight(base, "/") + target
	}
	u, err := url.Parse(target)
	if err != nil {
		return nil, fmt.Errorf("%w: 无效地址", errDisallowedTarget)
	}
	if err := c.validateURL(u); err != nil {
		return nil, err
	}
	return u, nil
}

func (c *Client) validateURL(u *url.URL) error {
	if u == nil {
		return fmt.Errorf("%w: 地址为空", errDisallowedTarget)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return fmt.Errorf("%w: 不支持的协议 %q", errDisallowedTarget, u.Scheme)
	}
	if u.User != nil {
		return fmt.Errorf("%w: 禁止携带用户信息", errDisallowedTarget)
	}
	hostname := strings.ToLower(u.Hostname())
	if u.Host == "" || hostname == "" {
		return fmt.Errorf("%w: 缺少主机名", errDisallowedTarget)
	}
	if c.isAllowedExactHost(u.Host) {
		return nil
	}
	// Disallow raw IP literals (loopback, RFC1918, metadata, etc.) and localhost unless explicitly configured as base host.
	if net.ParseIP(hostname) != nil || hostname == "localhost" || strings.HasSuffix(hostname, ".localhost") {
		return fmt.Errorf("%w: 禁止跳转到 IP 或本地地址", errDisallowedTarget)
	}
	if hostname != "ustb.edu.cn" && !strings.HasSuffix(hostname, ".ustb.edu.cn") {
		return fmt.Errorf("%w: %s", errDisallowedTarget, hostname)
	}
	if port := u.Port(); port != "" && port != "80" && port != "443" {
		return fmt.Errorf("%w: 禁止非标准端口 %s", errDisallowedTarget, port)
	}
	return nil
}

// CookiesFor extracts all cookies stored for the given target URL.
func (c *Client) CookiesFor(rawURL string) map[string]string {
	u, err := url.Parse(rawURL)
	if err != nil || c.HTTPClient == nil || c.HTTPClient.Jar == nil {
		return nil
	}
	out := make(map[string]string)
	for _, ck := range c.HTTPClient.Jar.Cookies(u) {
		if ck.Name != "" && ck.Value != "" {
			out[ck.Name] = ck.Value
		}
	}
	return out
}

func drainAndClose(rc io.ReadCloser) {
	if rc == nil {
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(rc, maxDrainBytes))
	_ = rc.Close()
}

func wrapTransportError(ctx context.Context, err error) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Err != nil {
		if errors.Is(urlErr.Err, errDisallowedTarget) || errors.Is(urlErr.Err, domain.ErrInvalidInput) {
			return urlErr.Err
		}
	}
	if errors.Is(err, errDisallowedTarget) {
		return err
	}
	return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
}

func checkHTTPStatus(resp *http.Response, errPrefix string) error {
	switch {
	case resp.StatusCode == http.StatusTooManyRequests:
		return domain.ErrRateLimited
	case resp.StatusCode == http.StatusUnauthorized:
		return domain.ErrSessionExpired
	case resp.StatusCode >= 500:
		return fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	case resp.StatusCode >= 400:
		return &domain.UpstreamError{
			StatusCode: resp.StatusCode,
			Message:    fmt.Sprintf("%s (%d)", errPrefix, resp.StatusCode),
		}
	default:
		return nil
	}
}

func readLimitedBody(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("%w (%d bytes)", errResponseTooLarge, limit)
	}
	return data, nil
}

func readLimitedJSON(resp *http.Response, limit int64, dst any, errPrefix string) error {
	if err := checkHTTPStatus(resp, errPrefix); err != nil {
		return err
	}
	raw, err := readLimitedBody(resp.Body, limit)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return fmt.Errorf("%s: %w", errPrefix, err)
	}
	return nil
}

func (c *Client) bootstrapLCK(ctx context.Context, clientID, redirectURI string) (string, error) {
	if clientID == "" {
		clientID = BYYTClientID
	}
	if redirectURI == "" {
		redirectURI = BYYTRedirectURI
	}
	c.registerAllowedBase(redirectURI)

	authURL, err := url.Parse(c.SSOBase + "/idp/authCenter/authenticate")
	if err != nil {
		return "", err
	}
	q := authURL.Query()
	q.Set("client_id", clientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("login_return", "true")
	q.Set("state", BYYTOAuthState)
	q.Set("response_type", "code")
	authURL.RawQuery = q.Encode()

	noRedirect := *c.HTTPClient
	noRedirect.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, authURL.String(), nil)
	if err != nil {
		return "", err
	}
	resp, err := noRedirect.Do(req)
	if err != nil {
		return "", wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

	if err := checkHTTPStatus(resp, "统一身份认证入口异常"); err != nil {
		return "", err
	}

	loc := resp.Header.Get("Location")
	if loc == "" {
		return "", fmt.Errorf("统一身份认证入口未返回跳转地址 (%d)", resp.StatusCode)
	}
	lck := extractParamFromLocation(loc, "lck")
	if lck == "" {
		return "", errors.New("未能从统一身份认证跳转地址中提取会话标识")
	}
	return lck, nil
}

// queryAuthMethods initializes SSO auth method metadata and returns a map of moduleCode -> authChainCode.
func (c *Client) queryAuthMethods(ctx context.Context, lck, clientID string) map[string]string {
	chains := make(map[string]string)
	body, _ := json.Marshal(map[string]string{
		"lck":      lck,
		"entityId": clientID,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.SSOBase+"/idp/authn/queryAuthMethods", bytes.NewReader(body))
	if err != nil {
		return chains
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return chains
	}
	defer drainAndClose(resp.Body)

	var payload any
	if err := readLimitedJSON(resp, maxSSOJSONBytes, &payload, "查询认证方式失败"); err != nil {
		return chains
	}
	collectAuthChains(payload, chains)
	return chains
}

func collectAuthChains(node any, out map[string]string) {
	switch v := node.(type) {
	case map[string]any:
		mod, _ := v["moduleCode"].(string)
		if mod == "" {
			mod, _ = v["authModuleCode"].(string)
		}
		chain, _ := v["authChainCode"].(string)
		if mod != "" && chain != "" {
			out[mod] = chain
		}
		for _, child := range v {
			collectAuthChains(child, out)
		}
	case []any:
		for _, item := range v {
			collectAuthChains(item, out)
		}
	}
}

// finishAuthDestination mirrors USTB-SSO's AuthProcedureBase._complete_auth:
// SSO auth endpoints return an HTML handoff page containing JS variables
// `var actionType = "GET"; var locationValue = "<url-encoded-target>";`.
// Decoding and requesting that destination lands on byyt.ustb.edu.cn/oauth/login/code
// and plants the BYYT session cookies into the jar.
func (c *Client) finishAuthDestination(ctx context.Context, body []byte) error {
	text := string(body)

	// 1. Primary USTB-SSO JS handoff format: var actionType / var locationValue
	if locMatch := locationValueRegex.FindStringSubmatch(text); len(locMatch) >= 2 {
		actionType := "GET"
		if actMatch := actionTypeRegex.FindStringSubmatch(text); len(actMatch) >= 2 {
			actionType = strings.ToUpper(strings.TrimSpace(decodeSSOHandoffValue(actMatch[1])))
		}
		target := strings.TrimSpace(decodeSSOHandoffValue(locMatch[1]))
		if target == "" {
			return errors.New("认证跳转目标地址为空")
		}
		if actionType != "" && actionType != http.MethodGet {
			return fmt.Errorf("不支持的认证跳转方式: %s", actionType)
		}
		return c.followURL(ctx, target)
	}

	// 2. Fallback: generic location.href or form action handoff
	if m := redirectURLRegex.FindSubmatch(body); len(m) >= 2 {
		target := string(m[1])
		if target == "" && len(m) >= 3 {
			target = string(m[2])
		}
		target = strings.TrimSpace(decodeSSOHandoffValue(target))
		if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") || strings.HasPrefix(target, "/") {
			return c.followURL(ctx, target)
		}
	}
	return nil
}

func (c *Client) followURL(ctx context.Context, target string) error {
	u, err := c.resolveAndValidateURL(target, c.SSOBase)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return err
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return wrapTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)
	return checkHTTPStatus(resp, "教务系统认证落地失败")
}

func decodeSSOHandoffValue(raw string) string {
	decoded := raw
	if unq, err := url.QueryUnescape(decoded); err == nil {
		decoded = unq
	}
	return html.UnescapeString(decoded)
}
