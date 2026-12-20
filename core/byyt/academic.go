package byyt

import (
	"context"
	"errors"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

var (
	weekRangeRe    = regexp.MustCompile(`(\d+)\s*-\s*(\d+)|(\d+)`)
	weekdayRe      = regexp.MustCompile(`^xq([1-7])_jc\d*$`)
	missingSlotRe  = regexp.MustCompile(`^xq[1-7]_jc$`)
	compactWeeksRe = regexp.MustCompile(`(\d{1,2}-\d{1,2}周(?:[（(][单双][）)])?)$`)
	campusLocRe    = regexp.MustCompile(`^【([^】]+)】(.*)$`)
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

// GetProfile queries student profile and user roles.
func (c *Client) GetProfile(ctx context.Context) (*domain.UserProfile, error) {
	studentRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/UserManager/queryxsxx",
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	student := unwrapStudentRecord(studentRaw)
	studentID := firstNonEmpty(asString(student["XH"]), asString(student["ID"]))
	if studentID == "" {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回有效学号信息"}
	}

	userRaw, _ := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/user/me",
		allowEmpty:    true,
		retryAttempts: 1,
	})
	user := asMap(userRaw)

	roles := make([]domain.UserRole, 0)
	if user != nil {
		for _, item := range asSlice(user["role"]) {
			rm := asMap(item)
			if rm == nil {
				continue
			}
			code := asString(rm["jsdm"])
			if code == "" {
				continue
			}
			roles = append(roles, domain.UserRole{
				Code:   code,
				Name:   asString(rm["jsmc"]),
				NameEN: asString(rm["jsmc_en"]),
			})
		}
	}

	return &domain.UserProfile{
		StudentID:    studentID,
		Name:         firstNonEmpty(asString(student["XM"]), asString(user["xm"])),
		NameEN:       firstNonEmpty(asString(student["XM_EN"]), asString(user["xm_en"])),
		College:      firstNonEmpty(asString(student["YXMC"]), asString(user["bmmc"])),
		CollegeEN:    firstNonEmpty(asString(student["YXMC_EN"]), asString(user["bmmc_en"])),
		Major:        asString(student["ZYMC"]),
		MajorEN:      asString(student["ZYMC_EN"]),
		ClassName:    asString(student["BJMC"]),
		ClassNameEN:  asString(student["BJMC_EN"]),
		Grade:        asString(student["NJMC"]),
		TrainingType: firstNonEmpty(asString(student["PYLX"]), asString(user["pylx"])),
		Roles:        roles,
	}, nil
}

func unwrapStudentRecord(raw any) map[string]any {
	m := asMap(raw)
	if m == nil {
		return map[string]any{}
	}
	if contentMap := asMap(m["content"]); contentMap != nil {
		return contentMap
	}
	if contentArr := asSlice(m["content"]); len(contentArr) > 0 {
		if first := asMap(contentArr[0]); first != nil {
			return first
		}
	}
	return m
}

// GetTerms lists all available academic terms.
func (c *Client) GetTerms(ctx context.Context) ([]domain.TermOption, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/component/queryXnxq",
		unwrapContent: true,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	out := make([]domain.TermOption, 0)
	for _, item := range asSlice(raw) {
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

// GetAcademicContext returns both administrative term and date-aware teaching term (including summer semester detection).
func (c *Client) GetAcademicContext(ctx context.Context, onDate time.Time) (*domain.AcademicContext, error) {
	if onDate.IsZero() {
		onDate = time.Now()
	}
	dateStr := onDate.Format("2006-01-02")

	adminRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/component/querydangqianxnxq",
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	adminMap := asMap(adminRaw)
	adminTerm := makeTerm(asString(adminMap["XN"]), asString(adminMap["XQ"]), asString(adminMap["XNXQ"]))

	q := url.Values{}
	q.Set("rq", dateStr)
	datedRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodGet,
		path:          "/component/getXnxqByRq",
		query:         q,
		unwrapContent: true,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	datedMap := asMap(datedRaw)
	teachingMap := asMap(datedMap["rqxnxq"])
	if teachingMap == nil {
		teachingMap = datedMap
	}
	teachingTerm := makeTerm(asString(teachingMap["xn"]), asString(teachingMap["xq"]), asString(teachingMap["xnxq"]))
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
		method:        http.MethodPost,
		path:          "/Xiaoli/queryMonthList",
		form:          form,
		extraHeaders:  map[string]string{"RoleCode": DefaultRoleCode},
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return &domain.CalendarMonth{Term: year + "-" + semester, Month: month, Dates: []domain.CalendarDay{}}, nil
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
		parsed, err := time.Parse("2006-01-02", rq)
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
		daysInMonth = time.Date(calYear, time.Month(month+1), 0, 0, 0, 0, 0, time.UTC).Day()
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

// Bound table size even if an upstream sentinel is returned as a period number.
const maxPeriodNumber = 48

func (c *Client) schedulePeriods(ctx context.Context, year, semester string) ([]domain.SchedulePeriod, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost, path: "/component/queryKbjg",
		form: url.Values{"xn": {year}, "xq": {semester}}, unwrapContent: true,
		singleFlightKey: "periods:" + year + ":" + semester, cacheTTL: 15 * time.Minute,
		retryAttempts: 1,
	})
	if err != nil {
		return nil, err
	}
	periods := make([]domain.SchedulePeriod, 0)
	seen := make(map[int]bool)
	for _, item := range asSlice(raw) {
		m := asMap(item)
		n, err := strconv.Atoi(asString(m["xj"]))
		if err != nil || n < 1 || n > maxPeriodNumber || seen[n] {
			continue
		}
		seen[n] = true
		periods = append(periods, domain.SchedulePeriod{Number: n, Start: asString(m["kssj"]), End: asString(m["jssj"])})
	}
	sort.Slice(periods, func(i, j int) bool { return periods[i].Number < periods[j].Number })
	return periods, nil
}

// GetSchedule reads only the requested timetable. All three sources return a term at a time.
func (c *Client) GetSchedule(ctx context.Context, year, semester string, week *int, kind domain.ScheduleKind) (*domain.ScheduleResult, error) {
	if year == "" || semester == "" {
		return nil, domain.ErrInvalidInput
	}
	form := url.Values{
		"sfmrdqxq": {"true"},
		"xn":       {year},
		"xq":       {semester},
		"bs":       {"2"},
		"xskb":     {"1"},
		"bjkb":     {"0"},
		"gwckb":    {"0"},
		"tabs":     {"1"},
		"sfxsgwc":  {"1"},
		"sxbj":     {""},
	}
	var path string
	switch kind {
	case domain.SchedulePersonal:
		path = "/Xskbcx/queryXskbcxList"
	case domain.ScheduleRecommended:
		path = "/Xskbcx/queryBjkbcxList"
		form.Set("bjkb", "1")
		form.Set("sfxsgwc", "0")
	case domain.ScheduleCart:
		path = "/Xskbcx/queryGwckbcxList"
		form.Set("gwckb", "1")
	default:
		return nil, domain.ErrInvalidInput
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          path,
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}

	rows := asSlice(raw)
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回课表列表"}
	}
	if kind == domain.ScheduleRecommended {
		// BYYT omits rows such as "xq3_jc" from its recommendation grid even
		// when ksjc/jsjc are populated. A compact title alone is not a reason to hide a row.
		rows = slices.DeleteFunc(rows, func(row any) bool {
			return missingSlotRe.MatchString(asString(asMap(row)["key"]))
		})
	}
	parsed := make([]domain.ScheduleCourse, 0, len(rows))
	for _, item := range rows {
		if course, ok := parseScheduleCourse(asMap(item)); ok {
			parsed = append(parsed, course)
		}
	}
	if len(rows) > 0 && len(parsed) == 0 {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "暂时无法识别教务系统返回的课表"}
	}

	// Deduplicate preserving first-seen stable order.
	dedup := make([]domain.ScheduleCourse, 0, len(parsed))
	unscheduled := make([]domain.ScheduleCourse, 0)
	seen := make(map[string]bool)
	for _, course := range parsed {
		k := strings.Join([]string{
			course.CourseCode, course.CourseName, course.Teacher,
			strconv.Itoa(course.Weekday), strconv.Itoa(course.StartPeriod), strconv.Itoa(course.EndPeriod),
			course.WeekText, course.Location,
		}, "|")
		if course.Weekday == 0 {
			k += "|" + course.CourseID
		}
		if seen[k] {
			continue
		}
		seen[k] = true
		if course.Weekday == 0 {
			unscheduled = append(unscheduled, course)
			continue
		}
		if week != nil && len(course.Weeks) > 0 && !containsInt(course.Weeks, *week) {
			continue
		}
		dedup = append(dedup, course)
	}

	dates := make(map[string]string)
	if week != nil && *week > 0 {
		dateForm := url.Values{
			"xn":  {year},
			"xq":  {semester},
			"djz": {strconv.Itoa(*week)},
		}
		dateRaw, err := c.doJSON(ctx, requestOptions{
			method:        http.MethodPost,
			path:          "/component/queryRlZcSj",
			form:          dateForm,
			unwrapContent: true,
			allowEmpty:    true,
			retryAttempts: 2,
		})
		if err == nil {
			for _, item := range asSlice(dateRaw) {
				dm := asMap(item)
				if dm == nil {
					continue
				}
				if wd := asIntPtr(dm["xqj"]); wd != nil && *wd >= 1 && *wd <= 7 {
					dates[strconv.Itoa(*wd)] = asString(dm["rq"])
				}
			}
		}
	}

	// A missing timetable must not suppress actual classes.
	periods, periodErr := c.schedulePeriods(ctx, year, semester)
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if periodErr == domain.ErrSessionExpired {
		return nil, periodErr
	}
	return &domain.ScheduleResult{
		Periods:     periods,
		Unscheduled: unscheduled,
		Term:        year + "-" + semester,
		TermLabel:   FormatTermLabel(year, semester),
		Week:        week,
		Dates:       dates,
		Items:       dedup,
	}, nil
}

func parseScheduleCourse(m map[string]any) (domain.ScheduleCourse, bool) {
	// Recommended rows put the same multi-line display text in sksj, not kbxx.
	text := firstNonEmpty(asString(m["kbxx"]), asString(m["sksj"]))
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	lineAt := func(idx int) string {
		if idx < len(lines) {
			return strings.TrimSpace(lines[idx])
		}
		return ""
	}
	key := asString(m["key"])
	var weekday, startP, endP int
	if match := weekdayRe.FindStringSubmatch(key); match != nil {
		weekday, _ = strconv.Atoi(match[1])
	} else if day := asIntPtr(m["xqj"]); day != nil && *day >= 1 && *day <= 7 {
		weekday = *day
	}
	if v := asIntPtr(m["ksjc"]); v != nil {
		startP = *v
	}
	if v := asIntPtr(m["jsjc"]); v != nil {
		endP = *v
	}

	courseName := firstNonEmpty(asString(m["kcmc"]), lineAt(0))
	teacher := firstNonEmpty(lineAt(1), asString(m["skjs"]))
	weekText := firstNonEmpty(lineAt(2), asString(m["qsjsz"]))
	locRaw := firstNonEmpty(lineAt(3), asString(m["cdmc"]))
	// Numbered slots can also contain only a title followed by a week range.
	if len(lines) == 1 && asString(m["kcmc"]) == "" {
		if suffix := compactWeeksRe.FindString(courseName); suffix != "" {
			courseName = strings.TrimSpace(strings.TrimSuffix(courseName, suffix))
			weekText = firstNonEmpty(weekText, suffix)
		}
	}
	if courseName == "" {
		return domain.ScheduleCourse{}, false
	}
	if weekday == 0 || startP < 1 || endP < startP || endP > maxPeriodNumber {
		weekday, startP, endP = 0, 0, 0
	}

	enText := firstNonEmpty(asString(m["kbxx_en"]), asString(m["sksj_en"]))
	enName, _, _ := strings.Cut(enText, "\n")
	campus, loc := "", locRaw
	if cm := campusLocRe.FindStringSubmatch(locRaw); len(cm) == 3 {
		campus = strings.TrimSpace(cm[1])
		loc = strings.TrimSpace(cm[2])
	}

	courseID := firstNonEmpty(asString(m["id"]), asString(m["rwh"]), key+":"+courseName+":"+weekText)
	return domain.ScheduleCourse{
		CourseID:     courseID,
		CourseCode:   asString(m["kcdm"]),
		CourseName:   courseName,
		CourseNameEN: strings.TrimSpace(enName),
		Teacher:      teacher,
		Weekday:      weekday,
		StartPeriod:  startP,
		EndPeriod:    endP,
		Weeks:        parseWeeks(weekText),
		WeekText:     weekText,
		Location:     loc,
		Campus:       campus,
		PeriodText:   lineAt(4),
		TaskCode:     asString(m["rwh"]),
	}, true
}

func parseWeeks(text string) []int {
	oddOnly := strings.Contains(text, "单")
	evenOnly := strings.Contains(text, "双")
	set := make(map[int]struct{})
	for _, match := range weekRangeRe.FindAllStringSubmatch(text, -1) {
		if match[3] != "" {
			if n, err := strconv.Atoi(match[3]); err == nil {
				set[n] = struct{}{}
			}
		} else {
			s, err1 := strconv.Atoi(match[1])
			e, err2 := strconv.Atoi(match[2])
			if err1 == nil && err2 == nil && s <= e && e-s < 60 {
				for w := s; w <= e; w++ {
					set[w] = struct{}{}
				}
			}
		}
	}
	out := make([]int, 0, len(set))
	for w := range set {
		if oddOnly && w%2 == 0 {
			continue
		}
		if evenOnly && w%2 == 1 {
			continue
		}
		out = append(out, w)
	}
	sort.Ints(out)
	return out
}

// GetGrades queries paginated grade records.
func (c *Client) GetGrades(ctx context.Context, year, semester, keyword string, page, pageSize int) (*domain.GradePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	var xnVal, xqVal, kcmcVal any
	if strings.TrimSpace(year) != "" {
		xnVal = year
	}
	if strings.TrimSpace(semester) != "" {
		xqVal = semester
	}
	if strings.TrimSpace(keyword) != "" {
		kcmcVal = keyword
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
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/cjgl/grcjcx/grcjcx",
		jsonBody:      body,
		unwrapContent: true,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return &domain.GradePage{Items: []domain.GradeItem{}, Page: page, PageSize: pageSize}, nil
	}
	items := make([]domain.GradeItem, 0)
	for _, row := range asSlice(m["list"]) {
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
		method:        http.MethodPost,
		path:          "/cjgl/grcjcx/seeFx",
		form:          form,
		retryAttempts: 1,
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

// GetGradeSummary prefers BYYT credit and pass totals over totals from individual courses.
func (c *Client) GetGradeSummary(ctx context.Context) (*domain.GradeSummary, error) {
	officialRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/cjgl/grcjcx/getgpa",
		allowEmpty:    true,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	official := asMap(officialRaw)

	page, err := c.GetGrades(ctx, "", "", "", 1, 1000)
	if err != nil {
		return nil, err
	}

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

// GetExams returns scheduled exams for the given term.
func (c *Client) GetExams(ctx context.Context, year, semester string) ([]domain.ExamItem, error) {
	form := url.Values{
		"ppylx":    {"1"},
		"pxn":      {year},
		"pxq":      {semester},
		"pkssjdm":  {""},
		"pkkyx":    {""},
		"pageNum":  {"1"},
		"pageSize": {"100"},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/kscxtj/queryXsksByxhList",
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	listRaw := asSlice(m["list"])
	if len(listRaw) == 0 {
		listRaw = asSlice(raw)
	}
	out := make([]domain.ExamItem, 0, len(listRaw))
	for _, item := range listRaw {
		em := asMap(item)
		if em == nil {
			continue
		}
		ey := asString(em["XN"])
		es := asString(em["XQ"])
		term := ""
		if ey != "" && es != "" {
			term = ey + "-" + es
		}
		out = append(out, domain.ExamItem{
			ID:          firstNonEmpty(asString(em["ROW_ID"]), asString(em["KSHKID"]), asString(em["KSBH"])),
			Term:        term,
			CourseCode:  asString(em["KCDM"]),
			CourseName:  asString(em["KCMC"]),
			ExamType:    asString(em["KSSJDMC"]),
			Date:        asString(em["KSRQ"]),
			DateDisplay: asString(em["KSRQ2"]),
			Time:        asString(em["KSJTSJ"]),
			Week:        asIntPtr(em["DJZ"]),
			Weekday:     asIntPtr(em["XQJ"]),
			WeekdayName: asString(em["XQJMC"]),
			StartPeriod: asIntPtr(em["KSJC"]),
			EndPeriod:   asIntPtr(em["JSJC"]),
			Building:    asString(em["JXLMC"]),
			Room:        firstNonEmpty(asString(em["CDMC"]), asString(em["JXCDMC"])),
			SeatNumber:  asString(em["ZWH"]),
			College:     asString(em["KKYXMC"]),
			Remark:      asString(em["JKJSBZ"]),
		})
	}
	return out, nil
}

// GetNotices returns paginated academic notices converted to plain text (never keeping raw HTML copies).
func (c *Client) GetNotices(ctx context.Context, page, pageSize int) (*domain.NoticePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	form := url.Values{
		"pageNum":  {strconv.Itoa(page)},
		"pageSize": {strconv.Itoa(pageSize)},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/component/queryTongZhiGongGaoPage",
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return &domain.NoticePage{Items: []domain.NoticeItem{}, Page: page, PageSize: pageSize}, nil
	}
	items := make([]domain.NoticeItem, 0)
	for _, row := range asSlice(m["list"]) {
		nm := asMap(row)
		if nm == nil {
			continue
		}
		items = append(items, domain.NoticeItem{
			ID:            asString(nm["id"]),
			Title:         asString(nm["bt"]),
			Sender:        asString(nm["fsr"]),
			SentAt:        asString(nm["fssj"]),
			Content:       stripHTMLToPlainText(asString(nm["nr"])),
			IsRead:        asString(nm["sfck"]) == "1",
			IsPinned:      asString(nm["sfzd"]) == "1",
			HasAttachment: asString(nm["fj"]) != "",
			ExternalURL:   firstNonEmpty(asString(nm["wburl"]), asString(nm["url"])),
		})
	}
	total := len(items)
	if t := asIntPtr(m["total"]); t != nil {
		total = *t
	}
	return &domain.NoticePage{
		Items:    items,
		Page:     page,
		PageSize: pageSize,
		Total:    total,
	}, nil
}

func (c *Client) progressStudent(ctx context.Context, studentID string) (map[string]any, error) {
	if strings.TrimSpace(studentID) == "" {
		prof, err := c.GetProfile(ctx)
		if err != nil {
			return nil, err
		}
		studentID = prof.StudentID
	}

	xsRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/cjgl/cjzhtjcx/cjcx/getXs",
		jsonBody:      map[string]any{"xjidorxh": studentID, "pylx": "1"},
		unwrapContent: true,
		retryAttempts: 2,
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
	reqBody, err := c.progressStudent(ctx, studentID)
	if err != nil {
		return nil, err
	}
	year, semester := SplitTermCode(cutoffTerm)
	reqBody["jzxnxq"] = ""
	if year != "" && semester != "" {
		reqBody["jzxnxq"] = year + semester
	}
	statusRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/cjgl/cjzhtjcx/cjcx/queryBxkqk",
		jsonBody:      reqBody,
		unwrapContent: true,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	status := asMap(statusRaw)
	if status == nil {
		return &domain.ProgressSnapshot{CutoffTerm: cutoffTerm, Modules: []domain.ProgressModule{}}, nil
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
		rawModules, err = c.progressModules(ctx, reqBody)
		if err == domain.ErrSessionExpired {
			return nil, err
		}
	}
	categories, categoryErr := c.progressCategories(ctx, reqBody)
	if categoryErr == domain.ErrSessionExpired {
		return nil, categoryErr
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
			method:        http.MethodPost,
			path:          "/xjgl/xyyj/queryXnxq",
			retryAttempts: 2,
		})
		if err != nil {
			return nil, err
		}
		cm := asMap(curRaw)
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
		return &domain.AcademicWarning{
			Term:            term,
			Status:          "unavailable",
			EarnedCourses:   []domain.WarningCourse{},
			UnearnedCourses: []domain.WarningCourse{},
		}, nil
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

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func firstIntPtr(vals ...any) *int {
	for _, v := range vals {
		if p := asIntPtr(v); p != nil {
			return p
		}
	}
	return nil
}

func containsInt(list []int, target int) bool {
	for _, v := range list {
		if v == target {
			return true
		}
	}
	return false
}
