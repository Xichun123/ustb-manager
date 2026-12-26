package main

import (
	"context"
	"net/http"

	"ustb-manager/core/domain"
)

func registerAcademicRoutes(r *routes) {
	svc := r.svc

	handle(r, http.MethodGet, "/api/profile", "get-profile",
		func(ctx context.Context, _ *noInput) (*domain.UserProfile, error) {
			return svc.GetProfile(ctx, sessionKeyFromContext(ctx))
		})

	handle(r, http.MethodGet, "/api/academic/today-cache", "get-today-snapshot",
		func(ctx context.Context, _ *noInput) (*domain.TodaySnapshot, error) {
			return svc.GetTodaySnapshot(ctx, sessionKeyFromContext(ctx))
		})

	handle(r, http.MethodGet, "/api/academic/terms", "get-terms",
		func(ctx context.Context, _ *noInput) ([]domain.TermOption, error) {
			return svc.GetTerms(ctx, sessionKeyFromContext(ctx))
		})

	type academicCtxIn struct {
		Date string `query:"date" maxLength:"32"`
	}
	handle(r, http.MethodGet, "/api/academic/context", "get-academic-context",
		func(ctx context.Context, in *academicCtxIn) (*domain.AcademicContext, error) {
			return svc.GetAcademicContext(ctx, sessionKeyFromContext(ctx), in.Date)
		})

	type calendarIn struct {
		Term  string `query:"term" maxLength:"32"`
		Month int    `query:"month" minimum:"0" maximum:"12"`
	}
	handle(r, http.MethodGet, "/api/academic/calendar", "get-calendar",
		func(ctx context.Context, in *calendarIn) (*domain.CalendarMonth, error) {
			return svc.GetCalendarMonth(ctx, sessionKeyFromContext(ctx), in.Term, in.Month)
		})

	type scheduleIn struct {
		Kind     string `query:"kind" enum:"personal,recommended,cart" default:"personal" doc:"课表类型"`
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
		Week     int    `query:"week" minimum:"0" maximum:"40"`
	}
	handle(r, http.MethodGet, "/api/schedule", "get-schedule",
		func(ctx context.Context, in *scheduleIn) (*domain.ScheduleResult, error) {
			return svc.GetSchedule(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, in.Week, domain.ScheduleKind(in.Kind))
		})

	type gradesIn struct {
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
		Keyword  string `query:"keyword" maxLength:"128"`
		Page     int    `query:"page" default:"1" minimum:"1" maximum:"1000"`
		PageSize int    `query:"pageSize" default:"50" minimum:"1" maximum:"200"`
	}
	handle(r, http.MethodGet, "/api/grades", "get-grades",
		func(ctx context.Context, in *gradesIn) (*domain.GradePage, error) {
			return svc.GetGrades(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, in.Keyword, in.Page, in.PageSize)
		})

	handle(r, http.MethodGet, "/api/grades/summary", "get-grade-summary",
		func(ctx context.Context, _ *noInput) (*domain.GradeSummary, error) {
			return svc.GetGradeSummary(ctx, sessionKeyFromContext(ctx))
		})

	type gradeCompIn struct {
		TaskID  string `query:"taskId" maxLength:"128"`
		GradeID string `query:"gradeId" maxLength:"128"`
	}
	handle(r, http.MethodGet, "/api/grades/components", "get-grade-components",
		func(ctx context.Context, in *gradeCompIn) ([]domain.GradeComponent, error) {
			return svc.GetGradeComponents(ctx, sessionKeyFromContext(ctx), in.TaskID, in.GradeID)
		})

	type examsIn struct {
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
	}
	handle(r, http.MethodGet, "/api/exams", "get-exams",
		func(ctx context.Context, in *examsIn) ([]domain.ExamItem, error) {
			return svc.GetExams(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester)
		})

	type noticesIn struct {
		Page     int `query:"page" default:"1" minimum:"1" maximum:"1000"`
		PageSize int `query:"pageSize" default:"20" minimum:"1" maximum:"200"`
	}
	handle(r, http.MethodGet, "/api/notices", "get-notices",
		func(ctx context.Context, in *noticesIn) (*domain.NoticePage, error) {
			return svc.GetNotices(ctx, sessionKeyFromContext(ctx), in.Page, in.PageSize)
		})

	type noticeArticleIn struct {
		URL string `query:"url" required:"true" minLength:"1" maxLength:"2048"`
	}
	handle(r, http.MethodGet, "/api/notices/article", "get-notice-article",
		func(ctx context.Context, in *noticeArticleIn) (*domain.NoticeArticle, error) {
			return svc.GetNoticeArticle(ctx, sessionKeyFromContext(ctx), in.URL)
		})

	type progressIn struct {
		CutoffTerm string `query:"cutoffTerm" maxLength:"32"`
	}
	handle(r, http.MethodGet, "/api/progress", "get-progress",
		func(ctx context.Context, in *progressIn) (*domain.ProgressSnapshot, error) {
			return svc.GetProgress(ctx, sessionKeyFromContext(ctx), in.CutoffTerm)
		})

	type progressCoursesIn struct{ Body domain.ProgressCourseQuery }
	handle(r, http.MethodPost, "/api/progress/courses", "get-progress-courses",
		func(ctx context.Context, in *progressCoursesIn) (*domain.ProgressCoursePage, error) {
			return svc.GetProgressCourses(ctx, sessionKeyFromContext(ctx), in.Body)
		})

	type warningsIn struct {
		Term string `query:"term" maxLength:"32"`
	}
	handle(r, http.MethodGet, "/api/warnings", "get-warnings",
		func(ctx context.Context, in *warningsIn) (*domain.AcademicWarning, error) {
			return svc.GetWarnings(ctx, sessionKeyFromContext(ctx), in.Term)
		})
}
