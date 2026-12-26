package byyt

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
)

// Bound table size even if an upstream sentinel is returned as a period number.
const maxPeriodNumber = 48

var (
	weekRangeRe    = regexp.MustCompile(`(\d+)\s*-\s*(\d+)|(\d+)`)
	weekdayRe      = regexp.MustCompile(`^xq([1-7])_jc\d*$`)
	missingSlotRe  = regexp.MustCompile(`^xq[1-7]_jc$`)
	compactWeeksRe = regexp.MustCompile(`(\d{1,2}-\d{1,2}周(?:[（(][单双][）)])?)$`)
	campusLocRe    = regexp.MustCompile(`^【([^】]+)】(.*)$`)
)

func (c *Client) schedulePeriods(ctx context.Context, year, semester string) ([]domain.SchedulePeriod, error) {
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/component/queryKbjg",
		form:            url.Values{"xn": {year}, "xq": {semester}},
		unwrapContent:   true,
		singleFlightKey: "periods:" + year + ":" + semester,
		cacheTTL:        15 * time.Minute,
		retryAttempts:   1,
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

func (c *Client) scheduleWeekDates(ctx context.Context, year, semester string, week int) (map[string]string, error) {
	dateRaw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            "/component/queryRlZcSj",
		form:            url.Values{"xn": {year}, "xq": {semester}, "djz": {strconv.Itoa(week)}},
		unwrapContent:   true,
		allowEmpty:      true,
		singleFlightKey: fmt.Sprintf("week-dates:%s:%s:%d", year, semester, week),
		cacheTTL:        30 * time.Minute,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}
	dates := make(map[string]string)
	for _, item := range asSlice(dateRaw) {
		dm := asMap(item)
		if dm == nil {
			continue
		}
		if wd := asIntPtr(dm["xqj"]); wd != nil && *wd >= 1 && *wd <= 7 {
			dates[strconv.Itoa(*wd)] = asString(dm["rq"])
		}
	}
	return dates, nil
}

// shouldBypassScheduleCache keeps week flipping zero-network against the 60s
// whole-term cache while treating repeated consecutive reads of the exact same
// (kind, year, semester, week) view as an explicit refresh.
func (c *Client) shouldBypassScheduleCache(kind domain.ScheduleKind, year, semester string, week *int) bool {
	scopeKey := string(kind) + ":" + year + ":" + semester
	weekKey := "all"
	if week != nil {
		weekKey = strconv.Itoa(*week)
	}
	c.sfMu.Lock()
	defer c.sfMu.Unlock()
	prev, seen := c.lastScheduleWeek[scopeKey]
	c.lastScheduleWeek[scopeKey] = weekKey
	return seen && prev == weekKey
}

// GetSchedule reads only the requested timetable. All three sources return a term at a time
// and cache the whole-term payload for 60s so week switching requires zero upstream calls.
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

	bypass := c.shouldBypassScheduleCache(kind, year, semester, week)
	sfKey := fmt.Sprintf("schedule-raw:%d:%s:%s:%s", c.selectionRevision.Load(), kind, year, semester)
	raw, err := c.doJSON(ctx, requestOptions{
		method:          http.MethodPost,
		path:            path,
		form:            form,
		singleFlightKey: sfKey,
		cacheTTL:        60 * time.Second,
		bypassCache:     bypass,
		retryAttempts:   2,
	})
	if err != nil {
		return nil, err
	}

	rows := asSlice(raw)
	if rows == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回课表列表"}
	}

	// Do not mutate cached rows in place; filter recommended unplaced rows while scanning.
	effectiveRows := 0
	parsed := make([]domain.ScheduleCourse, 0, len(rows))
	for _, item := range rows {
		m := asMap(item)
		if kind == domain.ScheduleRecommended && missingSlotRe.MatchString(asString(m["key"])) {
			continue
		}
		effectiveRows++
		if course, ok := parseScheduleCourse(m); ok {
			parsed = append(parsed, course)
		}
	}
	if effectiveRows > 0 && len(parsed) == 0 {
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

	var (
		dates     = make(map[string]string)
		dateErr   error
		periods   []domain.SchedulePeriod
		periodErr error
		wg        sync.WaitGroup
	)
	if week != nil && *week > 0 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			var d map[string]string
			d, dateErr = c.scheduleWeekDates(ctx, year, semester, *week)
			if dateErr == nil && d != nil {
				dates = d
			}
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		periods, periodErr = c.schedulePeriods(ctx, year, semester)
	}()
	wg.Wait()

	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if errors.Is(dateErr, domain.ErrSessionExpired) {
		return nil, dateErr
	}
	if errors.Is(periodErr, domain.ErrSessionExpired) {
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

// parseWeeks parses comma/semicolon/Chinese-delimited week clauses independently so
// mixed odd/even expressions (e.g. "1-8周(单), 10-16周(双)" or "1-4周, 5-15周(单)")
// preserve exact weeks while still allowing bare prefixes like "2-6,8-12周(双)" to inherit parity.
func parseWeeks(text string) []int {
	rawSegs := strings.FieldsFunc(text, func(r rune) bool {
		return r == ',' || r == '，' || r == ';' || r == '；' || r == '、'
	})
	if len(rawSegs) == 0 {
		return nil
	}

	type weekSeg struct {
		raw     string
		hasWeek bool
		parity  int // 0 = all, 1 = odd, 2 = even
	}
	segs := make([]weekSeg, 0, len(rawSegs))
	for _, s := range rawSegs {
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		hasOdd := strings.Contains(s, "单")
		hasEven := strings.Contains(s, "双")
		parity := 0
		if hasOdd && !hasEven {
			parity = 1
		} else if hasEven && !hasOdd {
			parity = 2
		}
		segs = append(segs, weekSeg{
			raw:     s,
			hasWeek: strings.Contains(s, "周") || hasOdd || hasEven,
			parity:  parity,
		})
	}

	// Propagate parity backward only to bare numeric sub-ranges (no "周" / parity of their own),
	// e.g. "2-6,8-12周(双)" applies even parity to "2-6" whereas "1-4周, 5-15周(单)" keeps 1-4 untouched.
	for i := len(segs) - 2; i >= 0; i-- {
		if !segs[i].hasWeek && segs[i].parity == 0 && segs[i+1].parity != 0 {
			segs[i].parity = segs[i+1].parity
		}
	}

	set := make(map[int]struct{})
	for _, seg := range segs {
		for _, match := range weekRangeRe.FindAllStringSubmatch(seg.raw, -1) {
			if match[3] != "" {
				if n, err := strconv.Atoi(match[3]); err == nil {
					if seg.parity == 1 && n%2 == 0 {
						continue
					}
					if seg.parity == 2 && n%2 == 1 {
						continue
					}
					set[n] = struct{}{}
				}
				continue
			}
			s, err1 := strconv.Atoi(match[1])
			e, err2 := strconv.Atoi(match[2])
			if err1 == nil && err2 == nil && s <= e && e-s < 60 {
				for w := s; w <= e; w++ {
					if seg.parity == 1 && w%2 == 0 {
						continue
					}
					if seg.parity == 2 && w%2 == 1 {
						continue
					}
					set[w] = struct{}{}
				}
			}
		}
	}
	out := make([]int, 0, len(set))
	for w := range set {
		out = append(out, w)
	}
	sort.Ints(out)
	return out
}
