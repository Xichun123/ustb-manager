package byyt

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"strconv"
	"time"

	"ustb-manager/core/domain"
)

// QueryAvailableCourses queries available courses with single-flight coalescing and 2s LRU cache against rate limits.
func (c *Client) QueryAvailableCourses(ctx context.Context, term *domain.SelectionTermInfo, q domain.SelectionQuery) (*domain.SelectionCoursePage, error) {
	filterTime := q.FreeWeekday != 0 || q.FreeStartPeriod != 0 || q.FreeEndPeriod != 0
	if filterTime && (q.FreeWeekday < 1 || q.FreeWeekday > 7 || q.FreeStartPeriod < 1 || q.FreeEndPeriod < q.FreeStartPeriod || q.FreeEndPeriod > maxPeriodNumber) {
		return nil, domain.ErrInvalidInput
	}
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 {
		q.PageSize = 50
	}
	if q.PageSize > defaultPageSizeCap {
		q.PageSize = defaultPageSizeCap
	}
	if q.Facing == "" {
		q.Facing = "0"
	}

	form := buildSelectionBaseForm(term, q.MethodCode, map[string]string{
		"p_gjz":    q.Keyword,
		"p_kc_gjz": q.Keyword,
		"p_xiaoqu": q.Campus,
		"p_kkyx":   q.College,
		"p_kclb":   q.Category,
		"p_sfmxzj": q.Facing,
		"pageNum":  strconv.Itoa(q.Page),
		"pageSize": strconv.Itoa(q.PageSize),
	})

	if filterTime {
		form.Set("p_kxsj_xqj", strconv.Itoa(q.FreeWeekday))
		form.Set("p_kxsj_ksjc", strconv.Itoa(q.FreeStartPeriod))
		form.Set("p_kxsj_jsjc", strconv.Itoa(q.FreeEndPeriod))
	}

	sum := sha256.Sum256([]byte(form.Encode()))
	sfKey := "queryKxrw:" + strconv.FormatUint(c.selectionRevision.Load(), 10) + ":" + hex.EncodeToString(sum[:12])

	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/Xsxk/queryKxrw",
		form:            form,
		singleFlightKey: sfKey,
		cacheTTL:        2 * time.Second,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}

	m := asMap(raw)
	kxrw := asMap(m["kxrwList"])
	if kxrw == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回可选课程列表"}
	}
	rows := asSlice(kxrw["list"])
	items := make([]domain.SelectionCourse, 0, len(rows))
	totalCredits := 0.0
	for _, row := range rows {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		course := parseSelectionCourse(rm, q.MethodCode)
		// A prior result and enrollment in this offering are independent.
		// Only queryKxrw has been verified to return the student's result here.
		if score := asString(rm["xscj"]); score != "" {
			course.PreviousScore = score
			// Unknown values must never hide a course as already passed.
			if n := asFloatPtr(score); n == nil || (*n >= 0 && *n <= 100) {
				course.PreviousPassed = parsePassedFlag(rm["sfjg"], score)
			}
		}
		totalCredits += course.Credits
		items = append(items, course)
	}
	total := len(items)
	if t := asIntPtr(kxrw["total"]); t != nil {
		total = *t
	}
	return &domain.SelectionCoursePage{
		Items:        items,
		Page:         q.Page,
		PageSize:     q.PageSize,
		Total:        total,
		TotalCredits: totalCredits,
		MethodCode:   q.MethodCode,
	}, nil
}

// QuerySelectedCourses lists already selected courses for the term (reusing revision-scoped /Xsxk/queryYxkc cache).
func (c *Client) QuerySelectedCourses(ctx context.Context, term *domain.SelectionTermInfo) (*domain.SelectionCoursePage, error) {
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	m, err := c.querySelectedRaw(ctx, term)
	if err != nil {
		return nil, err
	}
	rows := asSlice(m["yxkcList"])
	items := make([]domain.SelectionCourse, 0, len(rows))
	totalCredits := 0.0
	for _, row := range rows {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		course := parseSelectionCourse(rm, asString(rm["xkfsdm"]))
		course.IsSelected = true
		totalCredits += course.Credits
		items = append(items, course)
	}
	return &domain.SelectionCoursePage{
		Items:        items,
		Page:         1,
		PageSize:     len(items),
		Total:        len(items),
		TotalCredits: totalCredits,
		MethodCode:   "yixuan",
	}, nil
}

// QueryCart lists courses currently in the selection cart (always live, never stale-cached).
func (c *Client) QueryCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode string) (*domain.SelectionCoursePage, error) {
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/queryXkgwc",
		form:          buildSelectionBaseForm(term, methodCode, nil),
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回购物车列表"}
	}
	rawList, hasList := m["gwcList"]
	if !hasList || (rawList != nil && asSlice(rawList) == nil) {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统购物车格式异常"}
	}
	rows := asSlice(rawList)
	items := make([]domain.SelectionCourse, 0, len(rows))
	totalCredits := 0.0
	for _, row := range rows {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		course := parseSelectionCourse(rm, methodCode)
		totalCredits += course.Credits
		items = append(items, course)
	}
	return &domain.SelectionCoursePage{
		Items:        items,
		Page:         1,
		PageSize:     len(items),
		Total:        len(items),
		TotalCredits: totalCredits,
		MethodCode:   methodCode,
	}, nil
}

// QuerySelectionLogs lists historical selection operation logs.
func (c *Client) QuerySelectionLogs(ctx context.Context, term *domain.SelectionTermInfo) ([]domain.SelectionLogItem, error) {
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/queryXsxkrzList",
		form:          buildSelectionBaseForm(term, "", nil),
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	var rows []any
	if arr := asSlice(raw); arr != nil {
		rows = arr
	} else if m := asMap(raw); m != nil {
		rows = asSlice(m["list"])
	}
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回选课日志"}
	}
	out := make([]domain.SelectionLogItem, 0, len(rows))
	for _, row := range rows {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		out = append(out, domain.SelectionLogItem{
			CourseCode: firstNonEmpty(asString(rm["kcdm"]), asString(rm["KCDM"])),
			CourseName: firstNonEmpty(asString(rm["kcmc"]), asString(rm["KCMC"])),
			Action:     firstNonEmpty(asString(rm["czlx"]), asString(rm["xklx"]), asString(rm["cz"])),
			Time:       firstNonEmpty(asString(rm["czsj"]), asString(rm["xksj"]), asString(rm["sj"])),
			Operator:   firstNonEmpty(asString(rm["czr"]), asString(rm["czrxm"])),
			Remark:     firstNonEmpty(asString(rm["bz"]), asString(rm["jg"])),
		})
	}
	return out, nil
}
