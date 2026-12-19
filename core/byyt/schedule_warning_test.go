package byyt_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestTermPeriodsAndCoursesWithoutSlots(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/component/queryKbjg":
			if r.FormValue("xn") != "2026-2027" {
				t.Error("missing year")
			}
			if r.FormValue("xq") == "2" {
				http.NotFound(w, r)
				return
			}
			fmt.Fprint(w, `{"content":[{"xj":"13","kssj":"21:10","jssj":"21:55"},{"xj":1},{"xj":13},{"xj":"bad"}]}`)
		case "/Xskbcx/queryXskbcxList":
			fmt.Fprint(w, `[
				{"key":"xq1_jc13","ksjc":"13","jsjc":13,"kbxx":"夜间观测\n教师\n1-6周\n天文台"},
				{"key":"xq5_jc12","ksjc":12,"jsjc":13,"kbxx":"实验课\n教师\n7-8周"},
				{"kcmc":"自主实践","qsjsz":"3-8周","kbxx":"自主实践 3-8周"},
				{"kcmc":"自主实践","qsjsz":"3-8周"},{"kcmc":"课程设计"},{}]`)
		case "/component/queryRlZcSj":
			fmt.Fprint(w, `{"content":[]}`)
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := byyt.NewClient(srv.URL, nil, nil)
	week := 2
	res, err := c.GetSchedule(context.Background(), "2026-2027", "1", &week, domain.SchedulePersonal)
	if err != nil || len(res.Periods) != 2 || res.Periods[1].Number != 13 || res.Periods[1].End != "21:55" || len(res.Items) != 1 || res.Items[0].StartPeriod != 13 {
		t.Fatalf("weekly grid: %+v %v", res, err)
	}
	if len(res.Unscheduled) != 2 || res.Unscheduled[0].CourseName != "自主实践" || res.Unscheduled[0].Weekday != 0 || res.Unscheduled[0].WeekText != "3-8周" {
		t.Fatalf("term courses: %+v", res.Unscheduled)
	}
	all, err := c.GetSchedule(context.Background(), "2026-2027", "2", nil, domain.SchedulePersonal)
	if err != nil || len(all.Items) != 2 || len(all.Periods) != 0 || all.Items[1].EndPeriod != 13 || len(all.Unscheduled) != 2 {
		t.Fatalf("fallback without period metadata: %+v %v", all, err)
	}
}

func TestWarningRequiresPublishedEvidence(t *testing.T) {
	for _, tc := range []struct{ body, want string }{
		{`{}`, "unavailable"}, {`{"sfyyj":"0"}`, "unavailable"},
		{`{"sffb":"0","sfyyj":"0"}`, "unpublished"},
		{`{"sffb":"1","sfyyj":"0","data_yhd":[]}`, "unavailable"},
		{`{"sffb":1,"xf_count":5}`, "unavailable"},
		{`{"sffb":1,"sfyyj":"1"}`, "warning"},
		{`{"sffb":1,"sfyyj":0,"xf_count":0}`, "normal"},
		{`{"sffb":"1","sfyyj":false,"data_yhd":[{"kcmc":"课程"}]}`, "normal"},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/xjgl/xyyj/queryxsXxcj_xs" {
				t.Error("unexpected operation")
			}
			fmt.Fprint(w, tc.body)
		}))
		res, err := byyt.NewClient(srv.URL, nil, nil).GetWarnings(context.Background(), "2026-2027-1")
		srv.Close()
		if err != nil || res.Status != tc.want {
			t.Errorf("%s: got %+v %v, want %s", tc.body, res, err, tc.want)
		}
	}
}
