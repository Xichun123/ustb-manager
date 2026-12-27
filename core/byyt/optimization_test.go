package byyt

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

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
	query := domain.SelectionQuery{MethodCode: "bx-b-b", Page: 1, PageSize: 20}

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
	if _, err := c.QueryAvailableCourses(ctx, nil, query); err != nil {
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
	if _, err := c.QueryAvailableCourses(ctx, nil, query); err != nil {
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

func TestScheduleCacheReuseAndWriteInvalidation(t *testing.T) {
	var scheduleHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xskbcx/queryXskbcxList":
			scheduleHits.Add(1)
			fmt.Fprint(w, `[
				{"key":"xq1_jc1","ksjc":1,"jsjc":2,"kbxx":"课程A\n教师A\n1-8周(单)\n逸夫楼101"},
				{"key":"xq2_jc3","ksjc":3,"jsjc":4,"kbxx":"课程B\n教师B\n2-16周(双)\n教楼202"}
			]`)
		case "/component/queryRlZcSj", "/component/queryKbjg":
			fmt.Fprint(w, `{"content":[]}`)
		case "/Xsxk/cxmtctPd", "/Xsxk/addGouwuche":
			fmt.Fprint(w, `{"jg":"1"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	w1, w2 := 1, 2
	r1, err := c.GetSchedule(ctx, "2026-2027", "1", &w1, domain.SchedulePersonal)
	if err != nil || len(r1.Items) != 1 || r1.Items[0].CourseName != "课程A" {
		t.Fatalf("week 1: %+v err=%v", r1, err)
	}
	r2, err := c.GetSchedule(ctx, "2026-2027", "1", &w2, domain.SchedulePersonal)
	if err != nil || len(r2.Items) != 1 || r2.Items[0].CourseName != "课程B" {
		t.Fatalf("week 2: %+v err=%v", r2, err)
	}
	if scheduleHits.Load() != 1 {
		t.Fatalf("week switching should hit upstream once, got %d hits", scheduleHits.Load())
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

func TestExclusiveWriteWaitsForInFlightRead(t *testing.T) {
	var (
		inFlight     atomic.Int32
		writeOverlap atomic.Bool
		readStarted  = make(chan struct{})
		releaseRead  = make(chan struct{})
		startOnce    sync.Once
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/Xsxk/tuike" {
			if inFlight.Add(1) > 1 {
				writeOverlap.Store(true)
			}
			inFlight.Add(-1)
			fmt.Fprint(w, `{"jg":"1"}`)
			return
		}
		inFlight.Add(1)
		startOnce.Do(func() { close(readStarted) })
		<-releaseRead
		inFlight.Add(-1)
		fmt.Fprint(w, `{"content":[]}`)
	}))
	defer srv.Close()

	c := NewClient(srv.URL, nil, nil)
	ctx := t.Context()

	readDone := make(chan error, 1)
	go func() {
		_, err := c.GetTerms(ctx)
		readDone <- err
	}()
	<-readStarted

	writeDone := make(chan error, 1)
	go func() {
		_, err := c.DropCourse(ctx, &domain.SelectionTermInfo{Year: "2026-2027", Semester: "1"}, "M", "a1")
		writeDone <- err
	}()

	close(releaseRead)
	if err := <-readDone; err != nil {
		t.Fatalf("GetTerms: %v", err)
	}
	if err := <-writeDone; err != nil {
		t.Fatalf("DropCourse: %v", err)
	}
	if writeOverlap.Load() {
		t.Fatal("exclusive write overlapped with in-flight read")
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

	if _, err := c.GetProfile(ctx); !domain.IsRateLimited(err) {
		t.Fatalf("expected ErrRateLimited on HTTP 429, got %v", err)
	}
	mode.Store("html-plain")
	if _, err := c.GetProfile(ctx); !domain.IsSessionExpired(err) {
		t.Fatalf("expected ErrSessionExpired on text/plain login HTML, got %v", err)
	}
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
