package byyt

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

func buildSelectionBaseForm(term *domain.SelectionTermInfo, methodCode string, overrides map[string]string) url.Values {
	form := url.Values{
		"cxsfmt":           {"1"},
		"p_pylx":           {"1"},
		"mxpylx":           {"1"},
		"p_sfgldjr":        {"0"},
		"p_sfredis":        {"0"},
		"p_sfsyxkgwc":      {"0"},
		"p_xktjz":          {""},
		"p_chaxunxh":       {""},
		"p_gjz":            {""},
		"p_skjs":           {""},
		"p_xn":             {""},
		"p_xq":             {""},
		"p_xnxq":           {""},
		"p_dqxn":           {""},
		"p_dqxq":           {""},
		"p_dqxnxq":         {""},
		"p_xkfsdm":         {methodCode},
		"p_xiaoqu":         {""},
		"p_kkyx":           {""},
		"p_kclb":           {""},
		"p_xkxs":           {""},
		"p_dyc":            {""},
		"p_kkxnxq":         {""},
		"p_id":             {""},
		"p_sfhlctkc":       {"0"},
		"p_sfhllrlkc":      {"0"},
		"p_kxsj_xqj":       {""},
		"p_kxsj_ksjc":      {""},
		"p_kxsj_jsjc":      {""},
		"p_kcdm_js":        {""},
		"p_kcdm_cxrw":      {""},
		"p_kcdm_cxrw_zckc": {""},
		"p_kc_gjz":         {""},
		"p_xzcxtjz_nj":     {""},
		"p_xzcxtjz_yx":     {""},
		"p_xzcxtjz_zy":     {""},
		"p_xzcxtjz_zyfx":   {""},
		"p_xzcxtjz_bj":     {""},
		"p_sfxsgwckb":      {"1"},
		"p_skyy":           {""},
		"p_sfmxzj":         {""},
		"p_chaxunxkfsdm":   {""},
	}
	if term != nil {
		form.Set("p_xn", term.Year)
		form.Set("p_xq", term.Semester)
		form.Set("p_xnxq", term.CompactTerm)
		form.Set("p_dqxn", term.CurrentYear)
		form.Set("p_dqxq", term.CurrentSemester)
		form.Set("p_dqxnxq", term.CurrentCompact)
	}
	for k, v := range overrides {
		form.Set(k, v)
	}
	return form
}

// GetSelectionTerm fetches the active course-selection term parameters from BYYT (cached 5m with single-flight).
func (c *Client) GetSelectionTerm(ctx context.Context) (*domain.SelectionTermInfo, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/Xsxk/queryXkdqXnxq",
		form:            buildSelectionBaseForm(nil, "", map[string]string{"cxsfmt": "0"}),
		singleFlightKey: "selection:term",
		cacheTTL:        5 * time.Minute,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回选课学期信息"}
	}
	year := asString(m["p_xn"])
	semester := asString(m["p_xq"])
	if year == "" && semester == "" {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回有效选课学期"}
	}
	compact := firstNonEmpty(asString(m["p_xnxq"]), year+semester)
	termCode := ""
	if year != "" && semester != "" {
		termCode = year + "-" + semester
	}
	return &domain.SelectionTermInfo{
		Year:            year,
		Semester:        semester,
		TermCode:        termCode,
		CompactTerm:     compact,
		CurrentYear:     asString(m["p_dqxn"]),
		CurrentSemester: asString(m["p_dqxq"]),
		CurrentCompact:  asString(m["p_dqxnxq"]),
	}, nil
}

// querySelectedRaw shares /Xsxk/queryYxkc between GetSelectionContext and QuerySelectedCourses
// with revision-scoped caching so selection writes immediately invalidate stale data.
func (c *Client) querySelectedRaw(ctx context.Context, term *domain.SelectionTermInfo) (map[string]any, error) {
	sfKey := fmt.Sprintf("selection:yxkc:%d:%s:%s", c.selectionRevision.Load(), term.Year, term.Semester)
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/Xsxk/queryYxkc",
		form:            buildSelectionBaseForm(term, "yixuan", nil),
		singleFlightKey: sfKey,
		cacheTTL:        15 * time.Second,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回已选课与选课配置"}
	}
	return m, nil
}

// GetSelectionContext returns dynamically configured selection methods, filters, and announcements.
func (c *Client) GetSelectionContext(ctx context.Context) (*domain.SelectionContext, error) {
	term, err := c.GetSelectionTerm(ctx)
	if err != nil {
		return nil, err
	}

	var (
		yxMap      map[string]any
		yxErr      error
		colleges   []domain.FilterOption
		colErr     error
		categories []domain.FilterOption
		catErr     error
		campuses   []domain.FilterOption
		campErr    error
		annRaw     any
		annErr     error
		wg         sync.WaitGroup
	)
	wg.Add(5)
	go func() {
		defer wg.Done()
		yxMap, yxErr = c.querySelectedRaw(ctx, term)
	}()
	go func() {
		defer wg.Done()
		colleges, colErr = c.fetchFilterOptions(ctx, "/component/queryKkyx", url.Values{"nodataqx": {"1"}}, nil, false, []string{"YXDM", "DM", "dm"}, []string{"YXMC", "MC", "mc"})
	}()
	go func() {
		defer wg.Done()
		categories, catErr = c.fetchFilterOptions(ctx, "/component/queryKclb", url.Values{"pylb": {"1"}}, nil, true, []string{"KCLBDM", "DM", "dm"}, []string{"KCLBMC", "MC", "mc"})
	}()
	go func() {
		defer wg.Done()
		campuses, campErr = c.fetchFilterOptions(ctx, "/component/queryXiaoqu", nil, url.Values{"pylx": {"3"}}, true, []string{"XQDM", "DM", "dm"}, []string{"XQMC", "MC", "mc"})
	}()
	go func() {
		defer wg.Done()
		annRaw, annErr = c.doJSON(ctx, requestOptions{
			method:          http.MethodPost,
			path:            "/Xsxk/queryXkggZx",
			form:            url.Values{"xn": {term.Year}, "xq": {term.Semester}},
			allowEmpty:      true,
			singleFlightKey: "selection:announcements:" + term.Year + ":" + term.Semester,
			cacheTTL:        2 * time.Minute,
			retryAttempts:   1,
		})
	}()
	wg.Wait()

	if yxErr != nil {
		return nil, yxErr
	}
	for _, subErr := range []error{colErr, catErr, campErr, annErr} {
		if errors.Is(subErr, domain.ErrSessionExpired) {
			return nil, subErr
		}
	}

	methods := make([]domain.SelectionMethod, 0)
	for _, item := range asSlice(yxMap["xkgzszList"]) {
		mm := asMap(item)
		if mm == nil {
			continue
		}
		code := asString(mm["xkfsdm"])
		if code == "" {
			continue
		}
		methods = append(methods, domain.SelectionMethod{
			Code:   code,
			Name:   asString(mm["xkfsmc"]),
			NameEN: asString(mm["xkfsmc_en"]),
			Mode:   asString(mm["xkms"]),
		})
	}

	announcements := make([]domain.SelectionAnnouncement, 0)
	if annErr == nil {
		var rows []any
		if arr := asSlice(annRaw); len(arr) > 0 {
			rows = arr
		} else if am := asMap(annRaw); am != nil {
			rows = asSlice(am["list"])
			if len(rows) == 0 {
				rows = asSlice(am["content"])
			}
		}
		for _, row := range rows {
			rm := asMap(row)
			if rm == nil {
				continue
			}
			announcements = append(announcements, domain.SelectionAnnouncement{
				Title:   firstNonEmpty(asString(rm["ggbt"]), asString(rm["bt"]), asString(rm["title"])),
				Content: stripHTMLToPlainText(firstNonEmpty(asString(rm["ggnr"]), asString(rm["nr"]), asString(rm["content"]))),
				Time:    firstNonEmpty(asString(rm["fbsj"]), asString(rm["fssj"])),
			})
		}
	}

	// The selection term can differ from the teaching term.
	periodNumbers := make([]int, 0)
	for _, raw := range asSlice(yxMap["kbjclist"]) {
		n, err := strconv.Atoi(asString(asMap(raw)["XJ"]))
		if err == nil && n > 0 && n <= maxPeriodNumber {
			periodNumbers = append(periodNumbers, n)
		}
	}
	if len(periodNumbers) == 0 && term.Year != "" && term.Semester != "" {
		periods, err := c.schedulePeriods(ctx, term.Year, term.Semester)
		if errors.Is(err, domain.ErrSessionExpired) {
			return nil, err
		}
		for _, p := range periods {
			periodNumbers = append(periodNumbers, p.Number)
		}
	}
	slices.Sort(periodNumbers)
	return &domain.SelectionContext{
		PeriodNumbers: slices.Compact(periodNumbers),
		Term:          *term,
		Methods:       methods,
		Colleges:      colleges,
		Categories:    categories,
		Campuses:      campuses,
		Announcements: announcements,
	}, nil
}

func (c *Client) fetchFilterOptions(ctx context.Context, path string, form url.Values, query url.Values, unwrap bool, codeKeys, nameKeys []string) ([]domain.FilterOption, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            path,
		form:            form,
		query:           query,
		unwrapContent:   unwrap,
		allowEmpty:      true,
		singleFlightKey: "selection:filter:" + path,
		cacheTTL:        30 * time.Minute,
		retryAttempts:   1,
	})
	if err != nil {
		return []domain.FilterOption{}, err
	}
	out := make([]domain.FilterOption, 0)
	for _, item := range asSlice(raw) {
		m := asMap(item)
		if m == nil {
			continue
		}
		code := pickFirstKey(m, codeKeys...)
		name := pickFirstKey(m, nameKeys...)
		if code != "" && name != "" {
			out = append(out, domain.FilterOption{Code: code, Name: name})
		}
	}
	return out, nil
}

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

// PreflightCourse executes mandatory /Xsxk/cxmtctPd conflict preflight check (never auto-retried).
// Strict return code semantics: "1" = clear, "-9" = conflict, "-1" = blocked.
func (c *Client) PreflightCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.PreflightResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/cxmtctPd",
		form:          buildSelectionBaseForm(term, methodCode, map[string]string{"p_id": actionID}),
		retryAttempts: 1, // strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return parsePreflight(raw), nil
}

func parsePreflight(raw any) *domain.PreflightResult {
	m := asMap(raw)
	if m == nil {
		return &domain.PreflightResult{Code: "", Status: "unknown", Allowed: false, Message: "预检返回格式异常，已拦截写操作"}
	}
	if content := asMap(m["content"]); content != nil {
		m = content
	}
	code := firstNonEmpty(asString(m["jg"]), asString(m["code"]))
	msg := firstNonEmpty(asString(m["message"]), asString(m["msg"]))
	switch code {
	case "1":
		if msg == "" {
			msg = "无时间冲突，可继续操作"
		}
		return &domain.PreflightResult{Code: "1", Status: "clear", Allowed: true, Message: msg}
	case "-9":
		if msg == "" {
			msg = "与已选课程存在时间冲突"
		}
		return &domain.PreflightResult{Code: "-9", Status: "conflict", Allowed: false, Message: msg}
	case "-1":
		if msg == "" {
			msg = "当前课程禁止选课操作"
		}
		return &domain.PreflightResult{Code: "-1", Status: "blocked", Allowed: false, Message: msg}
	default:
		if msg == "" {
			msg = "预检未通过，已停止操作"
		}
		return &domain.PreflightResult{Code: code, Status: "unknown", Allowed: false, Message: msg}
	}
}

// SelectCourse performs mandatory preflight check then submits a direct course selection (strictly no auto-retry).
func (c *Client) SelectCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	pf, err := c.PreflightCourse(ctx, term, methodCode, actionID)
	if err != nil {
		return nil, err
	}
	if !pf.Allowed || pf.Code != "1" {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     pf.Message,
			FailureType: pf.Status,
			Preflight:   pf,
		}, nil
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addGouwuche",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id":    actionID,
			"p_xktjz": "rwtjzyx",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, pf, "选课成功"), nil
}

// AddToCart performs mandatory preflight check then adds a course to the selection cart (strictly no auto-retry).
func (c *Client) AddToCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	pf, err := c.PreflightCourse(ctx, term, methodCode, actionID)
	if err != nil {
		return nil, err
	}
	if !pf.Allowed || pf.Code != "1" {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     pf.Message,
			FailureType: pf.Status,
			Preflight:   pf,
		}, nil
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addGouwuche",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id":    actionID,
			"p_xktjz": "rwtjzgwc",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, pf, "已加入选课购物车"), nil
}

// DropCourse drops a selected course (strictly no auto-retry).
func (c *Client) DropCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/tuike",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id": actionID,
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, nil, "退课成功"), nil
}

// RemoveFromCart removes course IDs from the cart (strictly no auto-retry).
func (c *Client) RemoveFromCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode string, actionIDs []string) (*domain.SelectionActionResult, error) {
	if len(actionIDs) == 0 {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	form := buildSelectionBaseForm(term, methodCode, nil)
	for _, id := range actionIDs {
		form.Add("p_ids[]", id)
	}
	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/delGouwuche",
		form:          form,
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, nil, "已从购物车移除"), nil
}

// SubmitCart enforces mandatory per-course /Xsxk/cxmtctPd preflight checks on the live cart
// before submitting all cart courses (strictly no auto-retry).
func (c *Client) SubmitCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode string) (*domain.SelectionActionResult, error) {
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	cart, err := c.QueryCart(ctx, term, methodCode)
	if err != nil {
		return nil, err
	}
	if len(cart.Items) == 0 {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     "购物车为空，无可提交课程",
			FailureType: "empty_cart",
		}, nil
	}

	var lastPreflight *domain.PreflightResult
	for _, item := range cart.Items {
		if strings.TrimSpace(item.ActionID) == "" {
			return &domain.SelectionActionResult{
				Success:     false,
				Message:     "购物车中存在缺少选课标识的课程，已中止提交",
				FailureType: "invalid_cart",
			}, nil
		}
		pf, pfErr := c.PreflightCourse(ctx, term, methodCode, item.ActionID)
		if pfErr != nil {
			return nil, pfErr
		}
		if !pf.Allowed || pf.Code != "1" {
			msg := pf.Message
			if item.CourseName != "" {
				msg = item.CourseName + "：" + msg
			}
			return &domain.SelectionActionResult{
				Success:     false,
				Message:     msg,
				FailureType: pf.Status,
				Preflight:   pf,
			}, nil
		}
		lastPreflight = pf
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addXuanke",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_xktjz": "gwctjzyx",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, lastPreflight, "已提交购物车"), nil
}

func (c *Client) parseWriteResult(raw any, pf *domain.PreflightResult, defaultOKMsg string) *domain.SelectionActionResult {
	m := asMap(raw)
	if content := asMap(m["content"]); content != nil {
		m = content
	}
	jg := asString(m["jg"])
	msg := firstNonEmpty(asString(m["message"]), asString(m["msg"]))
	if jg == "1" {
		if msg == "" {
			msg = defaultOKMsg
		}
		return &domain.SelectionActionResult{Success: true, Message: msg, Preflight: pf}
	}
	if msg == "" {
		msg = "操作未成功"
	}
	return &domain.SelectionActionResult{
		Success:     false,
		Message:     msg,
		FailureType: classifySelectionFailure(msg),
		Preflight:   pf,
	}
}

func classifySelectionFailure(msg string) string {
	switch {
	case strings.Contains(msg, "冲突"):
		return "conflict"
	case strings.Contains(msg, "已满") || strings.Contains(msg, "无余量") || strings.Contains(msg, "没有余量"):
		return "full"
	case strings.Contains(msg, "未开放") || strings.Contains(msg, "未开始") || strings.Contains(msg, "不在选课时间") || strings.Contains(msg, "暂停选课"):
		return "not_open"
	case strings.Contains(msg, "不面向") || strings.Contains(msg, "不符合") || strings.Contains(msg, "无选课权限") || strings.Contains(msg, "不允许"):
		return "not_eligible"
	case strings.Contains(msg, "已经选择") || strings.Contains(msg, "已经选过") || strings.Contains(msg, "已选") || strings.Contains(msg, "重复选课"):
		return "already_selected"
	default:
		return "unknown"
	}
}

func parseSelectionCourse(m map[string]any, fallbackMethod string) domain.SelectionCourse {
	courseID := firstNonEmpty(asString(m["id"]), asString(m["rwid"]), asString(m["kcrwid"]))
	selectionID := firstNonEmpty(asString(m["xk_id"]), asString(m["xkid"]), asString(m["gwcid"]))
	actionID := firstNonEmpty(courseID, selectionID)

	credits := 0.0
	if f := asFloatPtr(m["xf"]); f != nil {
		credits = *f
	}

	// Parse schedule time & location from sksj/skdd or pkjgmx (real BYYT course-level format).
	schedTime := firstNonEmpty(asString(m["sksj"]), asString(m["sksjdd"]))
	schedLoc := asString(m["skdd"])
	if schedTime == "" || schedLoc == "" {
		if pk := stripHTMLToPlainText(asString(m["pkjgmx"])); pk != "" {
			if schedTime == "" {
				schedTime = pk
			}
		}
	}

	lotteryRaw := asString(m["zqztdm"])
	lottery := lotteryRaw
	if lotteryRaw == "0" {
		lottery = "待抽签"
	} else if lotteryRaw == "1" {
		lottery = "已中签"
	}

	statusText := firstNonEmpty(asString(m["xkztmc"]), asString(m["xkzt"]))
	isSelected := asString(m["sfyx"]) == "1" || strings.Contains(statusText, "已选")

	return domain.SelectionCourse{
		CourseID:         courseID,
		SelectionID:      selectionID,
		ActionID:         actionID,
		CourseCode:       asString(m["kcdm"]),
		CourseName:       asString(m["kcmc"]),
		CourseNature:     firstNonEmpty(asString(m["kcxzmc"]), asString(m["kcxz"])),
		CourseCategory:   firstNonEmpty(asString(m["kclbmc"]), asString(m["kclb"])),
		Credits:          credits,
		MethodCode:       firstNonEmpty(asString(m["xkfsdm"]), fallbackMethod),
		College:          firstNonEmpty(asString(m["kkyxmc"]), asString(m["kkyx"])),
		Campus:           firstNonEmpty(asString(m["xqmc"]), asString(m["xiaoqu"])),
		Capacity:         firstIntPtr(m["zrl"], m["rl"]),
		SelectedCount:    firstIntPtr(m["yxrs"], m["zyxrs"]),
		Teacher:          firstNonEmpty(asString(m["dgjsmc"]), asString(m["rkjs"]), asString(m["jsmc"])),
		ScheduleTime:     schedTime,
		ScheduleLocation: schedLoc,
		SelectionStatus:  statusText,
		LotteryStatus:    lottery,
		IsSelected:       isSelected,
	}
}

func pickFirstKey(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if v := asString(m[k]); v != "" {
			return v
		}
	}
	return ""
}
