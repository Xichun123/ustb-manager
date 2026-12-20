package byyt

import (
	"context"
	"net/http"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

const progressPageSize = 20

func (c *Client) progressModules(ctx context.Context, student map[string]any) ([]any, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost, path: "/cjgl/cjzhtjcx/cjcx/queryMkyq",
		jsonBody: map[string]any{
			"xjid": student["xjid"], "zyfxdm": student["zyfxdm"], "fah": student["fah"], "pylx": student["pylx"],
		},
		unwrapContent: true, retryAttempts: 2,
		singleFlightKey: "progress-modules:" + asString(student["xjid"]) + ":" + asString(student["fah"]),
		cacheTTL:        time.Minute,
	})
	return asSlice(raw), err
}

func (c *Client) progressCategories(ctx context.Context, student map[string]any) ([]domain.CreditCategory, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost, path: "/cjgl/cjzhtjcx/cjcx/queryXflbyq1",
		jsonBody: map[string]any{
			"current": 1, "pageSize": progressPageSize, "sffx": "0", "nj": student["nj"],
			"xjid": student["xjid"], "zyfxdm": student["zyfxdm"], "fah": student["fah"], "pylx": student["pylx"],
		},
		retryAttempts: 1,
	})
	if err != nil {
		return nil, err
	}
	// Only retain category requirements. The sibling xflbyqkc array contains full grade records.
	rows := asSlice(asMap(raw)["xflbyq"])
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回学分类别"}
	}
	out := make([]domain.CreditCategory, 0, len(rows))
	for _, item := range rows {
		m := asMap(item)
		code, name := asString(m["kclbdm"]), asString(m["kclbmc"])
		if code == "" || name == "" {
			continue
		}
		out = append(out, domain.CreditCategory{
			Code: code, Name: name, Nature: asString(m["kcxzmc"]),
			RequiredCredits: asFloatPtr(m["yqwcxf"]), CompletedCredits: asFloatPtr(m["ywcxf"]),
		})
	}
	return out, nil
}

func findModule(nodes []any, id string) map[string]any {
	for _, item := range nodes {
		m := asMap(item)
		if asString(m["kzid"]) == id {
			return m
		}
		if child := findModule(asSlice(m["children"]), id); child != nil {
			return child
		}
	}
	return nil
}

// GetProgressCourses derives student and plan identifiers from this session only.
func (c *Client) GetProgressCourses(ctx context.Context, studentID string, q domain.ProgressCourseQuery) (*domain.ProgressCoursePage, error) {
	if strings.TrimSpace(q.ID) == "" || len(q.ID) > 256 || q.Page < 1 ||
		(q.Kind != "module" && q.Kind != "category") || (q.Kind == "category" && q.Page != 1) {
		return nil, domain.ErrInvalidInput
	}
	student, err := c.progressStudent(ctx, studentID)
	if err != nil {
		return nil, err
	}
	var rows []any
	var total *int
	if q.Kind == "module" {
		modules, err := c.progressModules(ctx, student)
		if err != nil {
			return nil, err
		}
		m := findModule(modules, q.ID)
		if m == nil {
			return nil, domain.ErrInvalidInput
		}
		raw, err := c.doJSON(ctx, requestOptions{
			method: http.MethodPost, path: "/cjgl/cjzhtjcx/cjcx/queryFaKzkc",
			jsonBody: map[string]any{
				"current": q.Page, "pageSize": progressPageSize, "xn": nil, "xq": nil, "yxdm": nil,
				"kzid": m["kzid"], "kzlx": m["kzlx"], "kcxzdm": m["kcxzdm"], "kclbdm": m["kclbdm"],
				"kzmc": firstNonEmpty(asString(m["title"]), asString(m["kzmc"])), "kcmc": "", "orderby": nil, "sxjx": nil,
				"xjid": student["xjid"], "nj": student["nj"], "pylx": student["pylx"], "fah": student["fah"], "zyfxdm": student["zyfxdm"],
			},
			unwrapContent: true, retryAttempts: 2,
		})
		if err != nil {
			return nil, err
		}
		rows = asSlice(asMap(raw)["list"])
		total = asIntPtr(asMap(raw)["total"])
	} else {
		raw, err := c.doJSON(ctx, requestOptions{
			method: http.MethodPost, path: "/cjgl/cjzhtjcx/cjcx/querykcxqlist",
			jsonBody: map[string]any{
				"xh": student["xh"], "kclbdm": q.ID, "fah": student["fah"], "sffx": "0", "pylx": student["pylx"],
			}, retryAttempts: 2,
		})
		if err != nil {
			return nil, err
		}
		rows = asSlice(raw)
	}
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回课程列表"}
	}
	result := &domain.ProgressCoursePage{Items: make([]domain.ProgressCourse, 0, len(rows)), Page: q.Page, PageSize: progressPageSize, Total: len(rows)}
	if total != nil {
		result.Total = *total
	}
	for _, row := range rows {
		m := asMap(row)
		name := asString(m["kcmc"])
		if name == "" {
			continue
		}
		flag := m["sfjhnkc"]
		switch asString(flag) {
		case "是":
			flag = true
		case "否":
			flag = false
		}
		term := firstNonEmpty(asString(m["xnxqmc"]), asString(m["xnxq"]), asString(m["kkxnxq"]))
		if y, s := SplitTermCode(term); len(y) == 9 && (s == "1" || s == "2" || s == "3") {
			term = FormatTermLabel(y, s)
		}
		earned, status := parseProgressCourseEarned(m)
		result.Items = append(result.Items, domain.ProgressCourse{
			Name: name, Code: asString(m["kcdm"]), Credits: asFloatPtr(m["xf"]), Term: term,
			Category: asString(m["kclb"]), InPlan: asBoolFlagPtr(flag),
			Earned: earned, Status: status,
		})
	}
	return result, nil
}

// parseProgressCourseEarned derives credit completion state without exposing raw score text.
func parseProgressCourseEarned(m map[string]any) (*bool, string) {
	hasSignal := false
	for _, key := range []string{"cj", "zzcj", "xscj", "zpcj", "sftg", "sfjg", "sfwc"} {
		if _, ok := m[key]; ok {
			hasSignal = true
			break
		}
	}
	if !hasSignal {
		return nil, ""
	}
	score := firstNonEmpty(asString(m["cj"]), asString(m["zzcj"]), asString(m["xscj"]), asString(m["zpcj"]))
	if p := asBoolFlagPtr(m["sftg"]); p != nil {
		if *p {
			t := true
			return &t, "earned"
		}
		f := false
		if score != "" {
			if passed := parsePassedFlag(m["sfjg"], score); passed != nil && !*passed {
				return &f, "failed"
			}
		}
		return &f, "unearned"
	}
	if p := asBoolFlagPtr(m["sfwc"]); p != nil {
		if *p {
			t := true
			return &t, "earned"
		}
		f := false
		if score != "" {
			if passed := parsePassedFlag(m["sfjg"], score); passed != nil && !*passed {
				return &f, "failed"
			}
		}
		return &f, "unearned"
	}
	if score == "" {
		f := false
		return &f, "unearned"
	}
	if passed := parsePassedFlag(m["sfjg"], score); passed != nil {
		if *passed {
			t := true
			return &t, "earned"
		}
		f := false
		return &f, "failed"
	}
	if valid := asBoolFlagPtr(m["sfyxkc"]); valid != nil && *valid {
		t := true
		return &t, "earned"
	}
	return nil, ""
}
