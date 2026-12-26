package main

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"ustb-manager/core/domain"
	"ustb-manager/internal/app"
)

func registerAcademicRoutes(api huma.API, svc *app.Service, mapErr func(error) error) {
	type profileOut struct{ Body *domain.UserProfile }
	registerOp(api, huma.Operation{OperationID: "get-profile", Method: http.MethodGet, Path: "/api/profile"},
		func(ctx context.Context, _ *struct{}) (*profileOut, error) {
			res, err := svc.GetProfile(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &profileOut{Body: res}, nil
		})

	type todayOut struct{ Body *domain.TodaySnapshot }
	registerOp(api, huma.Operation{OperationID: "get-today-snapshot", Method: http.MethodGet, Path: "/api/academic/today-cache"},
		func(ctx context.Context, _ *struct{}) (*todayOut, error) {
			res, err := svc.GetTodaySnapshot(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &todayOut{Body: res}, nil
		})

	type termsOut struct{ Body []domain.TermOption }
	registerOp(api, huma.Operation{OperationID: "get-terms", Method: http.MethodGet, Path: "/api/academic/terms"},
		func(ctx context.Context, _ *struct{}) (*termsOut, error) {
			res, err := svc.GetTerms(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &termsOut{Body: res}, nil
		})

	type academicCtxIn struct {
		Date string `query:"date" maxLength:"32"`
	}
	type academicCtxOut struct{ Body *domain.AcademicContext }
	registerOp(api, huma.Operation{OperationID: "get-academic-context", Method: http.MethodGet, Path: "/api/academic/context"},
		func(ctx context.Context, in *academicCtxIn) (*academicCtxOut, error) {
			res, err := svc.GetAcademicContext(ctx, sessionKeyFromContext(ctx), in.Date)
			if err != nil {
				return nil, mapErr(err)
			}
			return &academicCtxOut{Body: res}, nil
		})

	type calendarIn struct {
		Term  string `query:"term" maxLength:"32"`
		Month int    `query:"month" minimum:"0" maximum:"12"`
	}
	type calendarOut struct{ Body *domain.CalendarMonth }
	registerOp(api, huma.Operation{OperationID: "get-calendar", Method: http.MethodGet, Path: "/api/academic/calendar"},
		func(ctx context.Context, in *calendarIn) (*calendarOut, error) {
			res, err := svc.GetCalendarMonth(ctx, sessionKeyFromContext(ctx), in.Term, in.Month)
			if err != nil {
				return nil, mapErr(err)
			}
			return &calendarOut{Body: res}, nil
		})

	type scheduleIn struct {
		Kind     string `query:"kind" enum:"personal,recommended,cart" default:"personal" doc:"课表类型"`
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
		Week     int    `query:"week" minimum:"0" maximum:"40"`
	}
	type scheduleOut struct{ Body *domain.ScheduleResult }
	registerOp(api, huma.Operation{OperationID: "get-schedule", Method: http.MethodGet, Path: "/api/schedule"},
		func(ctx context.Context, in *scheduleIn) (*scheduleOut, error) {
			var wp *int
			if in.Week > 0 {
				w := in.Week
				wp = &w
			}
			res, err := svc.GetSchedule(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, wp, domain.ScheduleKind(in.Kind))
			if err != nil {
				return nil, mapErr(err)
			}
			return &scheduleOut{Body: res}, nil
		})

	type gradesIn struct {
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
		Keyword  string `query:"keyword" maxLength:"128"`
		Page     int    `query:"page" default:"1" minimum:"1" maximum:"1000"`
		PageSize int    `query:"pageSize" default:"50" minimum:"1" maximum:"200"`
	}
	type gradesOut struct{ Body *domain.GradePage }
	registerOp(api, huma.Operation{OperationID: "get-grades", Method: http.MethodGet, Path: "/api/grades"},
		func(ctx context.Context, in *gradesIn) (*gradesOut, error) {
			res, err := svc.GetGrades(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, in.Keyword, in.Page, in.PageSize)
			if err != nil {
				return nil, mapErr(err)
			}
			return &gradesOut{Body: res}, nil
		})

	type gradeSummaryOut struct{ Body *domain.GradeSummary }
	registerOp(api, huma.Operation{OperationID: "get-grade-summary", Method: http.MethodGet, Path: "/api/grades/summary"},
		func(ctx context.Context, _ *struct{}) (*gradeSummaryOut, error) {
			res, err := svc.GetGradeSummary(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &gradeSummaryOut{Body: res}, nil
		})

	type gradeCompIn struct {
		TaskID  string `query:"taskId" maxLength:"128"`
		GradeID string `query:"gradeId" maxLength:"128"`
	}
	type gradeCompOut struct{ Body []domain.GradeComponent }
	registerOp(api, huma.Operation{OperationID: "get-grade-components", Method: http.MethodGet, Path: "/api/grades/components"},
		func(ctx context.Context, in *gradeCompIn) (*gradeCompOut, error) {
			res, err := svc.GetGradeComponents(ctx, sessionKeyFromContext(ctx), in.TaskID, in.GradeID)
			if err != nil {
				return nil, mapErr(err)
			}
			return &gradeCompOut{Body: res}, nil
		})

	type examsIn struct {
		Year     string `query:"year" maxLength:"32"`
		Semester string `query:"semester" maxLength:"16"`
	}
	type examsOut struct{ Body []domain.ExamItem }
	registerOp(api, huma.Operation{OperationID: "get-exams", Method: http.MethodGet, Path: "/api/exams"},
		func(ctx context.Context, in *examsIn) (*examsOut, error) {
			res, err := svc.GetExams(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester)
			if err != nil {
				return nil, mapErr(err)
			}
			return &examsOut{Body: res}, nil
		})

	type noticesIn struct {
		Page     int `query:"page" default:"1" minimum:"1" maximum:"1000"`
		PageSize int `query:"pageSize" default:"20" minimum:"1" maximum:"200"`
	}
	type noticesOut struct{ Body *domain.NoticePage }
	registerOp(api, huma.Operation{OperationID: "get-notices", Method: http.MethodGet, Path: "/api/notices"},
		func(ctx context.Context, in *noticesIn) (*noticesOut, error) {
			res, err := svc.GetNotices(ctx, sessionKeyFromContext(ctx), in.Page, in.PageSize)
			if err != nil {
				return nil, mapErr(err)
			}
			return &noticesOut{Body: res}, nil
		})

	type noticeArticleIn struct {
		URL string `query:"url" required:"true" minLength:"1" maxLength:"2048"`
	}
	type noticeArticleOut struct{ Body *domain.NoticeArticle }
	registerOp(api, huma.Operation{OperationID: "get-notice-article", Method: http.MethodGet, Path: "/api/notices/article"},
		func(ctx context.Context, in *noticeArticleIn) (*noticeArticleOut, error) {
			res, err := svc.GetNoticeArticle(ctx, sessionKeyFromContext(ctx), in.URL)
			if err != nil {
				return nil, mapErr(err)
			}
			return &noticeArticleOut{Body: res}, nil
		})

	type progressIn struct {
		CutoffTerm string `query:"cutoffTerm" maxLength:"32"`
	}
	type progressOut struct{ Body *domain.ProgressSnapshot }
	registerOp(api, huma.Operation{OperationID: "get-progress", Method: http.MethodGet, Path: "/api/progress"},
		func(ctx context.Context, in *progressIn) (*progressOut, error) {
			res, err := svc.GetProgress(ctx, sessionKeyFromContext(ctx), in.CutoffTerm)
			if err != nil {
				return nil, mapErr(err)
			}
			return &progressOut{Body: res}, nil
		})

	type progressCoursesIn struct{ Body domain.ProgressCourseQuery }
	type progressCoursesOut struct{ Body *domain.ProgressCoursePage }
	registerOp(api, huma.Operation{OperationID: "get-progress-courses", Method: http.MethodPost, Path: "/api/progress/courses"},
		func(ctx context.Context, in *progressCoursesIn) (*progressCoursesOut, error) {
			res, err := svc.GetProgressCourses(ctx, sessionKeyFromContext(ctx), in.Body)
			if err != nil {
				return nil, mapErr(err)
			}
			return &progressCoursesOut{Body: res}, nil
		})

	type warningsIn struct {
		Term string `query:"term" maxLength:"32"`
	}
	type warningsOut struct{ Body *domain.AcademicWarning }
	registerOp(api, huma.Operation{OperationID: "get-warnings", Method: http.MethodGet, Path: "/api/warnings"},
		func(ctx context.Context, in *warningsIn) (*warningsOut, error) {
			res, err := svc.GetWarnings(ctx, sessionKeyFromContext(ctx), in.Term)
			if err != nil {
				return nil, mapErr(err)
			}
			return &warningsOut{Body: res}, nil
		})
}
