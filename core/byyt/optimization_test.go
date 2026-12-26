package byyt

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/text/encoding/simplifiedchinese"

	"ustb-manager/core/domain"
)

func TestSubmitCartEnforcesPreflightAndNeverRetries(t *testing.T) {
	var (
		cartItems     atomic.Value
		preflightResp atomic.Value
		submitStatus  atomic.Int32
		preflightHits atomic.Int32
		submitHits    atomic.Int32
		kxrwHits      atomic.Int32
	)
	cartItems.Store([]map[string]any{})
	preflightResp.Store(map[string]string{})
	submitStatus.Store(http.StatusOK)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xsxk/queryXkdqXnxq":
			fmt.Fprint(w, `{"p_xn":"2026-2027","p_xq":"1","p_xnxq":"2026-20271"}`)
		case "/Xsxk/queryXkgwc":
			items := cartItems.Load().([]map[string]any)
			var sb strings.Builder
			sb.WriteString(`{"gwcList":[`)
			for i, it := range items {
				if i > 0 {
					sb.WriteByte(',')
				}
				fmt.Fprintf(&sb, `{"id":%q,"kcmc":%q,"xf":2}`, it["id"], it["kcmc"])
			}
			sb.WriteString(`]}`)
			fmt.Fprint(w, sb.String())
		case "/Xsxk/cxmtctPd":
			preflightHits.Add(1)
			id := r.FormValue("p_id")
			codes := preflightResp.Load().(map[string]string)
			code := codes[id]
			if code == "" {
				code = "1"
			}
			fmt.Fprintf(w, `{"jg":%q,"message":"pf-%s-%s"}`, code, id, code)
		case "/Xsxk/addXuanke":
			submitHits.Add(1)
			if st := int(submitStatus.Load()); st != http.StatusOK {
				http.Error(w, "temporary failure", st)
				return
			}
			fmt.Fprint(w, `{"jg":"1","message":"提交成功"}`)
		case "/Xsxk/queryKxrw":
			kxrwHits.Add(1)
			fmt.Fprint(w, `{"kxrwList":{"total":1,"list":[{"id":"c1","kcmc":"课程一"}]}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, NewMemoryCookieProvider(map[string]string{"SESSION": "s"}), nil)
	ctx := t.Context()

	// 1. Empty cart must be rejected before preflight or submit.
	resEmpty, err := c.SubmitCart(ctx, nil, "bx-b-b")
	if err != nil || resEmpty.Success || resEmpty.FailureType != "empty_cart" {
		t.Fatalf("empty cart: %+v err=%v", resEmpty, err)
	}
	if preflightHits.Load() != 0 || submitHits.Load() != 0 {
		t.Fatalf("empty cart must not hit preflight (%d) or submit (%d)", preflightHits.Load(), submitHits.Load())
	}

	// 2. -9 conflict on second item aborts submit with zero /Xsxk/addXuanke calls.
	cartItems.Store([]map[string]any{
		{"id": "c1", "kcmc": "高数"},
		{"id": "c2", "kcmc": "线代"},
	})
	preflightResp.Store(map[string]string{"c1": "1", "c2": "-9"})
	resConflict, err := c.SubmitCart(ctx, nil, "bx-b-b")
	if err != nil || resConflict.Success || resConflict.FailureType != "conflict" || resConflict.Preflight == nil || resConflict.Preflight.Code != "-9" {
		t.Fatalf("conflict cart: %+v err=%v", resConflict, err)
	}
	if !strings.Contains(resConflict.Message, "线代") {
		t.Fatalf("expected conflicting course name in message, got %q", resConflict.Message)
	}
	if submitHits.Load() != 0 {
		t.Fatalf("submit must not run on -9 conflict, got %d hits", submitHits.Load())
	}

	// 3. -1 blocked aborts submit with zero /Xsxk/addXuanke calls.
	preflightResp.Store(map[string]string{"c1": "-1", "c2": "1"})
	resBlocked, err := c.SubmitCart(ctx, nil, "bx-b-b")
	if err != nil || resBlocked.Success || resBlocked.FailureType != "blocked" || resBlocked.Preflight == nil || resBlocked.Preflight.Code != "-1" {
		t.Fatalf("blocked cart: %+v err=%v", resBlocked, err)
	}
	if submitHits.Load() != 0 {
		t.Fatalf("submit must not run on -1 block, got %d hits", submitHits.Load())
	}

	// Prime queryKxrw cache to verify even a failed 503 write invalidates selectionRevision.
	if _, err := c.QueryAvailableCourses(ctx, nil, SelectionQueryForTest("bx-b-b")); err != nil {
		t.Fatal(err)
	}
	if kxrwHits.Load() != 1 {
		t.Fatalf("expected 1 kxrw hit, got %d", kxrwHits.Load())
	}

	// 4. All clear (code 1), 503 on /Xsxk/addXuanke must NEVER auto-retry and still bumps revision.
	preflightResp.Store(map[string]string{"c1": "1", "c2": "1"})
	submitStatus.Store(http.StatusServiceUnavailable)
	_, err = c.SubmitCart(ctx, nil, "bx-b-b")
	if !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable on 503 submit, got %v", err)
	}
	if submitHits.Load() != 1 {
		t.Fatalf("SubmitCart must NEVER retry writes; expected 1 hit, got %d", submitHits.Load())
	}
	if _, err := c.QueryAvailableCourses(ctx, nil, SelectionQueryForTest("bx-b-b")); err != nil {
		t.Fatal(err)
	}
	if kxrwHits.Load() != 2 {
		t.Fatalf("expected 503 write attempt to invalidate kxrw cache, got %d hits", kxrwHits.Load())
	}

	// 5. All clear and 200 jg=1 succeeds.
	submitStatus.Store(http.StatusOK)
	resOK, err := c.SubmitCart(ctx, nil, "bx-b-b")
	if err != nil || !resOK.Success || resOK.Preflight == nil || resOK.Preflight.Code != "1" {
		t.Fatalf("expected SubmitCart success, got %+v err=%v", resOK, err)
	}
	if submitHits.Load() != 2 {
		t.Fatalf("expected exactly 1 additional submit hit, got %d", submitHits.Load())
	}
}

func SelectionQueryForTest(method string) domain.SelectionQuery {
	return domain.SelectionQuery{MethodCode: method, Page: 1, PageSize: 20}
}

func TestParseWeeksMixedOddEvenAndSegments(t *testing.T) {
	cases := []struct {
		in   string
		want []int
	}{
		{"1-8周(单), 10-16周(双)", []int{1, 3, 5, 7, 10, 12, 14, 16}},
		{"1-4周, 5-15周(单)", []int{1, 2, 3, 4, 5, 7, 9, 11, 13, 15}},
		{"2-6,8-12周(双)", []int{2, 4, 6, 8, 10, 12}},
		{"第1-6周（单）；第8-12周（双）", []int{1, 3, 5, 8, 10, 12}},
		{"1-4周、6-8周", []int{1, 2, 3, 4, 6, 7, 8}},
		{"1-4周(单双)", []int{1, 2, 3, 4}},
		{"1-4,6-8周", []int{1, 2, 3, 4, 6, 7, 8}},
		{"17周", []int{17}},
	}
	for _, tc := range cases {
		got := parseWeeks(tc.in)
		if !slices.Equal(got, tc.want) {
			t.Errorf("parseWeeks(%q) = %v, want %v", tc.in, got, tc.want)
		}
	}
}

func TestAcademicContextUsesBeijingTimeWhenHostIsUTC(t *testing.T) {
	var seenRQ string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/component/querydangqianxnxq":
			fmt.Fprint(w, `{"XN":"2025-2026","XQ":"2","XNXQ":"2025-2026-2"}`)
		case "/component/getXnxqByRq":
			seenRQ = r.URL.Query().Get("rq")
			fmt.Fprint(w, `{"content":{"rqxnxq":{"xn":"2025-2026","xq":"3","xnxq":"2025-2026-3","zc":2}}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	// 2026-07-10 17:30 UTC == 2026-07-11 01:30 Asia/Shanghai
	c.now = func() time.Time { return time.Date(2026, 7, 10, 17, 30, 0, 0, time.UTC) }

	ac, err := c.GetAcademicContext(t.Context(), time.Time{})
	if err != nil {
		t.Fatalf("GetAcademicContext: %v", err)
	}
	if seenRQ != "2026-07-11" || ac.Date != "2026-07-11" {
		t.Fatalf("expected Beijing date 2026-07-11, got rq=%q ac.Date=%q", seenRQ, ac.Date)
	}
}

func TestFetchNoticeArticleSecurityEncodingAndAttachments(t *testing.T) {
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

	// 1. Redirect strips Cookie header completely.
	art, err := c.FetchNoticeArticle(ctx, srv.URL+"/redir")
	if err != nil || !strings.Contains(art.Content, "已安全跳转正文") {
		t.Fatalf("redirect article: %+v err=%v", art, err)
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

	// 2. Redirect to non-USTB domain preserves policy error (not masked as ErrUnavailable).
	_, err = c.FetchNoticeArticle(ctx, srv.URL+"/evil-redir")
	if err == nil || domain.IsUnavailable(err) || !strings.Contains(err.Error(), "非校内域名") {
		t.Fatalf("expected preserved redirect policy error, got %v", err)
	}

	// 3. Reject userinfo and non-standard port.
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

	// 7. Caller cancellation returns context.Canceled (not ErrUnavailable).
	cancelCtx, cancel := context.WithTimeout(ctx, 40*time.Millisecond)
	defer cancel()
	_, err = c.FetchNoticeArticle(cancelCtx, srv.URL+"/slow")
	if !errors.Is(err, context.DeadlineExceeded) || domain.IsUnavailable(err) {
		t.Fatalf("expected DeadlineExceeded on canceled notice fetch, got %v", err)
	}
}

func TestScheduleWeekSwitchingZeroUpstreamCallsAndWriteInvalidation(t *testing.T) {
	var scheduleHits atomic.Int32
	var weekDateHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xskbcx/queryXskbcxList":
			scheduleHits.Add(1)
			fmt.Fprint(w, `[
				{"key":"xq1_jc1","ksjc":1,"jsjc":2,"kbxx":"课程A\n教师A\n1-8周(单), 10-16周(双)\n逸夫楼101"},
				{"key":"xq2_jc3","ksjc":3,"jsjc":4,"kbxx":"课程B\n教师B\n2-16周(双)\n教楼202"}
			]`)
		case "/component/queryRlZcSj":
			weekDateHits.Add(1)
			fmt.Fprintf(w, `{"content":[{"xqj":1,"rq":"2026-09-%02d"}]}`, 1)
		case "/component/queryKbjg":
			fmt.Fprint(w, `{"content":[{"xj":1,"kssj":"08:00","jssj":"08:45"}]}`)
		case "/Xsxk/cxmtctPd":
			fmt.Fprint(w, `{"jg":"1"}`)
		case "/Xsxk/addGouwuche":
			fmt.Fprint(w, `{"jg":"1"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	w1, w2, w10 := 1, 2, 10
	r1, err := c.GetSchedule(ctx, "2026-2027", "1", &w1, domain.SchedulePersonal)
	if err != nil || len(r1.Items) != 1 || r1.Items[0].CourseName != "课程A" {
		t.Fatalf("week 1: %+v err=%v", r1, err)
	}
	r2, err := c.GetSchedule(ctx, "2026-2027", "1", &w2, domain.SchedulePersonal)
	if err != nil || len(r2.Items) != 1 || r2.Items[0].CourseName != "课程B" {
		t.Fatalf("week 2: %+v err=%v", r2, err)
	}
	r10, err := c.GetSchedule(ctx, "2026-2027", "1", &w10, domain.SchedulePersonal)
	if err != nil || len(r10.Items) != 2 {
		t.Fatalf("week 10: %+v err=%v", r10, err)
	}
	rAll, err := c.GetSchedule(ctx, "2026-2027", "1", nil, domain.SchedulePersonal)
	if err != nil || len(rAll.Items) != 2 {
		t.Fatalf("whole term: %+v err=%v", rAll, err)
	}
	r1Again, err := c.GetSchedule(ctx, "2026-2027", "1", &w1, domain.SchedulePersonal)
	if err != nil || len(r1Again.Items) != 1 {
		t.Fatalf("week 1 again: %+v err=%v", r1Again, err)
	}
	if scheduleHits.Load() != 1 {
		t.Fatalf("week switching should hit upstream once, got %d hits", scheduleHits.Load())
	}
	if weekDateHits.Load() != 3 {
		t.Fatalf("expected 3 unique week-date hits (w1/w2/w10 cached), got %d", weekDateHits.Load())
	}

	// Selection write must invalidate cached schedule immediately.
	if _, err := c.SelectCourse(ctx, &domain.SelectionTermInfo{Year: "2026-2027", Semester: "1"}, "M", "act-1"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GetSchedule(ctx, "2026-2027", "1", &w2, domain.SchedulePersonal); err != nil {
		t.Fatal(err)
	}
	if scheduleHits.Load() != 2 {
		t.Fatalf("expected selection write to invalidate schedule cache, got %d hits", scheduleHits.Load())
	}
}

func TestSelectionAndProgressRequestReduction(t *testing.T) {
	var termHits, yxkcHits, kkyxHits, xsHits, gpaHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xsxk/queryXkdqXnxq":
			termHits.Add(1)
			fmt.Fprint(w, `{"p_xn":"2026-2027","p_xq":"1","p_xnxq":"2026-20271"}`)
		case "/Xsxk/queryYxkc":
			yxkcHits.Add(1)
			fmt.Fprint(w, `{"xkgzszList":[{"xkfsdm":"bx","xkfsmc":"必修"}],"kbjclist":[{"XJ":1}],"yxkcList":[{"id":"s1","kcmc":"已选课","xf":3}]}`)
		case "/component/queryKkyx":
			kkyxHits.Add(1)
			fmt.Fprint(w, `[{"YXDM":"01","YXMC":"计通学院"}]`)
		case "/component/queryKclb", "/component/queryXiaoqu":
			fmt.Fprint(w, `{"content":[]}`)
		case "/Xsxk/queryXkggZx":
			fmt.Fprint(w, `[]`)
		case "/Xsxk/queryXkgwc":
			fmt.Fprint(w, `{"gwcList":[]}`)
		case "/Xsxk/queryKxrw":
			fmt.Fprint(w, `{"kxrwList":{"total":0,"list":[]}}`)
		case "/cjgl/cjzhtjcx/cjcx/getXs":
			xsHits.Add(1)
			fmt.Fprint(w, `{"content":[{"xh":"U1","pylx":"1","nj":"2025","xjid":"xj1","fah":"fah1"}]}`)
		case "/cjgl/cjzhtjcx/cjcx/queryBxkqk":
			fmt.Fprint(w, `{"content":{"ywcxf":10}}`)
		case "/cjgl/cjzhtjcx/cjcx/queryMkyq":
			fmt.Fprint(w, `{"content":[{"kzid":"m1","title":"模块一"}]}`)
		case "/cjgl/cjzhtjcx/cjcx/queryXflbyq1":
			fmt.Fprint(w, `{"xflbyq":[{"kclbdm":"c1","kclbmc":"通识","yqwcxf":10,"ywcxf":8}]}`)
		case "/cjgl/cjzhtjcx/cjcx/queryFaKzkc":
			fmt.Fprint(w, `{"content":{"total":0,"list":[]}}`)
		case "/cjgl/cjzhtjcx/cjcx/querykcxqlist":
			fmt.Fprint(w, `[]`)
		case "/cjgl/grcjcx/getgpa":
			gpaHits.Add(1)
			fmt.Fprint(w, `{"HDXF":30,"TGKC":10}`)
		case "/cjgl/grcjcx/grcjcx":
			fmt.Fprint(w, `{"content":{"total":0,"list":[]}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	if _, err := c.GetSelectionContext(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := c.QuerySelectedCourses(ctx, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := c.QueryCart(ctx, nil, "bx"); err != nil {
		t.Fatal(err)
	}
	if _, err := c.QueryAvailableCourses(ctx, nil, SelectionQueryForTest("bx")); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GetSelectionContext(ctx); err != nil {
		t.Fatal(err)
	}
	if termHits.Load() != 1 {
		t.Fatalf("expected 1 cached queryXkdqXnxq hit across 5 selection calls, got %d", termHits.Load())
	}
	if yxkcHits.Load() != 1 {
		t.Fatalf("expected 1 shared queryYxkc hit across context+selected calls, got %d", yxkcHits.Load())
	}
	if kkyxHits.Load() != 1 {
		t.Fatalf("expected 1 cached queryKkyx hit, got %d", kkyxHits.Load())
	}

	if _, err := c.GetProgress(ctx, "U1", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GetProgressCourses(ctx, "U1", domain.ProgressCourseQuery{Kind: "module", ID: "m1", Page: 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GetProgressCourses(ctx, "U1", domain.ProgressCourseQuery{Kind: "category", ID: "c1", Page: 1}); err != nil {
		t.Fatal(err)
	}
	if xsHits.Load() != 1 {
		t.Fatalf("expected 1 cached getXs hit across progress+courses, got %d", xsHits.Load())
	}

	if _, err := c.GetGradeSummary(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := c.GetGradeSummary(ctx); err != nil {
		t.Fatal(err)
	}
	if gpaHits.Load() != 1 {
		t.Fatalf("expected 1 cached getgpa hit, got %d", gpaHits.Load())
	}
}

func TestSingleFlightLeaderCancelDoesNotKillWaiter(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	var calls atomic.Int32
	var upstreamCanceled atomic.Bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			close(started)
			select {
			case <-release:
			case <-r.Context().Done():
				upstreamCanceled.Store(true)
				return
			}
		}
		fmt.Fprint(w, `{"content":[{"xn":"2026-2027","xq":"1","xnxq":"2026-2027-1"}]}`)
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	leaderCtx, leaderCancel := context.WithCancel(t.Context())
	defer leaderCancel()

	leaderErrCh := make(chan error, 1)
	go func() {
		_, err := c.GetTerms(leaderCtx)
		leaderErrCh <- err
	}()

	<-started

	waiterResCh := make(chan []domain.TermOption, 1)
	waiterErrCh := make(chan error, 1)
	go func() {
		terms, err := c.GetTerms(t.Context())
		if err != nil {
			waiterErrCh <- err
			return
		}
		waiterResCh <- terms
	}()

	// Allow waiter to join the inflight call before canceling leader.
	deadline := time.Now().Add(time.Second)
	for {
		c.sfMu.Lock()
		fc := c.inflight["terms"]
		joined := fc != nil && fc.waiters == 2
		c.sfMu.Unlock()
		if joined {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("waiter did not join singleflight")
		}
		time.Sleep(5 * time.Millisecond)
	}

	leaderCancel()
	if err := <-leaderErrCh; !errors.Is(err, context.Canceled) {
		t.Fatalf("expected leader context.Canceled, got %v", err)
	}

	close(release)
	select {
	case err := <-waiterErrCh:
		t.Fatalf("leader cancel poisoned healthy waiter: %v", err)
	case terms := <-waiterResCh:
		if len(terms) != 1 || terms[0].Code != "2026-2027-1" {
			t.Fatalf("unexpected waiter terms: %+v", terms)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("waiter timed out")
	}
	if upstreamCanceled.Load() || calls.Load() != 1 {
		t.Fatalf("expected single un-canceled upstream call, canceled=%v calls=%d", upstreamCanceled.Load(), calls.Load())
	}
}

func TestBoundedReadConcurrencyAndExclusiveWrite(t *testing.T) {
	var (
		inFlight      atomic.Int32
		peakReads     atomic.Int32
		writeOverlap  atomic.Bool
		releaseReads  = make(chan struct{})
		twoReadsReady = make(chan struct{})
		readyOnce     sync.Once
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/Xsxk/tuike" {
			if cur := inFlight.Add(1); cur > 1 {
				writeOverlap.Store(true)
			}
			time.Sleep(20 * time.Millisecond)
			inFlight.Add(-1)
			fmt.Fprint(w, `{"jg":"1"}`)
			return
		}
		cur := inFlight.Add(1)
		for {
			prev := peakReads.Load()
			if cur <= prev || peakReads.CompareAndSwap(prev, cur) {
				break
			}
		}
		if cur >= 2 {
			readyOnce.Do(func() { close(twoReadsReady) })
		}
		<-releaseReads
		inFlight.Add(-1)
		switch r.URL.Path {
		case "/component/queryXnxq":
			fmt.Fprint(w, `{"content":[]}`)
		case "/kscxtj/queryXsksByxhList":
			fmt.Fprint(w, `{"list":[]}`)
		default:
			fmt.Fprint(w, `{"list":[],"total":0}`)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	var wg sync.WaitGroup
	wg.Add(3)
	go func() { defer wg.Done(); _, _ = c.GetTerms(ctx) }()
	go func() { defer wg.Done(); _, _ = c.GetExams(ctx, "2026-2027", "1") }()
	go func() { defer wg.Done(); _, _ = c.GetNotices(ctx, 1, 10) }()

	select {
	case <-twoReadsReady:
	case <-time.After(2 * time.Second):
		close(releaseReads)
		t.Fatal("reads did not run concurrently")
	}

	writeDone := make(chan error, 1)
	go func() {
		_, err := c.DropCourse(ctx, &domain.SelectionTermInfo{Year: "2026-2027", Semester: "1"}, "M", "a1")
		writeDone <- err
	}()

	time.Sleep(25 * time.Millisecond)
	close(releaseReads)
	wg.Wait()
	if err := <-writeDone; err != nil {
		t.Fatalf("DropCourse: %v", err)
	}
	if peakReads.Load() < 2 {
		t.Fatalf("expected concurrent reads >= 2, got peak %d", peakReads.Load())
	}
	if writeOverlap.Load() {
		t.Fatal("exclusive write overlapped with another request")
	}
}

func TestHTTP429LoginFallbackAndMalformedJSONGuards(t *testing.T) {
	var mode atomic.Value
	mode.Store("429")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode.Load().(string) {
		case "429":
			w.WriteHeader(http.StatusTooManyRequests)
			fmt.Fprint(w, "too many requests")
		case "html-plain":
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			fmt.Fprint(w, `<!DOCTYPE html><html><title>统一身份认证</title></html>`)
		case "code-403":
			fmt.Fprint(w, `{"code":"403"}`)
		case "code-500":
			fmt.Fprint(w, `{"code":"500"}`)
		case "malformed-obj":
			fmt.Fprint(w, `{"unexpected":true}`)
		case "malformed-arr":
			fmt.Fprint(w, `[]`)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	// HTTP 429 -> ErrRateLimited
	if _, err := c.GetProfile(ctx); !domain.IsRateLimited(err) {
		t.Fatalf("expected ErrRateLimited on HTTP 429, got %v", err)
	}

	// HTML login page delivered as text/plain -> ErrSessionExpired
	mode.Store("html-plain")
	if _, err := c.GetProfile(ctx); !domain.IsSessionExpired(err) {
		t.Fatalf("expected ErrSessionExpired on text/plain login HTML, got %v", err)
	}

	// JSON code=403 and code=500 with empty msg -> UpstreamError
	mode.Store("code-403")
	var ue *domain.UpstreamError
	if _, err := c.GetProfile(ctx); !errors.As(err, &ue) || ue.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 UpstreamError, got %v", err)
	}
	mode.Store("code-500")
	if _, err := c.GetProfile(ctx); !errors.As(err, &ue) || ue.StatusCode != http.StatusInternalServerError {
		t.Fatalf("expected 500 UpstreamError, got %v", err)
	}

	// Malformed JSON must fail instead of returning empty valid structs that overwrite snapshots.
	mode.Store("malformed-obj")
	if _, err := c.GetTerms(ctx); err == nil {
		t.Error("GetTerms accepted malformed object")
	}
	if _, err := c.GetGrades(ctx, "", "", "", 1, 20); err == nil {
		t.Error("GetGrades accepted object without list")
	}
	if _, err := c.GetNotices(ctx, 1, 20); err == nil {
		t.Error("GetNotices accepted object without list")
	}
	if _, err := c.GetExams(ctx, "2026-2027", "1"); err == nil {
		t.Error("GetExams accepted object without list")
	}
	if _, err := c.GetCalendarMonth(ctx, "2026-2027-1", 5); err == nil {
		t.Error("GetCalendarMonth accepted object without calendar fields")
	}
	if _, err := c.GetAcademicContext(ctx, time.Now()); err == nil {
		t.Error("GetAcademicContext accepted empty term object")
	}

	mode.Store("malformed-arr")
	if _, err := c.GetWarnings(ctx, "2026-2027-1"); err == nil {
		t.Error("GetWarnings accepted array instead of object")
	}
}

func BenchmarkParseScheduleCourse(b *testing.B) {
	row := map[string]any{
		"id":      "course-row-1",
		"key":     "xq1_jc1",
		"ksjc":    "1",
		"jsjc":    "2",
		"kcdm":    "CS301",
		"rwh":     "2026-CS301-01",
		"kbxx":    "操作系统原理\n张教授\n1-8周(单), 10-16周(双)\n【主校区】逸夫楼302\n第1-2节",
		"kbxx_en": "Operating Systems\nProf. Zhang",
	}
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		if _, ok := parseScheduleCourse(row); !ok {
			b.Fatal("expected valid course")
		}
	}
}

func BenchmarkParseNoticeArticleHTML(b *testing.B) {
	baseURL, _ := url.Parse("https://jwc.ustb.edu.cn/tztg/2026/demo.htm")
	rawHTML := `<!doctype html><html><body>
		<header><nav>首页 | 教务处 | 通知公告</nav></header>
		<div class="articlePage">
			<div class="policyTitleNumber">教通知【2026】204号</div>
			<div class="articleTitle"><h3>关于 2026-2027 学年秋季学期本科生选课安排的通知</h3></div>
			<div class="article">
				<p>各学院、各位同学：</p>
				<p>现将本学期本科生选课时间、冲突预检规则及培养方案核对事项通知如下。请登录本研一体教务系统核对个人课表与学分进度。</p>
				<p>详情见<a href="/files/plan.pdf">附件1：选课说明.pdf</a>及<a href="/files/calendar.xlsx">附件2：校历表.xlsx</a>。</p>
				<script>console.log("ignore")</script>
			</div>
		</div>
	</body></html>`
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		art := parseNoticeArticleHTML(baseURL, rawHTML)
		if art.Title == "" || len(art.Links) != 2 {
			b.Fatalf("unexpected parsed article: %+v", art)
		}
	}
}
