package byyt

import (
	"context"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

// FormatTermLabel converts a canonical term code (e.g. "2025-2026-2") into a clean Chinese display name.
func FormatTermLabel(year, semester string) string {
	year = strings.TrimSpace(year)
	semester = strings.TrimSpace(semester)
	if year == "" {
		return ""
	}
	switch semester {
	case "1":
		return year + " 学年秋季"
	case "2":
		return year + " 学年春季"
	case "3":
		return year + " 学年夏季学期"
	case "":
		return year + " 学年"
	default:
		return year + " 学年第 " + semester + " 学期"
	}
}

func makeTerm(year, semester, code string) domain.Term {
	year = strings.TrimSpace(year)
	semester = strings.TrimSpace(semester)
	code = strings.TrimSpace(code)
	if code == "" && year != "" && semester != "" {
		code = year + "-" + semester
	} else if code != "" && (year == "" || semester == "") {
		if y, s := SplitTermCode(code); y != "" && s != "" {
			year, semester = y, s
			code = y + "-" + s
		}
	}
	return domain.Term{
		Year:     year,
		Semester: semester,
		Code:     code,
		Label:    FormatTermLabel(year, semester),
	}
}

// SplitTermCode splits "2025-2026-2" or "2025-20262" into ("2025-2026", "2").
func SplitTermCode(term string) (string, string) {
	term = strings.TrimSpace(term)
	if term == "" {
		return "", ""
	}
	parts := strings.Split(term, "-")
	if len(parts) == 3 {
		return parts[0] + "-" + parts[1], parts[2]
	}
	if len(parts) == 2 && len(parts[1]) == 5 {
		return parts[0] + "-" + parts[1][:4], parts[1][4:]
	}
	if idx := strings.LastIndex(term, "-"); idx > 0 && idx < len(term)-1 {
		return term[:idx], term[idx+1:]
	}
	return term, ""
}

// GetTerms lists all available academic terms (cached for 10m with single-flight coalescing).
func (c *Client) GetTerms(ctx context.Context) ([]domain.TermOption, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/component/queryXnxq",
		unwrapContent:   true,
		singleFlightKey: "terms",
		cacheTTL:        10 * time.Minute,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	rows := asSlice(raw)
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回学期列表"}
	}
	out := make([]domain.TermOption, 0, len(rows))
	for _, item := range rows {
		m := asMap(item)
		if m == nil {
			continue
		}
		t := makeTerm(asString(m["xn"]), asString(m["xq"]), asString(m["xnxq"]))
		rawName := firstNonEmpty(asString(m["xnxqmc"]), asString(m["xqmc"]))
		name := t.Label
		if rawName != "" && !strings.HasPrefix(rawName, "-") && (t.Year == "" || strings.Contains(rawName, t.Year)) {
			name = rawName
		}
		if name == "" {
			name = firstNonEmpty(t.Code, rawName)
		}
		out = append(out, domain.TermOption{
			Year:      t.Year,
			Semester:  t.Semester,
			Code:      t.Code,
			Name:      name,
			NameEN:    asString(m["xqmc_en"]),
			IsCurrent: asString(m["sfdqxq"]) == "1",
		})
	}
	return out, nil
}

// normalizeAcademicDate resolves school dates in Beijing time (Asia/Shanghai) while
// preserving calendar dates passed at exact midnight (e.g. from time.Parse("2006-01-02", ...)).
func (c *Client) normalizeAcademicDate(onDate time.Time) string {
	loc := beijingLocation()
	if onDate.IsZero() {
		return c.now().In(loc).Format(time.DateOnly)
	}
	if onDate.Hour() == 0 && onDate.Minute() == 0 && onDate.Second() == 0 && onDate.Nanosecond() == 0 {
		return onDate.Format(time.DateOnly)
	}
	return onDate.In(loc).Format(time.DateOnly)
}

// GetAcademicContext returns both administrative term and date-aware teaching term (including summer semester detection).
func (c *Client) GetAcademicContext(ctx context.Context, onDate time.Time) (*domain.AcademicContext, error) {
	dateStr := c.normalizeAcademicDate(onDate)

	subCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		adminRaw any
		datedRaw any
		firstErr error
		errOnce  sync.Once
		wg       sync.WaitGroup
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
		adminRaw, err = c.doJSON(subCtx, requestOptions{
			method:          http.MethodPost,
			path:            "/component/querydangqianxnxq",
			singleFlightKey: "academic:admin-term",
			cacheTTL:        10 * time.Minute,
			retryAttempts:   2,
		})
		recordErr(err)
	}()
	go func() {
		defer wg.Done()
		q := url.Values{}
		q.Set("rq", dateStr)
		var err error
		datedRaw, err = c.doJSON(subCtx, requestOptions{
			method:          http.MethodGet,
			path:            "/component/getXnxqByRq",
			query:           q,
			unwrapContent:   true,
			singleFlightKey: "academic:dated:" + dateStr,
			cacheTTL:        10 * time.Minute,
			retryAttempts:   2,
		})
		recordErr(err)
	}()
	wg.Wait()

	if firstErr != nil {
		return nil, firstErr
	}

	adminMap := asMap(adminRaw)
	datedMap := asMap(datedRaw)
	if adminMap == nil || datedMap == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回有效学期上下文"}
	}
	adminTerm := makeTerm(asString(adminMap["XN"]), asString(adminMap["XQ"]), asString(adminMap["XNXQ"]))
	teachingMap := asMap(datedMap["rqxnxq"])
	if teachingMap == nil {
		teachingMap = datedMap
	}
	teachingTerm := makeTerm(asString(teachingMap["xn"]), asString(teachingMap["xq"]), asString(teachingMap["xnxq"]))
	if adminTerm.Year == "" && teachingTerm.Year == "" {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回有效学期上下文"}
	}
	week := asIntPtr(teachingMap["zc"])
	inTeachingWeek := teachingTerm.Year != "" && teachingTerm.Semester != "" && week != nil && *week > 0

	return &domain.AcademicContext{
		Date:               dateStr,
		AdministrativeTerm: adminTerm,
		TeachingTerm:       teachingTerm,
		Week:               week,
		IsInTeachingWeek:   inTeachingWeek,
		IsSummerSemester:   teachingTerm.Semester == "3",
	}, nil
}

// GetCalendarMonth returns a monthly academic calendar strictly aligned to the requested month and Mon..Sun weekdays.
func (c *Client) GetCalendarMonth(ctx context.Context, term string, month int) (*domain.CalendarMonth, error) {
	year, semester := SplitTermCode(term)
	if year == "" || semester == "" || month < 1 || month > 12 {
		return nil, domain.ErrInvalidInput
	}
	form := url.Values{}
	form.Set("xn", year)
	form.Set("xq", semester)
	form.Set("yf", strconv.Itoa(month))

	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/Xiaoli/queryMonthList",
		form:            form,
		extraHeaders:    map[string]string{"RoleCode": DefaultRoleCode},
		singleFlightKey: "calendar:" + year + ":" + semester + ":" + strconv.Itoa(month),
		cacheTTL:        15 * time.Minute,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回校历数据"}
	}
	if _, hasXL := m["xlList"]; !hasXL {
		if _, hasMon := m["monlist"]; !hasMon {
			return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回校历数据"}
		}
	}

	var matchedMeta map[string]any
	for _, item := range asSlice(m["monlist"]) {
		mm := asMap(item)
		if mm != nil && asString(mm["mm"]) == strconv.Itoa(month) {
			matchedMeta = mm
			break
		}
	}

	calYear := 0
	daysInMonth := 0
	label := ""
	if matchedMeta != nil {
		if y := asIntPtr(matchedMeta["yy"]); y != nil {
			calYear = *y
		}
		if d := asIntPtr(matchedMeta["dayInMonth"]); d != nil {
			daysInMonth = *d
		}
		label = asString(matchedMeta["ywrq"])
	}

	loc := beijingLocation()
	dates := make([]domain.CalendarDay, 0, 31)
	seen := make(map[string]bool)
	for _, item := range asSlice(m["xlList"]) {
		dm := asMap(item)
		if dm == nil {
			continue
		}
		rq := asString(dm["RQ"])
		if rq == "" {
			continue
		}
		parsed, err := time.ParseInLocation(time.DateOnly, rq, loc)
		if err != nil {
			continue
		}
		if int(parsed.Month()) != month {
			continue
		}
		if calYear != 0 && parsed.Year() != calYear {
			continue
		}
		if seen[rq] {
			continue
		}
		seen[rq] = true
		wd := int(parsed.Weekday())
		if wd == 0 {
			wd = 7 // Sunday = 7 so Mon..Sun is 1..7
		}
		dates = append(dates, domain.CalendarDay{
			Date:    rq,
			Day:     parsed.Day(),
			Weekday: wd,
			Week:    asIntPtr(dm["ZC"]),
		})
		if calYear == 0 {
			calYear = parsed.Year()
		}
	}

	sort.Slice(dates, func(i, j int) bool {
		return dates[i].Date < dates[j].Date
	})
	if daysInMonth == 0 && calYear > 0 {
		daysInMonth = time.Date(calYear, time.Month(month+1), 0, 0, 0, 0, 0, loc).Day()
	}

	return &domain.CalendarMonth{
		Term:        year + "-" + semester,
		Year:        calYear,
		Month:       month,
		Label:       label,
		DaysInMonth: daysInMonth,
		Dates:       dates,
	}, nil
}
