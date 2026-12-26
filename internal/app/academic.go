package app

import (
	"context"
	"fmt"
	"strings"
	"time"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
)

const (
	maxAppPageSize           = 200
	noticesPreviewCacheKey   = "notices:page1:preview"
	noticesLegacyPage1Key    = "notices:page1"
	noticesFullPageThreshold = 10
)

type cachedReadOpts[T any] struct {
	bounded          bool
	cacheKey         string
	fallbackCacheKey string
	savePredicate    func(val T) bool
	afterSave        func(ctx context.Context, c *byyt.Client, val T)
	loadPredicate    func(val *T) bool
	markOffline      func(val *T, cachedAt int64)
}

func readByytCached[T any](
	s *Service,
	ctx context.Context,
	sessionKey string,
	opts cachedReadOpts[T],
	fetch func(queryCtx context.Context, c *byyt.Client, studentID string) (T, error),
) (T, error) {
	var zero T
	c, studentID, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return zero, err
	}

	var res T
	if opts.bounded {
		res, err = boundedRead(ctx, func(queryCtx context.Context) (T, error) {
			return fetch(queryCtx, c, studentID)
		})
	} else {
		res, err = fetch(ctx, c, studentID)
	}
	if err == nil {
		if opts.cacheKey != "" && (opts.savePredicate == nil || opts.savePredicate(res)) {
			s.saveByytSnapshot(ctx, sessionKey, c, opts.cacheKey, res)
		}
		if opts.afterSave != nil {
			opts.afterSave(ctx, c, res)
		}
		return res, nil
	}

	if domain.IsUnavailable(err) && opts.cacheKey != "" {
		keys := []string{opts.cacheKey}
		if opts.fallbackCacheKey != "" && opts.fallbackCacheKey != opts.cacheKey {
			keys = append(keys, opts.fallbackCacheKey)
		}
		for _, k := range keys {
			var cached T
			found, updatedAt, cErr := s.loadByytSnapshot(ctx, sessionKey, c, k, &cached)
			if cErr == nil && found && (opts.loadPredicate == nil || opts.loadPredicate(&cached)) {
				if opts.markOffline != nil {
					opts.markOffline(&cached, updatedAt.Unix())
				}
				return cached, nil
			}
		}
	}
	return zero, err
}

// GetProfile returns the user profile, falling back to offline SQLite snapshot on transient unavailability.
func (s *Service) GetProfile(ctx context.Context, sessionKey string) (*domain.UserProfile, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.UserProfile]{
		bounded:  true,
		cacheKey: "profile",
		markOffline: func(v **domain.UserProfile, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.UserProfile, error) {
		return c.GetProfile(q)
	})
}

func (s *Service) GetTerms(ctx context.Context, sessionKey string) ([]domain.TermOption, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[[]domain.TermOption]{
		bounded:  true,
		cacheKey: "terms",
	}, func(q context.Context, c *byyt.Client, _ string) ([]domain.TermOption, error) {
		return c.GetTerms(q)
	})
}

func (s *Service) GetAcademicContext(ctx context.Context, sessionKey, dateStr string) (*domain.AcademicContext, error) {
	trimmed := strings.TrimSpace(dateStr)
	todayStr := domain.InBeijing(s.now()).Format(time.DateOnly)
	onDate := domain.InBeijing(s.now())
	if trimmed != "" {
		parsed, err := time.ParseInLocation(time.DateOnly, trimmed, domain.BeijingLocation())
		if err != nil {
			return nil, fmt.Errorf("%w: 日期格式应为 YYYY-MM-DD", domain.ErrInvalidInput)
		}
		onDate = parsed
	}
	targetDate := onDate.Format(time.DateOnly)
	isToday := trimmed == "" || targetDate == todayStr

	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.AcademicContext]{
		bounded:  true,
		cacheKey: "academic_context",
		// Historical/future queries must not overwrite today's cached academic context.
		savePredicate: func(*domain.AcademicContext) bool { return isToday },
		loadPredicate: func(v **domain.AcademicContext) bool {
			if *v == nil {
				return false
			}
			// Manual term pickers (empty dateStr) can open at the last known term,
			// while a query for a specific date must never substitute another date.
			return trimmed == "" || (*v).Date == targetDate
		},
		markOffline: func(v **domain.AcademicContext, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.AcademicContext, error) {
		return c.GetAcademicContext(q, onDate)
	})
}

func (s *Service) GetCalendarMonth(ctx context.Context, sessionKey, term string, month int) (*domain.CalendarMonth, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.CalendarMonth]{
		cacheKey: fmt.Sprintf("calendar:%s:%d", term, month),
		markOffline: func(v **domain.CalendarMonth, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.CalendarMonth, error) {
		return c.GetCalendarMonth(q, term, month)
	})
}

func (s *Service) GetSchedule(ctx context.Context, sessionKey, year, semester string, week *int, kind domain.ScheduleKind) (*domain.ScheduleResult, error) {
	if kind == "" {
		kind = domain.SchedulePersonal
	}
	cacheKey := scheduleKey(year, semester, week)
	// Older recommendation snapshots included rows with no corresponding grid cell.
	switch kind {
	case domain.ScheduleRecommended:
		cacheKey = "recommended-grid:" + cacheKey
	case domain.ScheduleCart:
		cacheKey = "cart:" + cacheKey
	}
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.ScheduleResult]{
		bounded:  true,
		cacheKey: cacheKey,
		markOffline: func(v **domain.ScheduleResult, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.ScheduleResult, error) {
		return c.GetSchedule(q, year, semester, week, kind)
	})
}

func (s *Service) GetGrades(ctx context.Context, sessionKey, year, semester, keyword string, page, pageSize int) (*domain.GradePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 50
	}
	if pageSize > maxAppPageSize {
		pageSize = maxAppPageSize
	}
	trimmedKeyword := strings.TrimSpace(keyword)
	// Avoid persisting arbitrary keyword searches as unbounded SQLite snapshot rows.
	cacheKey := ""
	if trimmedKeyword == "" {
		cacheKey = fmt.Sprintf("grades:%s:%s:%d:%d", year, semester, page, pageSize)
	}
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.GradePage]{
		cacheKey: cacheKey,
		markOffline: func(v **domain.GradePage, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.GradePage, error) {
		return c.GetGrades(q, year, semester, trimmedKeyword, page, pageSize)
	})
}

func (s *Service) GetGradeSummary(ctx context.Context, sessionKey string) (*domain.GradeSummary, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.GradeSummary]{
		bounded:  true,
		cacheKey: "grade_summary",
		markOffline: func(v **domain.GradeSummary, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.GradeSummary, error) {
		return c.GetGradeSummary(q)
	})
}

func (s *Service) GetGradeComponents(ctx context.Context, sessionKey, taskID, gradeID string) ([]domain.GradeComponent, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.GetGradeComponents(ctx, taskID, gradeID)
}

func (s *Service) GetExams(ctx context.Context, sessionKey, year, semester string) ([]domain.ExamItem, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[[]domain.ExamItem]{
		cacheKey: fmt.Sprintf("exams:%s-%s", year, semester),
	}, func(q context.Context, c *byyt.Client, _ string) ([]domain.ExamItem, error) {
		return c.GetExams(q, year, semester)
	})
}

func (s *Service) GetNotices(ctx context.Context, sessionKey string, page, pageSize int) (*domain.NoticePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > maxAppPageSize {
		pageSize = maxAppPageSize
	}

	opts := cachedReadOpts[*domain.NoticePage]{
		bounded: true,
		markOffline: func(v **domain.NoticePage, cachedAt int64) {
			if *v != nil {
				if len((*v).Items) > pageSize {
					(*v).Items = (*v).Items[:pageSize]
				}
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}
	if page == 1 {
		// Isolate snapshot key by pageSize so Today's small preview never truncates the full notices page cache.
		opts.cacheKey = fmt.Sprintf("notices:page1:%d", pageSize)
		opts.fallbackCacheKey = noticesLegacyPage1Key
		opts.afterSave = func(ctx context.Context, c *byyt.Client, val *domain.NoticePage) {
			if pageSize >= noticesFullPageThreshold {
				s.saveByytSnapshot(ctx, sessionKey, c, noticesLegacyPage1Key, val)
			} else {
				s.saveByytSnapshot(ctx, sessionKey, c, noticesPreviewCacheKey, val)
			}
		}
	}

	return readByytCached(s, ctx, sessionKey, opts, func(q context.Context, c *byyt.Client, _ string) (*domain.NoticePage, error) {
		return c.GetNotices(q, page, pageSize)
	})
}

func (s *Service) GetNoticeArticle(ctx context.Context, sessionKey, rawURL string) (*domain.NoticeArticle, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.FetchNoticeArticle(ctx, rawURL)
}

func (s *Service) GetProgress(ctx context.Context, sessionKey, cutoffTerm string) (*domain.ProgressSnapshot, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.ProgressSnapshot]{
		cacheKey: "progress:" + cutoffTerm,
		markOffline: func(v **domain.ProgressSnapshot, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, studentID string) (*domain.ProgressSnapshot, error) {
		return c.GetProgress(q, studentID, cutoffTerm)
	})
}

func (s *Service) GetProgressCourses(ctx context.Context, sessionKey string, q domain.ProgressCourseQuery) (*domain.ProgressCoursePage, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.ProgressCoursePage]{
		cacheKey: fmt.Sprintf("progress-courses:%s:%d:%s", q.Kind, q.Page, q.ID),
		markOffline: func(v **domain.ProgressCoursePage, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(queryCtx context.Context, c *byyt.Client, studentID string) (*domain.ProgressCoursePage, error) {
		return c.GetProgressCourses(queryCtx, studentID, q)
	})
}

func (s *Service) GetWarnings(ctx context.Context, sessionKey, term string) (*domain.AcademicWarning, error) {
	return readByytCached(s, ctx, sessionKey, cachedReadOpts[*domain.AcademicWarning]{
		cacheKey: "warnings:" + term,
		markOffline: func(v **domain.AcademicWarning, cachedAt int64) {
			if *v != nil {
				(*v).Offline = true
				(*v).CachedAt = cachedAt
			}
		},
	}, func(q context.Context, c *byyt.Client, _ string) (*domain.AcademicWarning, error) {
		return c.GetWarnings(q, term)
	})
}
