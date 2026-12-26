package byyt

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

// GetGrades queries paginated grade records (with user pageSize capped at defaultPageSizeCap).
func (c *Client) GetGrades(ctx context.Context, year, semester, keyword string, page, pageSize int) (*domain.GradePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > defaultPageSizeCap {
		pageSize = defaultPageSizeCap
	}
	return c.getGrades(ctx, year, semester, keyword, page, pageSize, 15*time.Second)
}

func (c *Client) getGrades(ctx context.Context, year, semester, keyword string, page, pageSize int, cacheTTL time.Duration) (*domain.GradePage, error) {
	var xnVal, xqVal, kcmcVal any
	if strings.TrimSpace(year) != "" {
		xnVal = strings.TrimSpace(year)
	}
	if strings.TrimSpace(semester) != "" {
		xqVal = strings.TrimSpace(semester)
	}
	if strings.TrimSpace(keyword) != "" {
		kcmcVal = strings.TrimSpace(keyword)
	}

	// BYYT requires yhdm="" (missing yhdm triggers upstream code=500).
	body := map[string]any{
		"xn":       xnVal,
		"xq":       xqVal,
		"kcmc":     kcmcVal,
		"cxbj":     "-1",
		"pylx":     "1",
		"current":  page,
		"pageSize": pageSize,
		"xscjlb":   nil,
		"sffx":     nil,
		"yhdm":     "",
	}
	sfKey := fmt.Sprintf("grades:%s:%s:%s:%d:%d", strings.TrimSpace(year), strings.TrimSpace(semester), strings.TrimSpace(keyword), page, pageSize)
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/cjgl/grcjcx/grcjcx",
		jsonBody:        body,
		unwrapContent:   true,
		singleFlightKey: sfKey,
		cacheTTL:        cacheTTL,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回成绩数据"}
	}
	rawList, hasList := m["list"]
	if !hasList || (rawList != nil && asSlice(rawList) == nil) {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统成绩列表格式异常"}
	}
	rows := asSlice(m["list"])
	items := make([]domain.GradeItem, 0, len(rows))
	for _, row := range rows {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		score := asString(rm["xscj"])
		credit := 0.0
		if f := asFloatPtr(rm["xf"]); f != nil {
			credit = *f
		}
		rank, rankTotal := parseCourseRank(rm)
		items = append(items, domain.GradeItem{
			ID:             asString(rm["id"]),
			TaskID:         asString(rm["rwid"]),
			Term:           firstNonEmpty(asString(rm["xnxq"]), asString(rm["xnxqmc"])),
			CourseCode:     asString(rm["kcdm"]),
			CourseName:     asString(rm["kcmc"]),
			CourseNameEN:   asString(rm["kcmc_en"]),
			Credit:         credit,
			Hours:          asFloatPtr(rm["xs"]),
			Score:          score,
			ScoreNumeric:   asFloatPtr(score),
			CourseNature:   asString(rm["kcxz"]),
			CourseCategory: asString(rm["kclb"]),
			College:        asString(rm["yxmc"]),
			ExamAttempt:    asString(rm["bkcx"]),
			Passed:         parsePassedFlag(rm["sfjg"], score),
			Rank:           rank,
			RankTotal:      rankTotal,
		})
	}
	total := len(items)
	if t := asIntPtr(m["total"]); t != nil {
		total = *t
	}
	return &domain.GradePage{
		Items:    items,
		Page:     page,
		PageSize: pageSize,
		Total:    total,
	}, nil
}

func parseCourseRank(rm map[string]any) (*int, *int) {
	positive := func(v any) *int {
		n := asIntPtr(v)
		if n == nil || *n <= 0 {
			return nil
		}
		return n
	}
	rank := positive(rm["pm"])
	if rank == nil {
		rank = positive(rm["PM"])
	}
	total := positive(rm["zrs"])
	if total == nil {
		total = positive(rm["ZRS"])
	}
	if rank == nil {
		if raw := firstNonEmpty(asString(rm["pm"]), asString(rm["PM"])); strings.Contains(raw, "/") {
			parts := strings.SplitN(raw, "/", 2)
			rank = positive(parts[0])
			if total == nil {
				total = positive(parts[1])
			}
		}
	}
	if rank == nil {
		return nil, nil
	}
	return rank, total
}

func parsePassedFlag(sfjg any, score string) *bool {
	if b := asBoolFlagPtr(sfjg); b != nil {
		return b
	}
	if num := asFloatPtr(score); num != nil {
		p := *num >= 60
		return &p
	}
	trimmed := strings.TrimSpace(score)
	switch trimmed {
	case "合格", "通过", "及格", "优秀", "良好", "中等", "优", "良", "中", "免修":
		t := true
		return &t
	case "不合格", "不通过", "不及格", "缺考":
		f := false
		return &f
	default:
		return nil
	}
}

// GetGradeComponents returns score breakdown items for one course.
func (c *Client) GetGradeComponents(ctx context.Context, taskID, gradeID string) ([]domain.GradeComponent, error) {
	if taskID == "" || gradeID == "" {
		return nil, domain.ErrInvalidInput
	}
	form := url.Values{
		"rwid": {taskID},
		"cjid": {gradeID},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/cjgl/grcjcx/seeFx",
		form:            form,
		singleFlightKey: "grade-components:" + taskID + ":" + gradeID,
		cacheTTL:        5 * time.Minute,
		retryAttempts:   1,
	})
	if err != nil {
		var ue *domain.UpstreamError
		if errors.As(err, &ue) && ue.StatusCode == http.StatusForbidden {
			return nil, &domain.UpstreamError{StatusCode: 403, Message: "学校教务系统暂未开放该课程的评分组成明细"}
		}
		return nil, err
	}
	out := make([]domain.GradeComponent, 0)
	for _, row := range asSlice(raw) {
		rm := asMap(row)
		if rm == nil {
			continue
		}
		out = append(out, domain.GradeComponent{
			Name:     asString(rm["FXMC"]),
			Score:    asFloatPtr(rm["DF"]),
			MaxScore: asFloatPtr(rm["MF"]),
			Weight:   asFloatPtr(rm["LJFXBZ"]),
		})
	}
	return out, nil
}

// GetGradeSummary prefers BYYT credit and pass totals over totals from individual courses,
// running official totals and full-grade lookup concurrently with short-lived caching.
func (c *Client) GetGradeSummary(ctx context.Context) (*domain.GradeSummary, error) {
	subCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		officialRaw any
		page        *domain.GradePage
		firstErr    error
		errOnce     sync.Once
		wg          sync.WaitGroup
	)
	recordErr := func(err error) {
		if err != nil {
			errOnce.Do(func() {
				firstErr = err
				cancel()
			})
		}
	}
	wg.Add(2)
	go func() {
		defer wg.Done()
		var err error
		officialRaw, err = c.doJSON(subCtx, requestOptions{
			method:          http.MethodPost,
			path:            "/cjgl/grcjcx/getgpa",
			allowEmpty:      true,
			singleFlightKey: "grades:official-summary",
			cacheTTL:        30 * time.Second,
			retryAttempts:   2,
		})
		recordErr(err)
	}()
	go func() {
		defer wg.Done()
		var err error
		page, err = c.getGrades(subCtx, "", "", "", 1, 1000, 30*time.Second)
		recordErr(err)
	}()
	wg.Wait()

	if firstErr != nil {
		return nil, firstErr
	}
	official := asMap(officialRaw)

	earnedCredits := 0.0
	passedCourses := 0
	failedCourses := 0
	for _, item := range page.Items {
		if item.Passed != nil && *item.Passed {
			earnedCredits += item.Credit
			passedCourses++
		} else if item.Passed != nil && !*item.Passed {
			failedCourses++
		}
	}
	earnedCredits = math.Round(earnedCredits*10) / 10

	if xf := asFloatPtr(official["HDXF"]); xf != nil {
		earnedCredits = *xf
	}
	if tg := asIntPtr(official["TGKC"]); tg != nil {
		passedCourses = *tg
	}

	return &domain.GradeSummary{
		EarnedCredits: earnedCredits,
		PassedCourses: passedCourses,
		FailedCourses: failedCourses,
	}, nil
}
