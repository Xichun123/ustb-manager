package byyt_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"ustb-manager/core/byyt"
)

func TestFetchNoticeArticleExtractsContentAndBlocksNonUSTB(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/tztg/demo.htm" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<!doctype html><html><body>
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
			</body></html>`))
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	client := byyt.NewClient(srv.URL, byyt.NewMemoryCookieProvider(map[string]string{"SESSION": "s"}), nil)
	ctx := context.Background()

	art, err := client.FetchNoticeArticle(ctx, srv.URL+"/tztg/demo.htm")
	if err != nil {
		t.Fatalf("FetchNoticeArticle: %v", err)
	}
	if art.DocNumber != "教通知【2026】204号" {
		t.Fatalf("unexpected doc number: %q", art.DocNumber)
	}
	if art.Title != "测试教学通知标题" {
		t.Fatalf("unexpected title: %q", art.Title)
	}
	if !strings.Contains(art.Content, "请按时完成填报") || strings.Contains(art.Content, "导航栏噪音") || strings.Contains(art.Content, "alert") {
		t.Fatalf("unexpected article content: %q", art.Content)
	}
	if len(art.Links) != 1 || art.Links[0].Label != "附件1：填报说明.pdf" || art.Links[0].URL != srv.URL+"/files/guide.pdf" {
		t.Fatalf("unexpected links: %+v", art.Links)
	}

	// Non-USTB hosts must be rejected to prevent SSRF.
	if _, err := client.FetchNoticeArticle(ctx, "https://example.com/evil"); err == nil {
		t.Fatalf("expected non-USTB URL to be rejected")
	}
}
