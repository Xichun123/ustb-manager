package byyt_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestSessionExpiredAndTransient5xxPreserveCookies(t *testing.T) {
	cookies := byyt.NewMemoryCookieProvider(map[string]string{"SESSION": "stable-cookie"})
	var mode atomic.Int32

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("RoleCode") != "01" {
			t.Errorf("expected default RoleCode=01 header, got %q", r.Header.Get("RoleCode"))
		}
		switch mode.Load() {
		case 1:
			http.Redirect(w, r, "https://sso.ustb.edu.cn/authentication", http.StatusFound)
		case 2:
			http.Error(w, "upstream overloaded", http.StatusBadGateway)
		case 3:
			_ = json.NewEncoder(w).Encode(map[string]any{"msg": "请求频率过高，请稍后重试"})
		default:
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "rotated-cookie"})
			_ = json.NewEncoder(w).Encode(map[string]any{"XH": "U202500001", "XM": "测试同学"})
		}
	}))
	defer srv.Close()

	client := byyt.NewClient(srv.URL, cookies, nil)
	ctx := context.Background()

	// 1. 302 redirect -> ErrSessionExpired
	mode.Store(1)
	if _, err := client.GetProfile(ctx); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired, got %v", err)
	}

	// 2. 502 transient -> ErrUnavailable, cookies preserved
	mode.Store(2)
	if _, err := client.GetProfile(ctx); !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable, got %v", err)
	}
	if cookies.ByytCookies()["SESSION"] != "stable-cookie" {
		t.Fatalf("transient 5xx must not wipe stored session cookies")
	}

	// 3. Rate limit -> ErrRateLimited
	mode.Store(3)
	if _, err := client.GetProfile(ctx); !errors.Is(err, domain.ErrRateLimited) {
		t.Fatalf("expected ErrRateLimited, got %v", err)
	}

	// 4. Success -> rotates cookie
	mode.Store(0)
	prof, err := client.GetProfile(ctx)
	if err != nil || prof.StudentID != "U202500001" {
		t.Fatalf("expected valid profile, got %+v err=%v", prof, err)
	}
	if cookies.ByytCookies()["SESSION"] != "rotated-cookie" {
		t.Fatalf("expected rotated cookie, got %+v", cookies.ByytCookies())
	}
}

func TestAcademicParsersCreditsSummerCalendarProgress(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/component/queryXnxq":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": []any{
					map[string]any{"xn": "2025-2026", "xq": "2", "xnxq": "2025-2026-2", "xqmc": "-2", "sfdqxq": "1"},
					map[string]any{"xn": "2025-2026", "xq": "3", "xnxq": "2025-2026-3", "xqmc": "-3", "sfdqxq": "0"},
				},
			})
		case "/component/querydangqianxnxq":
			_ = json.NewEncoder(w).Encode(map[string]any{"XN": "2025-2026", "XQ": "2", "XNXQ": "2025-2026-2"})
		case "/component/getXnxqByRq":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": map[string]any{
					"rqxnxq": map[string]any{"xn": "2025-2026", "xq": "3", "xnxq": "2025-2026-3", "zc": 2},
				},
			})
		case "/Xiaoli/queryMonthList":
			if r.Header.Get("RoleCode") != "01" {
				http.Error(w, "missing RoleCode", http.StatusForbidden)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"monlist": []any{
					map[string]any{"yy": 2026, "mm": 4, "dayInMonth": 30, "ywrq": "2026年04月"},
					map[string]any{"yy": 2026, "mm": 5, "dayInMonth": 31, "ywrq": "2026年05月"},
				},
				"xlList": []any{
					map[string]any{"RQ": "2026-04-30", "ZC": 9},
					map[string]any{"RQ": "2026-05-01", "ZC": 9},
					map[string]any{"RQ": "2026-05-04", "ZC": 10},
				},
			})
		case "/cjgl/grcjcx/getgpa":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"HDXF": 42.5, "TGKC": 18, "GPA": 3.2, "ZYPM": 12, "ZYRS": 120,
				"PJXFJ_PM": 1, "PM": 9, "ZRS": 120,
			})
		case "/cjgl/grcjcx/grcjcx":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": map[string]any{
					"total": 1,
					"list": []any{
						map[string]any{"id": "g1", "rwid": "t1", "kcdm": "CS101", "kcmc": "数据结构", "xf": 3.5, "xscj": "92", "bkcx": "正考", "pm": 6, "zrs": 30},
					},
				},
			})
		case "/cjgl/cjzhtjcx/cjcx/getXs":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": []any{
					map[string]any{"xh": "U202500001", "pylx": "1", "nj": "2025", "xjid": "xj1", "fah": "fah1"},
				},
			})
		case "/cjgl/cjzhtjcx/cjcx/queryBxkqk":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": map[string]any{
					"yqmsxf": map[string]any{"YQMS": 30, "YQXF": 120},
					"ywcms":  15,
					"ywcxf":  60,
				},
			})
		case "/cjgl/cjzhtjcx/cjcx/queryMkyq":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"content": []any{
					map[string]any{
						"kzid":  "root-empty",
						"title": "无",
						"children": []any{
							map[string]any{"kzid": "m1", "title": "专业必修课", "yqxdxf": 40, "wc_xf": 20},
						},
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := byyt.NewClient(srv.URL, byyt.NewMemoryCookieProvider(map[string]string{"SESSION": "s"}), nil)
	ctx := context.Background()

	// 0. Terms expand partial upstream xqmc ("-2", "-3") into full readable Chinese labels
	terms, err := client.GetTerms(ctx)
	if err != nil {
		t.Fatalf("GetTerms: %v", err)
	}
	if len(terms) != 2 || terms[0].Name != "2025-2026 学年春季" || terms[1].Name != "2025-2026 学年夏季学期" {
		t.Fatalf("unexpected formatted terms: %+v", terms)
	}

	// 1. Summer semester detection separates teaching term from administrative term
	ac, err := client.GetAcademicContext(ctx, time.Date(2026, 7, 10, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("GetAcademicContext: %v", err)
	}
	if ac.AdministrativeTerm.Code != "2025-2026-2" || ac.TeachingTerm.Code != "2025-2026-3" || !ac.IsSummerSemester {
		t.Fatalf("unexpected summer academic context: %+v", ac)
	}

	// 2. Calendar strictly filters to requested month and aligns Mon=1..Sun=7
	cal, err := client.GetCalendarMonth(ctx, "2025-2026-2", 5)
	if err != nil {
		t.Fatalf("GetCalendarMonth: %v", err)
	}
	if cal.Year != 2026 || cal.DaysInMonth != 31 || len(cal.Dates) != 2 || cal.Dates[0].Date != "2026-05-01" || cal.Dates[0].Weekday != 5 {
		t.Fatalf("unexpected calendar alignment: %+v", cal)
	}

	// 3. Preserve BYYT credit/course totals and per-course rank, while omitting overall rank & GPA.
	summary, err := client.GetGradeSummary(ctx)
	if err != nil {
		t.Fatalf("GetGradeSummary: %v", err)
	}
	if summary.EarnedCredits != 42.5 || summary.PassedCourses != 18 || summary.FailedCourses != 0 {
		t.Fatalf("unexpected course totals: %+v", summary)
	}
	grades, err := client.GetGrades(ctx, "", "", "", 1, 20)
	if err != nil || len(grades.Items) != 1 || grades.Items[0].Score != "92" {
		t.Fatalf("expected a single course grade: %v", err)
	}
	if grades.Items[0].Rank == nil || *grades.Items[0].Rank != 6 || grades.Items[0].RankTotal == nil || *grades.Items[0].RankTotal != 30 {
		t.Fatalf("expected single-course rank 6/30, got rank=%v total=%v", grades.Items[0].Rank, grades.Items[0].RankTotal)
	}
	rawSummary, err := json.Marshal(summary)
	if err != nil {
		t.Fatal(err)
	}
	var summaryFields map[string]any
	if err := json.Unmarshal(rawSummary, &summaryFields); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"officialGpa", "officialRank", "rank", "rankTotal"} {
		if _, found := summaryFields[key]; found {
			t.Errorf("grade summary includes removed field %q", key)
		}
	}

	// 4. Progress flattens meaningless "无" root wrapper
	prog, err := client.GetProgress(ctx, "U202500001", "")
	if err != nil {
		t.Fatalf("GetProgress: %v", err)
	}
	// The optional category endpoint returns 404 in this fixture.
	if !prog.CategoriesUnavailable || prog.CompletedCredits == nil || *prog.CompletedCredits != 60 {
		t.Fatalf("category failure must preserve progress totals: %+v", prog)
	}
	if len(prog.Modules) != 1 || prog.Modules[0].Name != "专业必修课" {
		t.Fatalf("expected flattened module '专业必修课', got %+v", prog.Modules)
	}
}

func TestSelectionPreflightSemanticsNoRetryAndSingleFlight(t *testing.T) {
	var kxrwHits atomic.Int32
	var writeHits atomic.Int32
	var writeStatus atomic.Int32
	writeStatus.Store(http.StatusServiceUnavailable)
	var preflightCode atomic.Value
	preflightCode.Store("-9")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xsxk/queryXkdqXnxq":
			_ = json.NewEncoder(w).Encode(map[string]any{"p_xn": "2025-2026", "p_xq": "2", "p_xnxq": "2025-20262"})
		case "/Xsxk/queryKxrw":
			kxrwHits.Add(1)
			sfyx := "0"
			if writeStatus.Load() == http.StatusOK && writeHits.Load() >= 2 {
				sfyx = "1"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"kxrwList": map[string]any{
					"total": 1,
					"list": []any{
						map[string]any{
							"id": "act-1", "kcdm": "CS201", "kcmc": "操作系统",
							"xf": 4, "sksj": "周一 1-2节", "skdd": "逸夫楼302", "sfyx": sfyx,
						},
					},
				},
			})
		case "/Xsxk/cxmtctPd":
			code := preflightCode.Load().(string)
			_ = json.NewEncoder(w).Encode(map[string]any{"jg": code, "message": "preflight-" + code})
		case "/Xsxk/addGouwuche":
			writeHits.Add(1)
			if st := int(writeStatus.Load()); st != http.StatusOK {
				http.Error(w, "service unavailable", st)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"jg": "1"})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := byyt.NewClient(srv.URL, byyt.NewMemoryCookieProvider(map[string]string{"SESSION": "s"}), nil)
	ctx := context.Background()
	term := &domain.SelectionTermInfo{Year: "2025-2026", Semester: "2", CompactTerm: "2025-20262"}

	// 1. Short LRU cache coalesces repeated queryKxrw calls within TTL
	p1, err := client.QueryAvailableCourses(ctx, term, domain.SelectionQuery{MethodCode: "bx-b-b", Page: 1, PageSize: 20})
	if err != nil || len(p1.Items) != 1 || p1.Items[0].ScheduleTime != "周一 1-2节" || p1.Items[0].ScheduleLocation != "逸夫楼302" {
		t.Fatalf("unexpected course query: %+v err=%v", p1, err)
	}
	_, _ = client.QueryAvailableCourses(ctx, term, domain.SelectionQuery{MethodCode: "bx-b-b", Page: 1, PageSize: 20})
	if kxrwHits.Load() != 1 {
		t.Fatalf("expected 1 upstream hit due to short cache, got %d", kxrwHits.Load())
	}

	// 2. Preflight -9 (conflict) blocks write without calling addGouwuche
	preflightCode.Store("-9")
	resConflict, err := client.SelectCourse(ctx, term, "bx-b-b", "act-1")
	if err != nil || resConflict.Success || resConflict.Preflight == nil || resConflict.Preflight.Status != "conflict" {
		t.Fatalf("expected conflict block, got %+v err=%v", resConflict, err)
	}
	if writeHits.Load() != 0 {
		t.Fatalf("write must not run when preflight returns -9")
	}

	// 3. Preflight -1 (blocked) blocks write without calling addGouwuche
	preflightCode.Store("-1")
	resBlocked, err := client.AddToCart(ctx, term, "bx-b-b", "act-1")
	if err != nil || resBlocked.Success || resBlocked.Preflight == nil || resBlocked.Preflight.Status != "blocked" {
		t.Fatalf("expected -1 block, got %+v err=%v", resBlocked, err)
	}
	if writeHits.Load() != 0 {
		t.Fatalf("write must not run when preflight returns -1")
	}

	// 4. Preflight 1 allows write, and transient 503 NEVER auto-retries write
	preflightCode.Store("1")
	_, err = client.SelectCourse(ctx, term, "bx-b-b", "act-1")
	if !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable from 503 write, got %v", err)
	}
	if writeHits.Load() != 1 {
		t.Fatalf("write operation must NEVER auto-retry; expected 1 hit, got %d", writeHits.Load())
	}

	// 5. Successful selection immediately invalidates queryKxrw cache so IsSelected reflects updated state
	writeStatus.Store(http.StatusOK)
	resOK, err := client.SelectCourse(ctx, term, "bx-b-b", "act-1")
	if err != nil || !resOK.Success {
		t.Fatalf("expected SelectCourse success, got %+v err=%v", resOK, err)
	}
	p2, err := client.QueryAvailableCourses(ctx, term, domain.SelectionQuery{MethodCode: "bx-b-b", Page: 1, PageSize: 20})
	if err != nil || len(p2.Items) != 1 || !p2.Items[0].IsSelected {
		t.Fatalf("expected post-selection query to invalidate cache and show IsSelected=true, got %+v err=%v", p2, err)
	}
}
