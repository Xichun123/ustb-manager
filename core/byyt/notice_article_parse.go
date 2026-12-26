package byyt

import (
	"net/url"
	"strings"

	"golang.org/x/net/html"

	"ustb-manager/core/domain"
)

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
	return truncateArticleRunes(strings.Join(lines, "\n\n"))
}

func truncateArticleRunes(text string) string {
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
