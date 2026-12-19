package byyt_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

func TestProgressCourseDetails(t *testing.T) {
	const prefix = "/cjgl/cjzhtjcx/cjcx/"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if r.Method != http.MethodPost || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("expected JSON POST")
		}
		if r.URL.Path != prefix+"getXs" && body["fah"] != "plan" {
			t.Error("missing plan")
		}
		switch r.URL.Path {
		case prefix + "getXs":
			if body["xjidorxh"] != "student" {
				t.Error("missing session student")
			}
			fmt.Fprint(w, `{"content":[{"xh":"student","pylx":"1","xjid":"record","fah":"plan","nj":"2026"}]}`)
		case prefix + "queryBxkqk":
			fmt.Fprint(w, `{"content":{"ywcxf":8}}`)
		case prefix + "queryMkyq":
			fmt.Fprint(w, `{"content":[{"title":"无","children":[{"kzid":"A","title":"工程","kzlx":"0","kcxzdm":"N"}]}]}`)
		case prefix + "queryXflbyq1":
			if body["xjid"] != "record" || body["sffx"] != "0" {
				t.Error("wrong category scope")
			}
			fmt.Fprint(w, `{"xflbyqkc":[{"cj":"private-example"}],"xflbyq":[{"kclbdm":"C","kclbmc":"实践","kcxzmc":"必修","yqwcxf":10,"ywcxf":8}]}`)
		case prefix + "queryFaKzkc":
			if body["xjid"] != "record" || body["kzid"] != "A" || body["kzmc"] != "工程" || body["kzlx"] != "0" || body["kcxzdm"] != "N" || body["current"] != float64(2) || body["pageSize"] != float64(20) {
				t.Error("module filter or page lost")
			}
			fmt.Fprint(w, `{"content":{"total":21,"list":[{"kcdm":"T","kcmc":"综合训练","xf":"2.5","xnxq":"2025-20262","xscj":"private-example"}]}}`)
		case prefix + "querykcxqlist":
			if body["xh"] != "student" || body["kclbdm"] != "C" || body["sffx"] != "0" {
				t.Error("wrong category filter")
			}
			fmt.Fprint(w, `[{"kcmc":"课一","sfjhnkc":"是"},{"kcmc":"课二","sfjhnkc":"否"},{"kcmc":"课三"}]`)
		default:
			t.Errorf("unexpected operation %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c := byyt.NewClient(srv.URL, nil, nil)
	ctx := context.Background()
	p, err := c.GetProgress(ctx, "student", "")
	if err != nil || p.CategoriesUnavailable || len(p.Categories) != 1 || p.Categories[0].Code != "C" || *p.Categories[0].CompletedCredits != 8 || p.Modules[0].ID != "A" {
		t.Fatalf("progress %+v %v", p, err)
	}
	mod, err := c.GetProgressCourses(ctx, "student", domain.ProgressCourseQuery{Kind: "module", ID: "A", Page: 2})
	if err != nil || mod.Total != 21 || mod.Page != 2 || len(mod.Items) != 1 || mod.Items[0].Term != "2025-2026 学年春季" || mod.Items[0].InPlan != nil || *mod.Items[0].Credits != 2.5 {
		t.Fatalf("module %+v %v", mod, err)
	}
	cat, err := c.GetProgressCourses(ctx, "student", domain.ProgressCourseQuery{Kind: "category", ID: "C", Page: 1})
	if err != nil || len(cat.Items) != 3 || !*cat.Items[0].InPlan || *cat.Items[1].InPlan || cat.Items[2].InPlan != nil {
		t.Fatalf("category %+v %v", cat, err)
	}
	raw, _ := json.Marshal([]any{p, mod, cat})
	if strings.Contains(string(raw), "private-example") || strings.Contains(string(raw), "student") {
		t.Error("unexpected upstream fields in public result")
	}
	for _, q := range []domain.ProgressCourseQuery{{Kind: "module", ID: "other", Page: 1}, {Kind: "category", ID: "C", Page: 2}, {Kind: "module", ID: "A"}, {Kind: "other", ID: "C", Page: 1}} {
		if _, err := c.GetProgressCourses(ctx, "student", q); !errors.Is(err, domain.ErrInvalidInput) {
			t.Errorf("accepted invalid query %+v", q)
		}
	}
}
