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
	unlock := s.sessionGate.rlock(sessionKey)
	defer unlock()

	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil || len(sess.ByytCookies) == 0 {
		return nil, domain.ErrSessionExpired
	}

	result := &domain.TodaySnapshot{}
	var latestCachedAt int64
	noteCachedAt := func(ts time.Time) int64 {
		u := ts.Unix()
		if u > latestCachedAt {
			latestCachedAt = u
		}
		return u
	}

	todayDate := domain.InBeijing(s.now()).Format(time.DateOnly)

	var ac domain.AcademicContext
	if found, updatedAt, lErr := s.store.LoadSnapshot(ctx, sessionKey, "academic_context", &ac); found && lErr == nil && ac.Date == todayDate {
		ac.Offline = true
		ac.CachedAt = noteCachedAt(updatedAt)
		result.Academic = &ac
		term := ac.TeachingTerm
		if term.Year == "" {
			term = ac.AdministrativeTerm
		}
		// A whole-term timetable must never masquerade as today's classes.
		if ac.IsInTeachingWeek && ac.Week != nil && *ac.Week > 0 {
			var sched domain.ScheduleResult
			if sFound, sUpdated, sErr := s.store.LoadSnapshot(ctx, sessionKey, scheduleKey(term.Year, term.Semester, ac.Week), &sched); sFound && sErr == nil &&
				sched.Term == term.Year+"-"+term.Semester && sched.Week != nil && *sched.Week == *ac.Week {
				sched.Offline = true
				sched.CachedAt = noteCachedAt(sUpdated)
				result.Schedule = &sched
			}
		}
	}

	var summary domain.GradeSummary
	if found, updatedAt, lErr := s.store.LoadSnapshot(ctx, sessionKey, "grade_summary", &summary); found && lErr == nil {
		summary.Offline = true
		summary.CachedAt = noteCachedAt(updatedAt)
		result.Summary = &summary
	}

	if notices, updatedAt, ok := s.loadLatestTodayNotices(ctx, sessionKey); ok {
		if len(notices.Items) > 3 {
			notices.Items = notices.Items[:3]
		}
		notices.Offline = true
		notices.CachedAt = noteCachedAt(updatedAt)
		result.Notices = notices
	}

	result.CachedAt = latestCachedAt
	return result, ctx.Err()
}

func (s *Service) loadLatestTodayNotices(ctx context.Context, sessionKey string) (*domain.NoticePage, time.Time, bool) {
	var (
		best   *domain.NoticePage
		bestAt time.Time
	)
	for _, key := range []string{noticesLegacyPage1Key, noticesPreviewCacheKey} {
		var page domain.NoticePage
		found, updatedAt, err := s.store.LoadSnapshot(ctx, sessionKey, key, &page)
		if !found || err != nil {
			continue
		}
		if best == nil || updatedAt.After(bestAt) {
			cp := page
			best = &cp
			bestAt = updatedAt
		}
	}
	return best, bestAt, best != nil
}
