package byyt_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync/atomic"
	"testing"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestFreeTimeQueryAndCache(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Xsxk/queryXkdqXnxq":
			fmt.Fprint(w, `{"p_xn":"2026-2027","p_xq":"1"}`)
		case "/Xsxk/queryYxkc":
			fmt.Fprint(w, `{"kbjclist":[{"XJ":13},{"XJ":"1"},{"XJ":13},{"XJ":2},{"XJ":0}]}`)
		case "/component/queryKkyx", "/component/queryKclb", "/component/queryXiaoqu", "/Xsxk/queryXkggZx":
			fmt.Fprint(w, `[]`)
		case "/Xsxk/queryKxrw":
			slot := r.FormValue("p_kxsj_xqj") + "/" + r.FormValue("p_kxsj_ksjc") + "/" + r.FormValue("p_kxsj_jsjc")
			if r.FormValue("p_kkyx") != "A" || r.FormValue("p_xkfsdm") != "M" || r.FormValue("pageNum") != "2" {
				t.Error("lost other filters")
			}
			if slot != "//" && slot != "1/1/2" && slot != "7/13/13" {
				t.Errorf("unexpected slot %s", slot)
			}
			calls.Add(1)
			fmt.Fprintf(w, `{"kxrwList":{"list":[{"kcmc":%q}],"total":1}}`, slot)
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := byyt.NewClient(srv.URL, nil, nil)
	ctx := context.Background()
	config, err := c.GetSelectionContext(ctx)
	if err != nil || !slices.Equal(config.PeriodNumbers, []int{1, 2, 13}) {
		t.Fatalf("filter options: %+v %v", config, err)
	}
	for _, tc := range []struct {
		day, start, end int
		want            string
	}{
		{0, 0, 0, "//"}, {1, 1, 2, "1/1/2"}, {7, 13, 13, "7/13/13"}, {0, 0, 0, "//"},
		{0, 1, 2, ""}, {1, 1, 0, ""}, {8, 1, 2, ""}, {3, 3, 2, ""}, {2, -1, 2, ""}, {3, 1, 99, ""},
	} {
		res, err := c.QueryAvailableCourses(ctx, &config.Term, domain.SelectionQuery{
			College: "A", MethodCode: "M", Page: 2, FreeWeekday: tc.day, FreeStartPeriod: tc.start, FreeEndPeriod: tc.end,
		})
		if tc.want == "" {
			if !errors.Is(err, domain.ErrInvalidInput) {
				t.Errorf("accepted incomplete/invalid range %+v", tc)
			}
		} else if err != nil || len(res.Items) != 1 || res.Items[0].CourseName != tc.want {
			t.Errorf("%+v: %+v %v", tc, res, err)
		}
	}
	if calls.Load() != 3 {
		t.Errorf("expected 3 distinct queries, got %d", calls.Load())
	}
}
