package byyt_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestReselectedCourseMovesToSelectedImmediately(t *testing.T) {
	var checks, writes atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xsxk/queryKxrw":
			fmt.Fprintf(w, `{"kxrwList":{"list":[{"id":"A","kcdm":"P1","xscj":"合格","sfyx":%d}]}}`, writes.Load())
		case "/Xsxk/cxmtctPd":
			checks.Add(1)
			fmt.Fprint(w, `{"jg":"1"}`)
		case "/Xsxk/addGouwuche":
			if checks.Load() != 1 || r.FormValue("p_id") != "A" {
				t.Error("unexpected selection or missing preflight")
			}
			writes.Add(1)
			fmt.Fprint(w, `{"jg":"1"}`)
		default:
			t.Errorf("unexpected request %q", r.URL.Path)
		}
	}))
	defer srv.Close()
	client := byyt.NewClient(srv.URL, nil, nil)
	ctx, term := context.Background(), &domain.SelectionTermInfo{}
	query := func(selected bool) {
		t.Helper()
		page, err := client.QueryAvailableCourses(ctx, term, domain.SelectionQuery{MethodCode: "M"})
		if err != nil || len(page.Items) != 1 || page.Items[0].IsSelected != selected || page.Items[0].PreviousScore != "合格" {
			t.Fatalf("expected fresh selection state %v with prior result intact", selected)
		}
	}
	query(false)
	res, err := client.SelectCourse(ctx, term, "M", "A")
	if err != nil || !res.Success || writes.Load() != 1 || checks.Load() != 1 {
		t.Fatal("expected a single successful mock selection after preflight")
	}
	query(true)
}

func TestAvailableCoursesPreserveSelectionAndPriorResults(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/Xsxk/queryKxrw" {
			t.Errorf("unexpected request %q", r.URL.Path)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		fmt.Fprint(w, `{"kxrwList":{"total":10,"list":[
			{"kcdm":"P1","kcmc":"实践Ⅰ","xf":0,"xscj":" 合格 ","xuesheng":"private-example"},
			{"kcdm":"P2","kcmc":"实践Ⅱ","xkzt":"已选","xscj":82.5},
			{"kcdm":"P3","xscj":0},{"kcdm":"P4","xscj":"待定"},
			{"kcdm":"P5","xscj":"  ","sfjg":"1"},{"kcdm":"P6","xscj":null,"sfyx":"1"},
			{"kcdm":"P7","xscj":"不合格"},{"kcdm":"P8","xscj":"60"},
			{"kcdm":"P9","xscj":"80","sfjg":"0"},{"kcdm":"P10","xscj":"999"}
		]}}`)
	}))
	defer srv.Close()
	client := byyt.NewClient(srv.URL, nil, nil)
	page, err := client.QueryAvailableCourses(context.Background(), &domain.SelectionTermInfo{}, domain.SelectionQuery{MethodCode: "M"})
	if err != nil || page.Total != 10 || len(page.Items) != 10 {
		t.Fatalf("unexpected result: %+v, %v", page, err)
	}
	for i, want := range []struct {
		score, passed string
		selected      bool
	}{
		{"合格", "true", false}, {"82.5", "true", true}, {"0", "false", false}, {"待定", "", false},
		{"", "", false}, {"", "", true}, {"不合格", "false", false}, {"60", "true", false},
		{"80", "false", false}, {"999", "", false},
	} {
		course := page.Items[i]
		data, err := json.Marshal(course)
		if err != nil || strings.Contains(string(data), "private-example") {
			t.Fatalf("unsafe selection record %d", i)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(data, &fields); err != nil {
			t.Fatal(err)
		}
		if strings.Trim(string(fields["previousScore"]), `"`) != want.score || string(fields["previousPassed"]) != want.passed || course.IsSelected != want.selected {
			t.Errorf("%s: incorrect result or selection status", course.CourseCode)
		}
	}
}
