package wifi

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

const (
	DefaultDirectBaseURL = "https://zifuwu.ustb.edu.cn"
	webVPNQueryKey       = "vpn-12-o2-zifuwu.ustb.edu.cn"

	directProbeTimeout    = 3500 * time.Millisecond
	maxWifiResponseBytes  = 2 << 20   // 2 MiB
	maxWifiChallengeBytes = 256 << 10 // 256 KiB
	maxWifiDrainBytes     = 64 << 10
)

// ChallengeState holds server-side or client-side ephemeral captcha state before login verification.
type ChallengeState struct {
	Token             string
	Mode              string // direct | webvpn
	BaseURL           string
	Cookie            string
	CookiePath        string
	Checkcode         string
	CaptchaRequired   bool
	VerifyURL         string
	Referer           string
	WebVPNAuthPending bool
	WebVPNOrigin      string
	WebVPNAuthType    string
	WebVPNCaptchaID   string
	CreatedAt         time.Time
}

// Client communicates with USTB Campus WiFi Self-Service (direct on-campus or HTTPS WebVPN off-campus).
type Client struct {
	DirectBaseURL string
	WebVPNBaseURL string
	PortalURL     string
	HTTPClient    *http.Client
}

// NewClient constructs a Campus WiFi client supporting both direct and WebVPN endpoints.
func NewClient(directBaseURL, webVPNBaseURL string, httpClient *http.Client) *Client {
	if strings.TrimSpace(directBaseURL) == "" {
		directBaseURL = DefaultDirectBaseURL
	}
	if strings.TrimSpace(webVPNBaseURL) == "" {
		webVPNBaseURL = strings.TrimRight(ConvertToWebVPN(DefaultDirectBaseURL+"/"), "/")
	}
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 20 * time.Second}
	}
	return &Client{
		DirectBaseURL: strings.TrimRight(directBaseURL, "/"),
		WebVPNBaseURL: strings.TrimRight(webVPNBaseURL, "/"),
		PortalURL:     DefaultPortalURL,
		HTTPClient:    httpClient,
	}
}

// HashPassword computes the MD5 hex digest expected by USTB Campus WiFi Self-Service.
func HashPassword(password string) string {
	sum := md5.Sum([]byte(password))
	return hex.EncodeToString(sum[:])
}

func (c *Client) baseURLForMode(mode string) string {
	if mode == "webvpn" {
		return c.WebVPNBaseURL
	}
	return c.DirectBaseURL
}

func (c *Client) fetchText(ctx context.Context, base, cookie, mode, path string, query url.Values, acceptJSON bool) (string, string, error) {
	target := buildWifiURL(base, path, mode == "webvpn", query)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Cookie", buildCookieHeader(cookie, mode))
	req.Header.Set("Referer", base)
	if acceptJSON {
		req.Header.Set("Accept", "application/json, text/javascript, */*; q=0.01")
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
	} else {
		req.Header.Set("Accept", "text/html,application/xhtml+xml,*/*;q=0.8")
	}

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return "", "", wrapWifiTransportError(ctx, err)
	}
	defer drainAndClose(resp.Body)

	finalURL := target
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	if resp.StatusCode == http.StatusUnauthorized || isLoginRedirectURL(finalURL) {
		return "", finalURL, domain.ErrSessionExpired
	}
	if resp.StatusCode == http.StatusTooManyRequests {
		return "", finalURL, domain.ErrRateLimited
	}
	if resp.StatusCode >= 500 {
		return "", finalURL, fmt.Errorf("%w (HTTP %d)", domain.ErrUnavailable, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return "", finalURL, &domain.UpstreamError{
			StatusCode: resp.StatusCode,
			Message:    fmt.Sprintf("校园网自助服务返回错误 (%d)", resp.StatusCode),
		}
	}

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxWifiResponseBytes))
	if err != nil {
		return "", finalURL, wrapWifiTransportError(ctx, err)
	}
	return string(raw), finalURL, nil
}

func isLoginRedirectURL(rawURL string) bool {
	lower := strings.ToLower(rawURL)
	return strings.Contains(lower, "/self/login") ||
		strings.Contains(lower, "elib.ustb.edu.cn/login") ||
		strings.Contains(lower, "/idp/authcenter")
}

func wrapWifiTransportError(ctx context.Context, err error) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return fmt.Errorf("%w: %v", domain.ErrUnavailable, err)
}

func drainAndClose(rc io.ReadCloser) {
	if rc == nil {
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(rc, maxWifiDrainBytes))
	_ = rc.Close()
}

func buildWifiURL(base, path string, isWebVPN bool, query url.Values) string {
	u, err := url.Parse(strings.TrimRight(base, "/") + "/" + strings.TrimLeft(path, "/"))
	if err != nil {
		return base + path
	}
	q := u.Query()
	if isWebVPN {
		q.Set(webVPNQueryKey, "")
	}
	for k, vals := range query {
		for _, v := range vals {
			q.Add(k, v)
		}
	}
	u.RawQuery = q.Encode()
	return u.String()
}

func buildCookieHeader(cookie, mode string) string {
	if strings.Contains(cookie, "=") {
		return cookie
	}
	if mode == "webvpn" {
		return "show_vpn=0; show_faq=0; " + WebVPNCookieName + "=" + cookie
	}
	return "JSESSIONID=" + cookie
}

func defaultCookiePath(mode string) string {
	if mode == "webvpn" {
		return "/"
	}
	return "/Self"
}

func parseCookiesForJar(cookie, mode string) []*http.Cookie {
	return parseCookiesForJarWithPath(cookie, mode, "")
}

func parseCookiesForJarWithPath(cookie, mode, cookiePath string) []*http.Cookie {
	trimmed := strings.TrimSpace(cookie)
	if trimmed == "" {
		return nil
	}
	resolvedPath := strings.TrimSpace(cookiePath)
	if resolvedPath == "" {
		resolvedPath = defaultCookiePath(mode)
	}
	if strings.Contains(trimmed, "=") {
		parts := strings.Split(trimmed, ";")
		out := make([]*http.Cookie, 0, len(parts))
		for _, part := range parts {
			k, v, ok := strings.Cut(strings.TrimSpace(part), "=")
			if !ok {
				continue
			}
			k = strings.TrimSpace(k)
			v = strings.TrimSpace(v)
			if k != "" {
				out = append(out, &http.Cookie{Name: k, Value: v, Path: resolvedPath})
			}
		}
		return out
	}
	if mode == "webvpn" {
		return []*http.Cookie{
			{Name: "show_vpn", Value: "0", Path: "/"},
			{Name: "show_faq", Value: "0", Path: "/"},
			{Name: WebVPNCookieName, Value: trimmed, Path: resolvedPath},
		}
	}
	return []*http.Cookie{
		{Name: "JSESSIONID", Value: trimmed, Path: resolvedPath},
	}
}

func extractSessionCookie(cookies []*http.Cookie, mode string) string {
	val, _ := extractSessionCookieAndPath(cookies, mode)
	return val
}

func extractSessionCookieAndPath(cookies []*http.Cookie, mode string) (string, string) {
	target := "JSESSIONID"
	if mode == "webvpn" {
		target = WebVPNCookieName
	}
	for i := len(cookies) - 1; i >= 0; i-- {
		ck := cookies[i]
		if ck.Name == target && ck.Value != "" {
			return ck.Value, strings.TrimSpace(ck.Path)
		}
	}
	return "", ""
}

// latestSessionCookieFromResponse walks the HTTP redirect chain from newest to oldest
// so rotated session cookies (e.g. Set-Cookie on a 302 login redirect) and their exact Path
// are captured even when the final 200 response emits no Set-Cookie header.
func latestSessionCookieFromResponse(resp *http.Response, mode string) (string, string) {
	for cur := resp; cur != nil; {
		if val, path := extractSessionCookieAndPath(cur.Cookies(), mode); val != "" {
			return val, path
		}
		if cur.Request == nil {
			break
		}
		cur = cur.Request.Response
	}
	return "", ""
}
