package byyt_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestScheduleKinds(t *testing.T) {
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != http.MethodPost || r.FormValue("xn") != "2026-2027" || r.FormValue("xq") != "2" {
			t.Error("expected a read query for the selected term")
		}
		switch r.URL.Path {
		case "/Xskbcx/queryBjkbcxList":
			if r.FormValue("bjkb") != "1" || r.FormValue("gwckb") != "0" {
				t.Error("missing recommendation filter")
			}
			fmt.Fprint(w, `[
				{"key":"xq1_jc1","ksjc":"1","jsjc":"2","kbxx":null,"sksj":"制图\r\n教师甲\r\n1-4,6-8周\r\n【主校区】制图室\r\n第1-2节","sksj_en":"Drawing\nStaff"},
				{"key":"xq1_jc1","ksjc":"1","jsjc":"2","sksj":"力学\n教师乙\n9-16周\n实验室"},
				{"key":"xq3_jc5","ksjc":5,"jsjc":6,"sksj":"专业英语1-12周"},
				{"key":"xq3_jc5","ksjc":5,"jsjc":6,"sksj":"专业英语1-12周"},
				{"kcmc":"设计实习","qsjsz":"17周"}]`)
		case "/Xskbcx/queryGwckbcxList":
			if r.FormValue("gwckb") != "1" || r.FormValue("sfxsgwc") != "1" {
				t.Error("missing cart filter")
			}
			fmt.Fprint(w, `[
				{"key":"xq2_jc1","ksjc":1,"jsjc":2,"kbxx":"摄影\n教师丙\n2-12周(双)\n艺术楼"},
				{"xqj":5,"ksjc":12,"jsjc":13,"kcmc":"晚课","qsjsz":"1-14周","skjs":"教师丁","cdmc":"报告厅"},
				{"key":"xq7_jc","ksjc":0,"jsjc":0,"sksj":"随堂实践1-18周"}]`)
		case "/component/queryKbjg":
			fmt.Fprint(w, `{"content":[{"xj":13,"kssj":"21:10","jssj":"21:55"}]}`)
		case "/component/queryRlZcSj":
			if r.FormValue("djz") != "6" {
				t.Error("missing teaching week")
			}
			fmt.Fprint(w, `{"content":[{"xqj":1,"rq":"2027-04-05"}]}`)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := byyt.NewClient(srv.URL, nil, nil)
	ctx := context.Background()
	get := func(kind domain.ScheduleKind, week *int) *domain.ScheduleResult {
		t.Helper()
		res, err := c.GetSchedule(ctx, "2026-2027", "2", week, kind)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	week := 6
	rec := get(domain.ScheduleRecommended, &week)
	if len(rec.Items) != 2 || len(rec.Unscheduled) != 1 || rec.Dates["1"] != "2027-04-05" {
		t.Fatalf("weekly recommendations: %+v", rec)
	}
	first, compact := rec.Items[0], rec.Items[1]
	if first.CourseName != "制图" || first.CourseNameEN != "Drawing" || first.Teacher != "教师甲" || first.Campus != "主校区" || first.Location != "制图室" || first.PeriodText != "第1-2节" {
		t.Fatalf("sksj fields: %+v", first)
	}
	if compact.Weekday != 3 || compact.StartPeriod != 5 || compact.EndPeriod != 6 || compact.WeekText != "1-12周" || compact.CourseName != "专业英语" {
		t.Fatalf("compact course: %+v", compact)
	}
	all := get(domain.ScheduleRecommended, nil)
	if len(all.Items) != 3 || all.Items[1].CourseName != "力学" || len(all.Dates) != 0 {
		t.Fatalf("term coverage: %+v", all)
	}
	cart := get(domain.ScheduleCart, &week)
	if len(cart.Items) != 2 || cart.Items[0].CourseName != "摄影" || cart.Items[1].EndPeriod != 13 || cart.Items[1].Location != "报告厅" || len(cart.Unscheduled) != 1 || cart.Unscheduled[0].CourseName != "随堂实践" {
		t.Fatalf("cart: %+v", cart)
	}
	before := requests.Load()
	if _, err := c.GetSchedule(ctx, "2026-2027", "2", nil, "unrecognized"); !errors.Is(err, domain.ErrInvalidInput) || requests.Load() != before {
		t.Fatalf("unexpected source must be rejected locally: %v", err)
	}
}

func TestRecommendedScheduleRequiresNumberedGridSlots(t *testing.T) {
	// The same compact course format occurs with and without a grid slot.
	// BYYT only places the numbered entry, even when both carry period bounds.
	const hidden = `{"key":"xq2_jc","ksjc":"3","jsjc":"4","sksj":"体育选修2-10周"}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xskbcx/queryBjkbcxList":
			if r.FormValue("xq") == "3" {
				fmt.Fprintf(w, "[%s]", hidden)
				return
			}
			fmt.Fprintf(w, `[%s,
				{"key":"xq2_jc3","ksjc":"3","jsjc":"4","sksj":"设计基础\n教师甲\n1-10周\n教室"},
				{"key":"xq4_jc7","ksjc":7,"jsjc":8,"sksj":"体育选修2-10周"},
				{"key":"xq4_jc","ksjc":7,"jsjc":8,"sksj":"工程实践1-10周"}]`, hidden)
		case "/component/queryKbjg", "/component/queryRlZcSj":
			fmt.Fprint(w, `{"content":[]}`)
		default:
			t.Errorf("unexpected query %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := byyt.NewClient(srv.URL, nil, nil)
	week := 6
	for _, filter := range []*int{nil, &week} {
		res, err := c.GetSchedule(context.Background(), "2025-2026", "2", filter, domain.ScheduleRecommended)
		if err != nil || len(res.Items) != 2 || len(res.Unscheduled) != 0 ||
			res.Items[0].CourseName != "设计基础" || res.Items[1].CourseName != "体育选修" || res.Items[1].Weekday != 4 {
			t.Fatalf("unexpected timetable for numbered slots: %+v %v", res, err)
		}
	}
	empty, err := c.GetSchedule(context.Background(), "2025-2026", "3", nil, domain.ScheduleRecommended)
	if err != nil || len(empty.Items) != 0 || len(empty.Unscheduled) != 0 {
		t.Fatalf("unplaced recommendations should yield an empty timetable: %+v %v", empty, err)
	}
}

func TestEmptyAndInvalidCartSchedules(t *testing.T) {
	for _, body := range []string{`[]`, `null`, `{"code":"403"}`, `[{"unused":true}]`} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/Xskbcx/queryGwckbcxList":
				fmt.Fprint(w, body)
			case "/component/queryKbjg":
				fmt.Fprint(w, `{"content":[]}`)
			default:
				t.Error("unexpected query")
			}
		}))
		result, err := byyt.NewClient(srv.URL, nil, nil).GetSchedule(context.Background(), "2026-2027", "1", nil, domain.ScheduleCart)
		srv.Close()
		if body == `[]` {
			if err != nil || result.Items == nil || len(result.Items) > 0 {
				t.Fatal("empty cart should be a valid empty list")
			}
		} else if err == nil {
			t.Fatal("an unusable response should not report an empty cart")
		}
	}
}
