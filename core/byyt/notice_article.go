package byyt

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"path"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"

	"ustb-manager/core/domain"
)

const maxArticleBodyBytes = 1024 * 1024 // 1 MiB

var (
	cgnatPrefix   = netip.MustParsePrefix("100.64.0.0/10")
	metaCharsetRe = regexp.MustCompile(`(?i)charset\s*=\s*["']?([a-z0-9_-]+)`)
)

// noticePolicyError marks deterministic URL/SSRF/redirect rejections so they are never
// masked as transient ErrUnavailable errors.
type noticePolicyError struct {
	msg string
}

func (e *noticePolicyError) Error() string {
	return e.msg
}

// FetchNoticeArticle downloads and extracts clean, readable plain-text content and links
// from an official USTB notice URL (restricted to *.ustb.edu.cn unless a custom mock base is configured).
func (c *Client) FetchNoticeArticle(ctx context.Context, rawURL string) (*domain.NoticeArticle, error) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil, domain.ErrInvalidInput
	}
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("通知链接格式无效")
	}
	if err := c.validateNoticeURL(u); err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8")

	// Only attach BYYT cookies on exact origin (scheme + host) match with c.baseURL.
	if baseU, bErr := url.Parse(c.baseURL); bErr == nil &&
		strings.EqualFold(baseU.Scheme, u.Scheme) &&
		strings.EqualFold(baseU.Host, u.Host) &&
		c.cookies != nil {
		if header := formatCookieHeader(c.cookies.ByytCookies()); header != "" {
			req.Header.Set("Cookie", header)
		}
	}

	fetchClient, cleanup := c.noticeHTTPClient()
	if cleanup != nil {
		defer cleanup()
	}

	resp, err := fetchClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, err
		}
		var policyErr *noticePolicyError
		if errors.As(err, &policyErr) {
			return nil, policyErr
		}
		return nil, fmt.Errorf("%w: 无法获取通知原文", domain.ErrUnavailable)
	}
	defer drainAndClose(resp.Body)

	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("通知页面返回异常状态 (%d)", resp.StatusCode)
	}

	finalURL := resp.Request.URL
	if finalURL == nil {
		finalURL = u
	}

	mediaType, ctParams := parseContentType(resp.Header.Get("Content-Type"))
	if isBinaryNoticeMediaType(mediaType) {
		return buildAttachmentNoticeArticle(finalURL, mediaType, resp.Header.Get("Content-Disposition")), nil
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxArticleBodyBytes))
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, err
	}

	// Sniff body when upstream omits Content-Type so binary downloads (e.g. PDF) are never fed to html.Parse.
	if mediaType == "" && len(bodyBytes) > 0 {
		sniffed, _ := parseContentType(http.DetectContentType(bodyBytes))
		if isBinaryNoticeMediaType(sniffed) {
			return buildAttachmentNoticeArticle(finalURL, sniffed, resp.Header.Get("Content-Disposition")), nil
		}
		mediaType = sniffed
	}

	decoded := decodeNoticeText(bodyBytes, ctParams["charset"])
	if mediaType == "text/plain" {
		return &domain.NoticeArticle{
			URL:     finalURL.String(),
			Content: truncateArticleRunes(strings.TrimSpace(decoded)),
			Links:   []domain.NoticeLink{},
		}, nil
	}
	return parseNoticeArticleHTML(finalURL, decoded), nil
}

func (c *Client) noticeHTTPClient() (*http.Client, func()) {
	fetchClient := *c.httpClient

	var baseTransport *http.Transport
	if tr, ok := c.httpClient.Transport.(*http.Transport); ok && tr != nil {
		baseTransport = tr.Clone()
	} else if defTr, ok := http.DefaultTransport.(*http.Transport); ok && defTr != nil {
		baseTransport = defTr.Clone()
	} else {
		baseTransport = &http.Transport{}
	}

	origDial := baseTransport.DialContext
	if origDial == nil {
		d := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
		origDial = d.DialContext
	}
	lookup := c.noticeLookupIP
	if lookup == nil {
		lookup = net.DefaultResolver.LookupIPAddr
	}
	mockHostPort := c.configuredMockHostPort()

	baseTransport.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		if mockHostPort != "" && strings.EqualFold(addr, mockHostPort) {
			return origDial(ctx, network, addr)
		}
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, &noticePolicyError{msg: "通知链接地址格式无效"}
		}
		if port != "80" && port != "443" {
			return nil, &noticePolicyError{msg: "通知链接使用了不允许的端口"}
		}
		if ip := net.ParseIP(host); ip != nil {
			if isDisallowedNoticeIP(ip) {
				return nil, &noticePolicyError{msg: "通知链接解析到受限地址，已拒绝访问"}
			}
			return origDial(ctx, network, net.JoinHostPort(ip.String(), port))
		}
		ips, err := lookup(ctx, host)
		if err != nil {
			return nil, err
		}
		if len(ips) == 0 {
			return nil, &noticePolicyError{msg: "无法解析通知域名地址"}
		}
		for _, ipAddr := range ips {
			if isDisallowedNoticeIP(ipAddr.IP) {
				return nil, &noticePolicyError{msg: "通知链接解析到受限地址，已拒绝访问"}
			}
		}
		var lastErr error
		for _, ipAddr := range ips {
			conn, dErr := origDial(ctx, network, net.JoinHostPort(ipAddr.IP.String(), port))
			if dErr == nil {
				return conn, nil
			}
			lastErr = dErr
		}
		return nil, lastErr
	}

	fetchClient.Jar = nil
	fetchClient.Transport = baseTransport
	fetchClient.CheckRedirect = func(nextReq *http.Request, via []*http.Request) error {
		// Always drop BYYT cookies on redirects to prevent cross-subdomain or downgrade leakage.
		nextReq.Header.Del("Cookie")
		if len(via) >= 5 {
			return &noticePolicyError{msg: "通知跳转次数过多"}
		}
		if err := c.validateNoticeURL(nextReq.URL); err != nil {
			if !c.isAllowedNoticeHost(nextReq.URL) {
				return &noticePolicyError{msg: "通知跳转到非校内域名，请使用浏览器打开"}
			}
			return err
		}
		return nil
	}
	return &fetchClient, baseTransport.CloseIdleConnections
}

func (c *Client) configuredMockHostPort() string {
	baseU, err := url.Parse(c.baseURL)
	if err != nil || baseU.Host == "" {
		return ""
	}
	baseHost := strings.ToLower(baseU.Hostname())
	if baseHost == "ustb.edu.cn" || strings.HasSuffix(baseHost, ".ustb.edu.cn") {
		return ""
	}
	port := baseU.Port()
	if port == "" {
		if strings.EqualFold(baseU.Scheme, "https") {
			port = "443"
		} else {
			port = "80"
		}
	}
	return net.JoinHostPort(baseU.Hostname(), port)
}

func (c *Client) isConfiguredMockTarget(u *url.URL) bool {
	if u == nil {
		return false
	}
	baseU, err := url.Parse(c.baseURL)
	if err != nil || baseU.Host == "" {
		return false
	}
	baseHost := strings.ToLower(baseU.Hostname())
	if baseHost == "ustb.edu.cn" || strings.HasSuffix(baseHost, ".ustb.edu.cn") {
		return false
	}
	return strings.EqualFold(baseU.Host, u.Host)
}

func (c *Client) validateNoticeURL(u *url.URL) error {
	if u == nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return &noticePolicyError{msg: "通知链接格式无效"}
	}
	if u.User != nil {
		return &noticePolicyError{msg: "通知链接不允许包含认证凭据"}
	}
	if c.isConfiguredMockTarget(u) {
		return nil
	}
	if !c.isAllowedNoticeHost(u) {
		return &noticePolicyError{msg: "仅支持在应用内直接打开北科大校内通知链接"}
	}
	if port := u.Port(); port != "" && port != "80" && port != "443" {
		return &noticePolicyError{msg: "通知链接使用了不允许的端口"}
	}
	return nil
}

func (c *Client) isAllowedNoticeHost(u *url.URL) bool {
	if u == nil {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if host == "ustb.edu.cn" || strings.HasSuffix(host, ".ustb.edu.cn") {
		return true
	}
	return c.isConfiguredMockTarget(u)
}

func isDisallowedNoticeIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	addr, ok := netip.AddrFromSlice(ip)
	if !ok {
		return true
	}
	addr = addr.Unmap()
	return addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() ||
		addr.IsMulticast() ||
		addr.IsUnspecified() ||
		cgnatPrefix.Contains(addr)
}

func parseContentType(header string) (string, map[string]string) {
	header = strings.TrimSpace(header)
	if header == "" {
		return "", nil
	}
	mediaType, params, err := mime.ParseMediaType(header)
	if err != nil {
		base, _, _ := strings.Cut(header, ";")
		return strings.ToLower(strings.TrimSpace(base)), nil
	}
	return strings.ToLower(strings.TrimSpace(mediaType)), params
}

func isBinaryNoticeMediaType(mediaType string) bool {
	if mediaType == "" {
		return false
	}
	switch mediaType {
	case "text/html", "application/xhtml+xml", "text/plain", "text/xml", "application/xml":
		return false
	default:
		return true
	}
}

func buildAttachmentNoticeArticle(u *url.URL, mediaType, contentDisp string) *domain.NoticeArticle {
	filename := ""
	if contentDisp != "" {
		if _, params, err := mime.ParseMediaType(contentDisp); err == nil {
			filename = strings.TrimSpace(params["filename"])
		}
	}
	if filename == "" {
		base := path.Base(u.Path)
		if base != "" && base != "/" && base != "." {
			if unesc, err := url.PathUnescape(base); err == nil {
				filename = strings.TrimSpace(unesc)
			} else {
				filename = base
			}
		}
	}
	if filename == "" {
		filename = "查看通知附件"
	}

	kindLabel := "附件"
	switch {
	case mediaType == "application/pdf":
		kindLabel = "PDF"
	case strings.Contains(mediaType, "word") || strings.Contains(mediaType, "document"):
		kindLabel = "Word 文档"
	case strings.Contains(mediaType, "excel") || strings.Contains(mediaType, "spreadsheet"):
		kindLabel = "Excel 表格"
	case strings.Contains(mediaType, "powerpoint") || strings.Contains(mediaType, "presentation"):
		kindLabel = "演示文稿"
	case strings.HasPrefix(mediaType, "image/"):
		kindLabel = "图片"
	case strings.Contains(mediaType, "zip") || strings.Contains(mediaType, "compressed") || strings.Contains(mediaType, "rar"):
		kindLabel = "压缩包"
	}

	return &domain.NoticeArticle{
		URL:     u.String(),
		Title:   filename,
		Content: fmt.Sprintf("该通知为 %s 文件，暂不支持正文内嵌预览，请点击下方链接查看或下载。", kindLabel),
		Links:   []domain.NoticeLink{{Label: filename, URL: u.String()}},
	}
}

func decodeNoticeText(raw []byte, headerCharset string) string {
	charset := strings.ToLower(strings.TrimSpace(headerCharset))
	if charset == "" {
		head := raw
		if len(head) > 4096 {
			head = head[:4096]
		}
		if m := metaCharsetRe.FindSubmatch(head); len(m) == 2 {
			charset = strings.ToLower(strings.TrimSpace(string(m[1])))
		}
	}
	isGB := charset == "gbk" || charset == "gb2312" || charset == "gb18030" || charset == "x-gbk" || charset == "cp936"
	if isGB || (!utf8.Valid(raw) && !bytes.HasPrefix(raw, []byte{0xEF, 0xBB, 0xBF})) {
		if decoded, err := simplifiedchinese.GB18030.NewDecoder().Bytes(raw); err == nil {
			return string(decoded)
		}
	}
	return string(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF}))
}
