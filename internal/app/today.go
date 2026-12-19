package app

import (
	"context"
	"errors"
	"fmt"
	"time"

	"ustb-manager/core/domain"
)

// The budget covers the entire read, including the per-session queue and retries.
// Keep the caller context alive for the local snapshot lookup after a timeout.
func boundedRead[T any](ctx context.Context, fetch func(context.Context) (T, error)) (T, error) {
	query, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	value, err := fetch(query)
	if ctx.Err() != nil {
		return value, ctx.Err()
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return value, domain.ErrUnavailable
	}
	return value, err
}

func scheduleKey(year, semester string, week *int) string {
	weekKey := "all"
	if week != nil {
		weekKey = fmt.Sprintf("%d", *week)
	}
	return fmt.Sprintf("schedule:%s-%s:%s", year, semester, weekKey)
}

// GetTodaySnapshot never contacts BYYT. Missing or unreadable sections do not
// prevent another section from rendering while fresh data is being fetched.
func (s *Service) GetTodaySnapshot(ctx context.Context, sessionKey string) (*domain.TodaySnapshot, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil || len(sess.ByytCookies) == 0 {
		return nil, domain.ErrSessionExpired
	}
	result := &domain.TodaySnapshot{}
	load := func(key string, dst any) bool {
		found, _, err := s.store.LoadSnapshot(ctx, sessionKey, key, dst)
		return found && err == nil
	}
	var ac domain.AcademicContext
	if load("academic_context", &ac) && ac.Date == time.Now().Format(time.DateOnly) {
		ac.Offline = true
		result.Academic = &ac
		term := ac.TeachingTerm
		if term.Year == "" {
			term = ac.AdministrativeTerm
		}
		// A whole-term timetable must never masquerade as today's classes.
		if ac.IsInTeachingWeek && ac.Week != nil && *ac.Week > 0 {
			var sched domain.ScheduleResult
			if load(scheduleKey(term.Year, term.Semester, ac.Week), &sched) &&
				sched.Term == term.Year+"-"+term.Semester && sched.Week != nil && *sched.Week == *ac.Week {
				sched.Offline = true
				result.Schedule = &sched
			}
		}
	}
	var summary domain.GradeSummary
	if load("grade_summary", &summary) {
		summary.Offline = true
		result.Summary = &summary
	}
	var notices domain.NoticePage
	if load("notices:page1", &notices) {
		if len(notices.Items) > 3 {
			notices.Items = notices.Items[:3]
		}
		notices.Offline = true
		result.Notices = &notices
	}
	return result, ctx.Err()
}
