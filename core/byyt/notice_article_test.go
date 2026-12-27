package byyt

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/text/encoding/simplifiedchinese"

	"ustb-manager/core/domain"
)

func TestFetchNoticeArticleParsingSecurityEncodingAndAttachments(t *testing.T) {
	gbkBody, err := simplifiedchinese.GB18030.NewEncoder().Bytes([]byte(
		`<!doctype html><html><head><meta charset="gb2312"></head><body><div class="articleTitle">关于本科教学安排的通知</div><div class="article"><p>请各位同学按时选课。</p></div></body></html>`,
	))
	if err != nil {
		t.Fatal(err)
	}

	var targetCookies []string
	var mu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/tztg/demo.htm":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, `<!doctype html><html><body>
				<header>导航栏噪音</header>
				<div class="articlePage">
					<div class="policyTitleNumber">教通知【2026】204号</div>
					<div class="articleTitle"><h3>测试教学通知标题</h3></div>
					<div class="article">
						<p>各单位：</p>
						<p>请按时完成填报，详见<a href="/files/guide.pdf">附件1：填报说明.pdf</a>。</p>
						<script>alert('xss')</script>
					</div>
				</div>
			</body></html>`)
		case "/redir":
			http.Redirect(w, r, "/target", http.StatusFound)
		case "/target":
			mu.Lock()
			targetCookies = append(targetCookies, r.Header.Get("Cookie"))
			mu.Unlock()
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, `<div class="article"><p>已安全跳转正文</p></div>`)
		case "/evil-redir":
			http.Redirect(w, r, "https://example.com/phish", http.StatusFound)
		case "/gbk":
			w.Header().Set("Content-Type", "text/html; charset=gbk")
			_, _ = w.Write(gbkBody)
		case "/gbk-meta":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write(gbkBody)
		case "/guide.pdf":
			w.Header().Set("Content-Type", "application/pdf")
			w.Header().Set("Content-Disposition", `attachment; filename="selection-guide.pdf"`)
			_, _ = w.Write([]byte("%PDF-1.4 binary content"))
		case "/sniff.bin":
			_, _ = w.Write([]byte("%PDF-1.4 raw pdf without header"))
		case "/slow":
			<-r.Context().Done()
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, NewMemoryCookieProvider(map[string]string{"SESSION": "secret-session"}), nil)
	ctx := t.Context()

	// 1. HTML article extraction strips nav/scripts and resolves relative attachment links.
	art, err := c.FetchNoticeArticle(ctx, srv.URL+"/tztg/demo.htm")
	if err != nil {
		t.Fatalf("FetchNoticeArticle: %v", err)
	}
	if art.DocNumber != "教通知【2026】204号" || art.Title != "测试教学通知标题" {
		t.Fatalf("unexpected header metadata: %+v", art)
	}
	if !strings.Contains(art.Content, "请按时完成填报") || strings.Contains(art.Content, "导航栏噪音") || strings.Contains(art.Content, "alert") {
		t.Fatalf("unexpected article content: %q", art.Content)
	}
	if len(art.Links) != 1 || art.Links[0].Label != "附件1：填报说明.pdf" || art.Links[0].URL != srv.URL+"/files/guide.pdf" {
		t.Fatalf("unexpected links: %+v", art.Links)
	}

	// 2. Redirect strips Cookie header completely.
	redirArt, err := c.FetchNoticeArticle(ctx, srv.URL+"/redir")
	if err != nil || !strings.Contains(redirArt.Content, "已安全跳转正文") {
		t.Fatalf("redirect article: %+v err=%v", redirArt, err)
	}
	mu.Lock()
	gotCookie := ""
	if len(targetCookies) > 0 {
		gotCookie = targetCookies[0]
	}
	mu.Unlock()
	if gotCookie != "" {
		t.Fatalf("redirect must strip Cookie header, got %q", gotCookie)
	}

	// 3. Reject non-USTB host, redirect to non-USTB, userinfo, and non-standard port.
	if _, err := c.FetchNoticeArticle(ctx, "https://example.com/evil"); err == nil {
		t.Fatalf("expected non-USTB URL to be rejected")
	}
	if _, err := c.FetchNoticeArticle(ctx, srv.URL+"/evil-redir"); err == nil || domain.IsUnavailable(err) || !strings.Contains(err.Error(), "非校内域名") {
		t.Fatalf("expected preserved redirect policy error, got %v", err)
	}
	if _, err := c.FetchNoticeArticle(ctx, "https://user:pass@jwc.ustb.edu.cn/a.htm"); err == nil || !strings.Contains(err.Error(), "认证凭据") {
		t.Fatalf("expected userinfo rejection, got %v", err)
	}
	if _, err := c.FetchNoticeArticle(ctx, "https://jwc.ustb.edu.cn:8443/a.htm"); err == nil || !strings.Contains(err.Error(), "端口") {
		t.Fatalf("expected non-standard port rejection, got %v", err)
	}

	// 4. Private / loopback / cloud metadata / IPv4-mapped IPv6 SSRF rejected via safe Dialer.
	prodClient := NewClient("", nil, nil)
	for _, blockedIP := range []string{"127.0.0.1", "169.254.169.254", "10.0.0.1", "192.168.1.10", "100.64.0.1", "::1", "::ffff:127.0.0.1"} {
		ip := net.ParseIP(blockedIP)
		prodClient.noticeLookupIP = func(context.Context, string) ([]net.IPAddr, error) {
			return []net.IPAddr{{IP: ip}}, nil
		}
		_, err := prodClient.FetchNoticeArticle(ctx, "https://mock-internal.ustb.edu.cn/secret")
		if err == nil || domain.IsUnavailable(err) || !strings.Contains(err.Error(), "受限地址") {
			t.Fatalf("expected SSRF block for %s, got %v", blockedIP, err)
		}
	}

	// 5. GBK / GB2312 pages decode into readable Chinese (both header and meta-only).
	for _, path := range []string{"/gbk", "/gbk-meta"} {
		gbkArt, err := c.FetchNoticeArticle(ctx, srv.URL+path)
		if err != nil {
			t.Fatalf("FetchNoticeArticle(%s): %v", path, err)
		}
		if gbkArt.Title != "关于本科教学安排的通知" || !strings.Contains(gbkArt.Content, "请各位同学按时选课") {
			t.Fatalf("GBK decode failed for %s: %+v", path, gbkArt)
		}
	}

	// 6. PDF attachments return readable link notice instead of binary garbage.
	pdfArt, err := c.FetchNoticeArticle(ctx, srv.URL+"/guide.pdf")
	if err != nil || pdfArt.Title != "selection-guide.pdf" || !strings.Contains(pdfArt.Content, "PDF") || len(pdfArt.Links) != 1 {
		t.Fatalf("PDF attachment handling failed: %+v err=%v", pdfArt, err)
	}
	sniffArt, err := c.FetchNoticeArticle(ctx, srv.URL+"/sniff.bin")
	if err != nil || !strings.Contains(sniffArt.Content, "PDF") || strings.Contains(sniffArt.Content, "%PDF-1.4") {
		t.Fatalf("sniffed PDF handling failed: %+v err=%v", sniffArt, err)
	}

	// 7. Caller cancellation returns context.DeadlineExceeded (not ErrUnavailable).
	cancelCtx, cancel := context.WithTimeout(ctx, 40*time.Millisecond)
	defer cancel()
	_, err = c.FetchNoticeArticle(cancelCtx, srv.URL+"/slow")
	if !errors.Is(err, context.DeadlineExceeded) || domain.IsUnavailable(err) {
		t.Fatalf("expected DeadlineExceeded on canceled notice fetch, got %v", err)
	}
}
