package byyt

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/html"
)

var (
	beijingLocOnce sync.Once
	beijingLoc     *time.Location
	multiSpaceRe   = regexp.MustCompile(`[ \t\r]+`)
	multiNewlineRe = regexp.MustCompile(`\n{3,}`)
)

// beijingLocation returns Asia/Shanghai with a fixed UTC+8 fallback when tzdata is unavailable.
func beijingLocation() *time.Location {
	beijingLocOnce.Do(func() {
		loc, err := time.LoadLocation("Asia/Shanghai")
		if err != nil {
			loc = time.FixedZone("CST", 8*3600)
		}
		beijingLoc = loc
	})
	return beijingLoc
}

type slotWaiter struct {
	write   bool
	granted chan struct{}
}

// sessionLimiter allows bounded concurrent reads while giving write operations
// exclusive FIFO access and honoring context cancellation while queued.
type sessionLimiter struct {
	mu          sync.Mutex
	capacity    int
	activeReads int
	activeWrite bool
	waiters     []*slotWaiter
}

func newSessionLimiter(capacity int) *sessionLimiter {
	if capacity < 1 {
		capacity = 1
	}
	return &sessionLimiter{capacity: capacity}
}

func (l *sessionLimiter) acquire(ctx context.Context, exclusive bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	l.mu.Lock()
	if len(l.waiters) == 0 && ((!exclusive && !l.activeWrite && l.activeReads < l.capacity) || (exclusive && !l.activeWrite && l.activeReads == 0)) {
		if exclusive {
			l.activeWrite = true
		} else {
			l.activeReads++
		}
		l.mu.Unlock()
		return nil
	}
	w := &slotWaiter{write: exclusive, granted: make(chan struct{})}
	l.waiters = append(l.waiters, w)
	l.mu.Unlock()

	select {
	case <-w.granted:
		return nil
	case <-ctx.Done():
		l.mu.Lock()
		granted := false
		select {
		case <-w.granted:
			granted = true
		default:
			for i, item := range l.waiters {
				if item == w {
					l.waiters = append(l.waiters[:i], l.waiters[i+1:]...)
					break
				}
			}
			l.wakeWaitersLocked()
		}
		l.mu.Unlock()
		if granted {
			l.release(exclusive)
		}
		return ctx.Err()
	}
}

func (l *sessionLimiter) release(exclusive bool) {
	l.mu.Lock()
	if exclusive {
		l.activeWrite = false
	} else if l.activeReads > 0 {
		l.activeReads--
	}
	l.wakeWaitersLocked()
	l.mu.Unlock()
}

func (l *sessionLimiter) wakeWaitersLocked() {
	for len(l.waiters) > 0 {
		next := l.waiters[0]
		if next.write {
			if l.activeWrite || l.activeReads > 0 {
				return
			}
			l.waiters = l.waiters[1:]
			l.activeWrite = true
			close(next.granted)
			return
		}
		if l.activeWrite || l.activeReads >= l.capacity {
			return
		}
		l.waiters = l.waiters[1:]
		l.activeReads++
		close(next.granted)
	}
}

func drainAndClose(body io.ReadCloser) {
	if body == nil {
		return
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(body, 16*1024))
	_ = body.Close()
}

func looksLikeHTML(raw []byte) bool {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) < 4 || trimmed[0] != '<' {
		return false
	}
	head := strings.ToLower(string(trimmed[:min(len(trimmed), 64)]))
	return strings.HasPrefix(head, "<!doctype") ||
		strings.HasPrefix(head, "<html") ||
		strings.HasPrefix(head, "<head") ||
		strings.HasPrefix(head, "<body") ||
		strings.HasPrefix(head, "<script") ||
		strings.HasPrefix(head, "<meta")
}

func looksLikeLoginHTML(lower string) bool {
	return strings.Contains(lower, "authentication") ||
		strings.Contains(lower, "统一身份认证") ||
		strings.Contains(lower, "sso.ustb") ||
		strings.Contains(lower, "/idp/authcenter") ||
		strings.Contains(lower, "login")
}

func formatCookieHeader(cookies map[string]string) string {
	if len(cookies) == 0 {
		return ""
	}
	keys := make([]string, 0, len(cookies))
	for k, v := range cookies {
		if k != "" && v != "" {
			keys = append(keys, k)
		}
	}
	slices.Sort(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, k+"="+cookies[k])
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

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func firstIntPtr(vals ...any) *int {
	for _, v := range vals {
		if p := asIntPtr(v); p != nil {
			return p
		}
	}
	return nil
}

func containsInt(list []int, target int) bool {
	for _, v := range list {
		if v == target {
			return true
		}
	}
	return false
}
