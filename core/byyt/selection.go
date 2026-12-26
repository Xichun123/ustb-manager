package byyt

import (
	"context"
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
