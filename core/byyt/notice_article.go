package byyt

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"golang.org/x/net/html"

	"ustb-manager/core/domain"
)

const maxArticleBodyBytes = 1024 * 1024 // 1 MiB

// FetchNoticeArticle downloads and extracts clean, readable plain-text content and links
// from an official USTB notice URL (restricted to *.ustb.edu.cn unless custom base is used in tests).
func (c *Client) FetchNoticeArticle(ctx context.Context, rawURL string) (*domain.NoticeArticle, error) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil, domain.ErrInvalidInput
	}
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("通知链接格式无效")
	}
	if !c.isAllowedNoticeHost(u) {
		return nil, errors.New("仅支持在应用内直接打开北科大校内通知链接")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8")

	// Never send BYYT session cookies to external/public USTB sites; only attach to the BYYT host itself.
	if baseU, bErr := url.Parse(c.baseURL); bErr == nil && strings.EqualFold(baseU.Host, u.Host) && c.cookies != nil {
		if ckMap := c.cookies.ByytCookies(); len(ckMap) > 0 {
			parts := make([]string, 0, len(ckMap))
			for k, v := range ckMap {
				if k != "" && v != "" {
					parts = append(parts, k+"="+v)
				}
			}
			if len(parts) > 0 {
				req.Header.Set("Cookie", strings.Join(parts, "; "))
			}
		}
	}

	// Follow redirects only within allowed USTB hosts.
	fetchClient := *c.httpClient
	fetchClient.CheckRedirect = func(nextReq *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return errors.New("通知跳转次数过多")
		}
		if !c.isAllowedNoticeHost(nextReq.URL) {
			return errors.New("通知跳转到非校内域名，请使用浏览器打开")
		}
		return nil
	}

	resp, err := fetchClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: 无法获取通知原文", domain.ErrUnavailable)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("通知页面返回异常状态 (%d)", resp.StatusCode)
	}
	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxArticleBodyBytes))
	if err != nil {
		return nil, err
	}

	finalURL := resp.Request.URL
	if finalURL == nil {
		finalURL = u
	}
	return parseNoticeArticleHTML(finalURL, string(bodyBytes)), nil
}

func (c *Client) isAllowedNoticeHost(u *url.URL) bool {
	host := strings.ToLower(u.Hostname())
	if host == "ustb.edu.cn" || strings.HasSuffix(host, ".ustb.edu.cn") {
		return true
	}
	// Allow the client's configured mock base host during offline unit tests.
	if baseU, err := url.Parse(c.baseURL); err == nil && strings.EqualFold(baseU.Hostname(), host) {
		return true
	}
	return false
}

func parseNoticeArticleHTML(baseURL *url.URL, rawHTML string) *domain.NoticeArticle {
	doc, err := html.Parse(strings.NewReader(rawHTML))
	if err != nil {
		return &domain.NoticeArticle{
			URL:     baseURL.String(),
			Content: stripHTMLToPlainText(rawHTML),
			Links:   []domain.NoticeLink{},
		}
	}

	docNum := strings.TrimSpace(extractTextByClass(doc, "policyTitleNumber"))
	title := strings.TrimSpace(extractTextByClass(doc, "articleTitle"))
	if title == "" {
		title = strings.TrimSpace(extractFirstTagText(doc, "h1"))
	}

	contentNode := findArticleBodyNode(doc)
	if contentNode == nil {
		contentNode = doc
	}

	contentText := extractCleanArticleText(contentNode)
	links := extractArticleLinks(contentNode, baseURL)

	return &domain.NoticeArticle{
		URL:       baseURL.String(),
		Title:     title,
		DocNumber: docNum,
		Content:   contentText,
		Links:     links,
	}
}

func hasClass(n *html.Node, want string) bool {
	if n.Type != html.ElementNode {
		return false
	}
	for _, a := range n.Attr {
		if a.Key == "class" {
			for _, cls := range strings.Fields(a.Val) {
				if cls == want {
					return true
				}
			}
		}
	}
	return false
}

func extractTextByClass(root *html.Node, className string) string {
	var found *html.Node
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if found != nil {
			return
		}
		if hasClass(n, className) {
			found = n
			return
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
	}
	walk(root)
	if found == nil {
		return ""
	}
	return strings.Join(strings.Fields(collectPlainText(found)), " ")
}

func extractFirstTagText(root *html.Node, tag string) string {
	var found *html.Node
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if found != nil {
			return
		}
		if n.Type == html.ElementNode && n.Data == tag {
			found = n
			return
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
	}
	walk(root)
	if found == nil {
		return ""
	}
	return strings.Join(strings.Fields(collectPlainText(found)), " ")
}

func findArticleBodyNode(root *html.Node) *html.Node {
	preferredClasses := []string{
		"article",
		"v_news_content",
		"wp_articlecontent",
		"TRS_Editor",
		"article-content",
		"news_content",
	}
	for _, cls := range preferredClasses {
		var found *html.Node
		var walk func(*html.Node)
		walk = func(n *html.Node) {
			if found != nil {
				return
			}
			if hasClass(n, cls) {
				found = n
				return
			}
			for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
				walk(ch)
			}
		}
		walk(root)
		if found != nil {
			return found
		}
	}
	for _, tag := range []string{"article", "main", "body"} {
		var found *html.Node
		var walk func(*html.Node)
		walk = func(n *html.Node) {
			if found != nil {
				return
			}
			if n.Type == html.ElementNode && n.Data == tag {
				found = n
				return
			}
			for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
				walk(ch)
			}
		}
		walk(root)
		if found != nil {
			return found
		}
	}
	return nil
}

func collectPlainText(node *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			switch n.Data {
			case "script", "style", "noscript", "nav", "header", "footer":
				return
			}
		}
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
	}
	walk(node)
	return b.String()
}

func extractCleanArticleText(root *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			switch n.Data {
			case "script", "style", "noscript", "iframe", "object":
				return
			case "br":
				b.WriteByte('\n')
				return
			case "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote":
				b.WriteByte('\n')
			case "td", "th":
				b.WriteString("  ")
			}
		}
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
		if n.Type == html.ElementNode {
			switch n.Data {
			case "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote":
				b.WriteByte('\n')
			}
		}
	}
	walk(root)

	rawLines := strings.Split(strings.ReplaceAll(b.String(), "\r\n", "\n"), "\n")
	lines := make([]string, 0, len(rawLines))
	for _, line := range rawLines {
		cleaned := strings.Join(strings.Fields(strings.ReplaceAll(line, "\u00a0", " ")), " ")
		if cleaned != "" {
			lines = append(lines, cleaned)
		}
	}
	text := strings.Join(lines, "\n\n")
	runes := []rune(text)
	if len(runes) > 12000 {
		return string(runes[:12000]) + "\n\n……（正文较长，已截断，可点击下方链接查看原文）"
	}
	return text
}

func extractArticleLinks(root *html.Node, baseURL *url.URL) []domain.NoticeLink {
	links := make([]domain.NoticeLink, 0)
	seen := make(map[string]struct{})
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			if n.Data == "script" || n.Data == "style" {
				return
			}
			if n.Data == "a" {
				href := ""
				for _, a := range n.Attr {
					if a.Key == "href" {
						href = strings.TrimSpace(a.Val)
						break
					}
				}
				if href != "" && !strings.HasPrefix(strings.ToLower(href), "javascript:") && !strings.HasPrefix(href, "#") {
					if parsed, err := url.Parse(href); err == nil {
						abs := baseURL.ResolveReference(parsed).String()
						if strings.HasPrefix(abs, "http://") || strings.HasPrefix(abs, "https://") {
							if _, dup := seen[abs]; !dup {
								seen[abs] = struct{}{}
								label := strings.Join(strings.Fields(collectPlainText(n)), " ")
								if label == "" {
									label = abs
								}
								links = append(links, domain.NoticeLink{Label: label, URL: abs})
							}
						}
					}
				}
			}
		}
		for ch := n.FirstChild; ch != nil; ch = ch.NextSibling {
			walk(ch)
		}
	}
	walk(root)
	return links
}
