package byyt

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

func (c *Client) progressStudent(ctx context.Context, studentID string) (map[string]any, error) {
	studentID = strings.TrimSpace(studentID)
	if studentID == "" {
		prof, err := c.GetProfile(ctx)
		if err != nil {
			return nil, err
		}
		studentID = prof.StudentID
	}

	xsRaw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/cjgl/cjzhtjcx/cjcx/getXs",
		jsonBody:        map[string]any{"xjidorxh": studentID, "pylx": "1"},
		unwrapContent:   true,
		singleFlightKey: "progress-student:" + studentID,
		cacheTTL:        30 * time.Minute,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	xsList := asSlice(xsRaw)
	if len(xsList) == 0 {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "未能获取培养方案学籍信息"}
	}
	xs := asMap(xsList[0])
	if xs == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "培养方案学籍信息格式异常"}
	}

	// Return a fresh map copy so callers (e.g. GetProgress adding jzxnxq) never mutate cached data.
	return map[string]any{
		"xh":     firstNonEmpty(asString(xs["xh"]), studentID),
		"pylx":   firstNonEmpty(asString(xs["pylx"]), "1"),
		"nj":     xs["nj"],
		"xjid":   firstNonEmpty(asString(xs["xjid"]), asString(xs["id"])),
		"zyfxdm": xs["zyfxdm"],
		"fah":    xs["fah"],
	}, nil
}

// GetProgress loads the summary and the two independent ways to group courses.
func (c *Client) GetProgress(ctx context.Context, studentID, cutoffTerm string) (*domain.ProgressSnapshot, error) {
	student, err := c.progressStudent(ctx, studentID)
	if err != nil {
		return nil, err
	}
	reqBody := make(map[string]any, len(student)+1)
	for k, v := range student {
		reqBody[k] = v
	}
	year, semester := SplitTermCode(cutoffTerm)
	reqBody["jzxnxq"] = ""
	if year != "" && semester != "" {
		reqBody["jzxnxq"] = year + semester
	}

	var (
		statusRaw   any
		statusErr   error
		categories  []domain.CreditCategory
		categoryErr error
		wg          sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		statusRaw, statusErr = c.doJSON(ctx, requestOptions{
			method:        http.MethodPost,
			path:          "/cjgl/cjzhtjcx/cjcx/queryBxkqk",
			jsonBody:      reqBody,
			unwrapContent: true,
			retryAttempts: 2,
		})
	}()
	go func() {
		defer wg.Done()
		categories, categoryErr = c.progressCategories(ctx, student)
	}()
	wg.Wait()

	if statusErr != nil {
		return nil, statusErr
	}
	if errors.Is(categoryErr, domain.ErrSessionExpired) {
		return nil, categoryErr
	}
	status := asMap(statusRaw)
	if status == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回培养方案进度"}
	}
	reqs := asMap(status["yqmsxf"])

	rawModules := asSlice(status["kzList"])
	if len(rawModules) == 0 {
		rawModules = asSlice(status["treeList"])
	}
	if len(rawModules) == 0 {
		rawModules = asSlice(status["list"])
	}
	// BYYT serves the training-plan module tree on the dedicated read-only /queryMkyq endpoint.
	if len(rawModules) == 0 {
		rawModules, err = c.progressModules(ctx, student)
		if errors.Is(err, domain.ErrSessionExpired) {
			return nil, err
		}
	}
	modules := make([]domain.ProgressModule, 0)
	for _, item := range rawModules {
		if mm := asMap(item); mm != nil {
			mod := normalizeProgressModule(mm)
			modules = append(modules, flattenRootModule(mod)...)
		}
	}

	reqCourses := firstIntPtr(reqs["YQMS"], status["yqms"])
	doneCourses := asIntPtr(status["ywcms"])
	remCourses := asIntPtr(status["wwcms"])
	reqCredits := asFloatPtr(reqs["YQXF"])
	if reqCredits == nil {
		reqCredits = asFloatPtr(status["yqxf"])
	}
	doneCredits := asFloatPtr(status["ywcxf"])
	remCredits := asFloatPtr(status["wwcxf"])

	// Some USTB training plans leave /queryBxkqk unconfigured and return all zeros even when
	// /queryXflbyq1 carries real per-category credit progress. Clear bogus zeros so UI can fall back honestly.
	isZeroInt := func(p *int) bool { return p == nil || *p <= 0 }
	isZeroFloat := func(p *float64) bool { return p == nil || *p <= 0 }
	hasCategoryCredits := false
	for _, cat := range categories {
		if (cat.RequiredCredits != nil && *cat.RequiredCredits > 0) || (cat.CompletedCredits != nil && *cat.CompletedCredits > 0) {
			hasCategoryCredits = true
			break
		}
	}
	if hasCategoryCredits &&
		isZeroInt(reqCourses) && isZeroInt(doneCourses) && isZeroInt(remCourses) &&
		isZeroFloat(reqCredits) && isZeroFloat(doneCredits) && isZeroFloat(remCredits) {
		reqCourses, doneCourses, remCourses = nil, nil, nil
		reqCredits, doneCredits, remCredits = nil, nil, nil
	}

	return &domain.ProgressSnapshot{
		CutoffTerm:            cutoffTerm,
		RequiredCourses:       reqCourses,
		CompletedCourses:      doneCourses,
		RemainingCourses:      remCourses,
		RequiredCredits:       reqCredits,
		CompletedCredits:      doneCredits,
		RemainingCredits:      remCredits,
		Modules:               modules,
		Categories:            categories,
		CategoriesUnavailable: categoryErr != nil,
	}, nil
}

func normalizeProgressModule(m map[string]any) domain.ProgressModule {
	children := make([]domain.ProgressModule, 0)
	for _, ch := range asSlice(m["children"]) {
		if cm := asMap(ch); cm != nil {
			child := normalizeProgressModule(cm)
			children = append(children, flattenRootModule(child)...)
		}
	}
	return domain.ProgressModule{
		ID:               asString(m["kzid"]),
		ParentID:         asString(m["fkzid"]),
		Name:             firstNonEmpty(asString(m["title"]), asString(m["kzmc"])),
		ModuleType:       asString(m["kzlx"]),
		RequiredCourses:  asIntPtr(m["yqxdms"]),
		CompletedCourses: asIntPtr(m["wc_ms"]),
		RequiredCredits:  asFloatPtr(m["yqxdxf"]),
		CompletedCredits: asFloatPtr(m["wc_xf"]),
		Passed:           asBoolFlagPtr(m["sftg"]),
		IsRequired:       asBoolFlagPtr(m["sfbx"]),
		Remark:           asString(m["bz"]),
		Children:         children,
	}
}

// flattenRootModule removes meaningless "无" wrapper root groups while preserving their real child modules.
func flattenRootModule(m domain.ProgressModule) []domain.ProgressModule {
	name := strings.TrimSpace(m.Name)
	if (name == "" || name == "无") && len(m.Children) > 0 {
		return m.Children
	}
	if name == "" || name == "无" {
		return nil
	}
	return []domain.ProgressModule{m}
}

// GetWarnings fetches read-only academic warnings for the requested or current warning term.
func (c *Client) GetWarnings(ctx context.Context, term string) (*domain.AcademicWarning, error) {
	year, semester := SplitTermCode(term)
	if year == "" || semester == "" {
		curRaw, err := c.doJSON(ctx, requestOptions{
			method:          http.MethodPost,
			path:            "/xjgl/xyyj/queryXnxq",
			singleFlightKey: "warnings:current-term",
			cacheTTL:        10 * time.Minute,
			retryAttempts:   2,
		})
		if err != nil {
			return nil, err
		}
		cm := asMap(curRaw)
		if cm == nil {
			return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回学业警示学期"}
		}
		year = asString(cm["XN"])
		semester = asString(cm["XQ"])
		if year != "" && semester != "" {
			term = year + "-" + semester
		}
	}
	form := url.Values{
		"xn": {year},
		"xq": {semester},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/xjgl/xyyj/queryxsXxcj_xs",
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回学业警示数据"}
	}

	parseWarningList := func(v any) []domain.WarningCourse {
		out := make([]domain.WarningCourse, 0)
		for _, item := range asSlice(v) {
			wm := asMap(item)
			if wm == nil {
				continue
			}
			out = append(out, domain.WarningCourse{
				CourseCode:     asString(wm["kcdm"]),
				CourseName:     asString(wm["kcmc"]),
				Credits:        asFloatPtr(wm["xf"]),
				Term:           asString(wm["xnxqmc"]),
				Score:          asString(wm["zzzscj"]),
				CourseCategory: asString(wm["kclbmc"]),
				CourseNature:   asString(wm["kcxzmc"]),
				ExamAttempt:    asString(wm["bkcxbj"]),
			})
		}
		return out
	}

	published, warning := asBoolFlagPtr(m["sffb"]), asBoolFlagPtr(m["sfyyj"])
	result := &domain.AcademicWarning{
		Term:            term,
		Status:          "unavailable",
		HasWarning:      warning != nil && *warning,
		IsPublished:     published != nil && *published,
		IsAcknowledged:  asString(m["sfyhd"]) == "1",
		AcknowledgedAt:  asString(m["hdsj"]),
		CountedCredits:  asFloatPtr(m["xf_count"]),
		EarnedCourses:   parseWarningList(m["data_yhd"]),
		UnearnedCourses: parseWarningList(m["data_whd"]),
	}
	switch {
	case published != nil && !*published:
		result.Status = "unpublished"
	case result.IsPublished && result.HasWarning:
		result.Status = "warning"
	case result.IsPublished && warning != nil && (result.CountedCredits != nil || len(result.EarnedCourses)+len(result.UnearnedCourses) > 0):
		result.Status = "normal"
	}
	return result, nil
}
