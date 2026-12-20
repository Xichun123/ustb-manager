package main

import (
	"context"
	"errors"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
	"ustb-manager/web"
)

const sessionCookieName = "ustb_session"

type serverConfig struct {
	Addr         string
	DBPath       string
	SessionKey   string
	CookieSecure bool
}

type sessionKeyCtxKey struct{}

func sessionKeyFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(sessionKeyCtxKey{}).(string); ok {
		return v
	}
	return ""
}

func mapServiceError(err error) error {
	if err == nil {
		return nil
	}
	switch {
	case domain.IsSessionExpired(err):
		return huma.Error401Unauthorized(err.Error())
	case domain.IsRateLimited(err):
		return huma.Error429TooManyRequests(err.Error())
	case domain.IsUnavailable(err):
		return huma.Error503ServiceUnavailable(err.Error())
	case errors.Is(err, domain.ErrInvalidInput):
		return huma.Error400BadRequest(err.Error())
	case errors.Is(err, domain.ErrCourseConflict):
		return huma.Error409Conflict(err.Error())
	case errors.Is(err, domain.ErrCourseBlocked):
		return huma.Error403Forbidden(err.Error())
	default:
		var ue *domain.UpstreamError
		if errors.As(err, &ue) {
			if ue.StatusCode == http.StatusForbidden {
				return huma.Error403Forbidden(ue.Error())
			}
			return huma.Error502BadGateway(ue.Error())
		}
		return huma.Error400BadRequest(err.Error())
	}
}

func newServerHandler(svc *app.Service, cookieSecure bool, staticFS fs.FS) (http.Handler, huma.API) {
	mux := http.NewServeMux()
	cfg := huma.DefaultConfig("USTB Manager Web API", "1.0.0")
	cfg.DocsPath = "" // keep production surface clean; OpenAPI JSON remains at /openapi.json
	api := humago.New(mux, cfg)

	// Health & readiness probes
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if err := svc.Ping(r.Context()); err != nil {
			http.Error(w, `{"status":"not_ready"}`, http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ready"}`))
	})

	// Generic JSON response wrapper for Huma
	type runtimeOut struct{ Body domain.RuntimeInfo }
	huma.Register(api, huma.Operation{OperationID: "get-runtime", Method: http.MethodGet, Path: "/api/runtime"},
		func(_ context.Context, _ *struct{}) (*runtimeOut, error) {
			return &runtimeOut{Body: svc.RuntimeInfo()}, nil
		})

	type authStatusOut struct{ Body *domain.AuthStatus }
	huma.Register(api, huma.Operation{OperationID: "get-auth-status", Method: http.MethodGet, Path: "/api/auth/status"},
		func(ctx context.Context, _ *struct{}) (*authStatusOut, error) {
			res, err := svc.AuthStatus(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	type qrStartOut struct{ Body *domain.QRChallenge }
	huma.Register(api, huma.Operation{OperationID: "start-qr-login", Method: http.MethodPost, Path: "/api/auth/qr/start"},
		func(ctx context.Context, _ *struct{}) (*qrStartOut, error) {
			res, err := svc.StartQRLogin(ctx)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &qrStartOut{Body: res}, nil
		})

	type qrPollIn struct {
		Body struct {
			ChallengeID string `json:"challengeId"`
		}
	}
	type qrPollOut struct{ Body *domain.QRPollResult }
	huma.Register(api, huma.Operation{OperationID: "poll-qr-login", Method: http.MethodPost, Path: "/api/auth/qr/poll"},
		func(ctx context.Context, in *qrPollIn) (*qrPollOut, error) {
			res, err := svc.PollQRLogin(ctx, sessionKeyFromContext(ctx), in.Body.ChallengeID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &qrPollOut{Body: res}, nil
		})

	type smsStartOut struct{ Body *domain.SMSChallenge }
	huma.Register(api, huma.Operation{OperationID: "start-sms-login", Method: http.MethodPost, Path: "/api/auth/sms/start"},
		func(ctx context.Context, _ *struct{}) (*smsStartOut, error) {
			res, err := svc.StartSMSLogin(ctx)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &smsStartOut{Body: res}, nil
		})

	type smsSendIn struct {
		Body struct {
			ChallengeID string `json:"challengeId"`
			Phone       string `json:"phone"`
			X           int    `json:"x"`
			Y           int    `json:"y"`
		}
	}
	type okOut struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "send-sms-code", Method: http.MethodPost, Path: "/api/auth/sms/send"},
		func(ctx context.Context, in *smsSendIn) (*okOut, error) {
			if err := svc.SendSMSCode(ctx, in.Body.ChallengeID, in.Body.Phone, in.Body.X, in.Body.Y); err != nil {
				return nil, mapServiceError(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	type smsVerifyIn struct {
		Body struct {
			ChallengeID string `json:"challengeId"`
			Phone       string `json:"phone"`
			SMSCode     string `json:"smsCode"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "verify-sms-login", Method: http.MethodPost, Path: "/api/auth/sms/verify"},
		func(ctx context.Context, in *smsVerifyIn) (*authStatusOut, error) {
			res, err := svc.VerifySMSLogin(ctx, sessionKeyFromContext(ctx), in.Body.ChallengeID, in.Body.Phone, in.Body.SMSCode)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	type cookieImportIn struct {
		Body struct {
			Cookie string `json:"cookie"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "import-byyt-cookies", Method: http.MethodPost, Path: "/api/auth/cookie"},
		func(ctx context.Context, in *cookieImportIn) (*authStatusOut, error) {
			res, err := svc.ImportByytCookies(ctx, sessionKeyFromContext(ctx), in.Body.Cookie)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "logout-byyt", Method: http.MethodPost, Path: "/api/auth/logout"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if err := svc.LogoutByyt(ctx, sessionKeyFromContext(ctx)); err != nil {
				return nil, mapServiceError(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	type profileOut struct{ Body *domain.UserProfile }
	huma.Register(api, huma.Operation{OperationID: "get-profile", Method: http.MethodGet, Path: "/api/profile"},
		func(ctx context.Context, _ *struct{}) (*profileOut, error) {
			res, err := svc.GetProfile(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &profileOut{Body: res}, nil
		})

	type todayOut struct {
		CacheControl string `header:"Cache-Control"`
		Body         *domain.TodaySnapshot
	}
	huma.Register(api, huma.Operation{OperationID: "get-today-snapshot", Method: http.MethodGet, Path: "/api/academic/today-cache"},
		func(ctx context.Context, _ *struct{}) (*todayOut, error) {
			res, err := svc.GetTodaySnapshot(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &todayOut{CacheControl: "private, no-store", Body: res}, nil
		})

	type termsOut struct{ Body []domain.TermOption }
	huma.Register(api, huma.Operation{OperationID: "get-terms", Method: http.MethodGet, Path: "/api/academic/terms"},
		func(ctx context.Context, _ *struct{}) (*termsOut, error) {
			res, err := svc.GetTerms(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &termsOut{Body: res}, nil
		})

	type academicCtxIn struct {
		Date string `query:"date"`
	}
	type academicCtxOut struct{ Body *domain.AcademicContext }
	huma.Register(api, huma.Operation{OperationID: "get-academic-context", Method: http.MethodGet, Path: "/api/academic/context"},
		func(ctx context.Context, in *academicCtxIn) (*academicCtxOut, error) {
			res, err := svc.GetAcademicContext(ctx, sessionKeyFromContext(ctx), in.Date)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &academicCtxOut{Body: res}, nil
		})

	type calendarIn struct {
		Term  string `query:"term"`
		Month int    `query:"month"`
	}
	type calendarOut struct{ Body *domain.CalendarMonth }
	huma.Register(api, huma.Operation{OperationID: "get-calendar", Method: http.MethodGet, Path: "/api/academic/calendar"},
		func(ctx context.Context, in *calendarIn) (*calendarOut, error) {
			res, err := svc.GetCalendarMonth(ctx, sessionKeyFromContext(ctx), in.Term, in.Month)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &calendarOut{Body: res}, nil
		})

	type scheduleIn struct {
		Kind     string `query:"kind" enum:"personal,recommended,cart" default:"personal" doc:"课表类型"`
		Year     string `query:"year"`
		Semester string `query:"semester"`
		Week     int    `query:"week"`
	}
	type scheduleOut struct{ Body *domain.ScheduleResult }
	huma.Register(api, huma.Operation{OperationID: "get-schedule", Method: http.MethodGet, Path: "/api/schedule"},
		func(ctx context.Context, in *scheduleIn) (*scheduleOut, error) {
			var wp *int
			if in.Week > 0 {
				w := in.Week
				wp = &w
			}
			res, err := svc.GetSchedule(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, wp, domain.ScheduleKind(in.Kind))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &scheduleOut{Body: res}, nil
		})

	type gradesIn struct {
		Year     string `query:"year"`
		Semester string `query:"semester"`
		Keyword  string `query:"keyword"`
		Page     int    `query:"page" default:"1"`
		PageSize int    `query:"pageSize" default:"50"`
	}
	type gradesOut struct{ Body *domain.GradePage }
	huma.Register(api, huma.Operation{OperationID: "get-grades", Method: http.MethodGet, Path: "/api/grades"},
		func(ctx context.Context, in *gradesIn) (*gradesOut, error) {
			res, err := svc.GetGrades(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester, in.Keyword, in.Page, in.PageSize)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &gradesOut{Body: res}, nil
		})

	type gradeSummaryOut struct{ Body *domain.GradeSummary }
	huma.Register(api, huma.Operation{OperationID: "get-grade-summary", Method: http.MethodGet, Path: "/api/grades/summary"},
		func(ctx context.Context, _ *struct{}) (*gradeSummaryOut, error) {
			res, err := svc.GetGradeSummary(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &gradeSummaryOut{Body: res}, nil
		})

	type gradeCompIn struct {
		TaskID  string `query:"taskId"`
		GradeID string `query:"gradeId"`
	}
	type gradeCompOut struct{ Body []domain.GradeComponent }
	huma.Register(api, huma.Operation{OperationID: "get-grade-components", Method: http.MethodGet, Path: "/api/grades/components"},
		func(ctx context.Context, in *gradeCompIn) (*gradeCompOut, error) {
			res, err := svc.GetGradeComponents(ctx, sessionKeyFromContext(ctx), in.TaskID, in.GradeID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &gradeCompOut{Body: res}, nil
		})

	type examsIn struct {
		Year     string `query:"year"`
		Semester string `query:"semester"`
	}
	type examsOut struct{ Body []domain.ExamItem }
	huma.Register(api, huma.Operation{OperationID: "get-exams", Method: http.MethodGet, Path: "/api/exams"},
		func(ctx context.Context, in *examsIn) (*examsOut, error) {
			res, err := svc.GetExams(ctx, sessionKeyFromContext(ctx), in.Year, in.Semester)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &examsOut{Body: res}, nil
		})

	type noticesIn struct {
		Page     int `query:"page" default:"1"`
		PageSize int `query:"pageSize" default:"20"`
	}
	type noticesOut struct{ Body *domain.NoticePage }
	huma.Register(api, huma.Operation{OperationID: "get-notices", Method: http.MethodGet, Path: "/api/notices"},
		func(ctx context.Context, in *noticesIn) (*noticesOut, error) {
			res, err := svc.GetNotices(ctx, sessionKeyFromContext(ctx), in.Page, in.PageSize)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &noticesOut{Body: res}, nil
		})

	type noticeArticleIn struct {
		URL string `query:"url" required:"true"`
	}
	type noticeArticleOut struct{ Body *domain.NoticeArticle }
	huma.Register(api, huma.Operation{OperationID: "get-notice-article", Method: http.MethodGet, Path: "/api/notices/article"},
		func(ctx context.Context, in *noticeArticleIn) (*noticeArticleOut, error) {
			res, err := svc.GetNoticeArticle(ctx, sessionKeyFromContext(ctx), in.URL)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &noticeArticleOut{Body: res}, nil
		})

	type progressIn struct {
		CutoffTerm string `query:"cutoffTerm"`
	}
	type progressOut struct{ Body *domain.ProgressSnapshot }
	huma.Register(api, huma.Operation{OperationID: "get-progress", Method: http.MethodGet, Path: "/api/progress"},
		func(ctx context.Context, in *progressIn) (*progressOut, error) {
			res, err := svc.GetProgress(ctx, sessionKeyFromContext(ctx), in.CutoffTerm)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &progressOut{Body: res}, nil
		})

	type progressCoursesIn struct{ Body domain.ProgressCourseQuery }
	type progressCoursesOut struct{ Body *domain.ProgressCoursePage }
	huma.Register(api, huma.Operation{OperationID: "get-progress-courses", Method: http.MethodPost, Path: "/api/progress/courses"},
		func(ctx context.Context, in *progressCoursesIn) (*progressCoursesOut, error) {
			res, err := svc.GetProgressCourses(ctx, sessionKeyFromContext(ctx), in.Body)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &progressCoursesOut{Body: res}, nil
		})

	type warningsIn struct {
		Term string `query:"term"`
	}
	type warningsOut struct{ Body *domain.AcademicWarning }
	huma.Register(api, huma.Operation{OperationID: "get-warnings", Method: http.MethodGet, Path: "/api/warnings"},
		func(ctx context.Context, in *warningsIn) (*warningsOut, error) {
			res, err := svc.GetWarnings(ctx, sessionKeyFromContext(ctx), in.Term)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &warningsOut{Body: res}, nil
		})

	// Course selection endpoints
	type selCtxOut struct{ Body *domain.SelectionContext }
	huma.Register(api, huma.Operation{OperationID: "get-selection-context", Method: http.MethodGet, Path: "/api/selection/context"},
		func(ctx context.Context, _ *struct{}) (*selCtxOut, error) {
			res, err := svc.GetSelectionContext(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &selCtxOut{Body: res}, nil
		})

	type selQueryIn struct {
		Body domain.SelectionQuery
	}
	type selPageOut struct{ Body *domain.SelectionCoursePage }
	huma.Register(api, huma.Operation{OperationID: "query-available-courses", Method: http.MethodPost, Path: "/api/selection/courses"},
		func(ctx context.Context, in *selQueryIn) (*selPageOut, error) {
			res, err := svc.QueryAvailableCourses(ctx, sessionKeyFromContext(ctx), in.Body)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &selPageOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "query-selected-courses", Method: http.MethodGet, Path: "/api/selection/selected"},
		func(ctx context.Context, _ *struct{}) (*selPageOut, error) {
			res, err := svc.QuerySelectedCourses(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &selPageOut{Body: res}, nil
		})

	type cartQueryIn struct {
		MethodCode string `query:"methodCode"`
	}
	huma.Register(api, huma.Operation{OperationID: "query-cart", Method: http.MethodGet, Path: "/api/selection/cart"},
		func(ctx context.Context, in *cartQueryIn) (*selPageOut, error) {
			res, err := svc.QueryCart(ctx, sessionKeyFromContext(ctx), in.MethodCode)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &selPageOut{Body: res}, nil
		})

	type selLogsOut struct{ Body []domain.SelectionLogItem }
	huma.Register(api, huma.Operation{OperationID: "query-selection-logs", Method: http.MethodGet, Path: "/api/selection/logs"},
		func(ctx context.Context, _ *struct{}) (*selLogsOut, error) {
			res, err := svc.QuerySelectionLogs(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &selLogsOut{Body: res}, nil
		})

	type selActionIn struct {
		Body struct {
			MethodCode string   `json:"methodCode"`
			ActionID   string   `json:"actionId,omitempty"`
			ActionIDs  []string `json:"actionIds,omitempty"`
		}
	}
	type preflightOut struct{ Body *domain.PreflightResult }
	huma.Register(api, huma.Operation{OperationID: "preflight-course", Method: http.MethodPost, Path: "/api/selection/preflight"},
		func(ctx context.Context, in *selActionIn) (*preflightOut, error) {
			res, err := svc.PreflightCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &preflightOut{Body: res}, nil
		})

	type actionOut struct{ Body *domain.SelectionActionResult }
	huma.Register(api, huma.Operation{OperationID: "select-course", Method: http.MethodPost, Path: "/api/selection/select"},
		func(ctx context.Context, in *selActionIn) (*actionOut, error) {
			res, err := svc.SelectCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &actionOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "add-to-cart", Method: http.MethodPost, Path: "/api/selection/cart/add"},
		func(ctx context.Context, in *selActionIn) (*actionOut, error) {
			res, err := svc.AddToCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &actionOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "drop-course", Method: http.MethodPost, Path: "/api/selection/drop"},
		func(ctx context.Context, in *selActionIn) (*actionOut, error) {
			res, err := svc.DropCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &actionOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "remove-from-cart", Method: http.MethodPost, Path: "/api/selection/cart/remove"},
		func(ctx context.Context, in *selActionIn) (*actionOut, error) {
			res, err := svc.RemoveFromCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionIDs)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &actionOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "submit-cart", Method: http.MethodPost, Path: "/api/selection/cart/submit"},
		func(ctx context.Context, in *selActionIn) (*actionOut, error) {
			res, err := svc.SubmitCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &actionOut{Body: res}, nil
		})

	// Campus WiFi endpoints
	type wifiPortalOut struct{ Body *domain.WifiPortalStatus }
	huma.Register(api, huma.Operation{OperationID: "get-wifi-portal-status", Method: http.MethodGet, Path: "/api/wifi/portal"},
		func(ctx context.Context, _ *struct{}) (*wifiPortalOut, error) {
			return &wifiPortalOut{Body: svc.GetWifiPortalStatus(ctx)}, nil
		})

	type wifiStartIn struct {
		Body struct {
			PreferMode string `json:"preferMode,omitempty"`
		}
	}
	type wifiChallengeOut struct{ Body *domain.WifiLoginChallenge }
	huma.Register(api, huma.Operation{OperationID: "start-wifi-login", Method: http.MethodPost, Path: "/api/wifi/login/start"},
		func(ctx context.Context, in *wifiStartIn) (*wifiChallengeOut, error) {
			res, err := svc.StartWifiLogin(ctx, in.Body.PreferMode)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &wifiChallengeOut{Body: res}, nil
		})

	type wifiVerifyIn struct {
		Body struct {
			Token       string `json:"token"`
			Account     string `json:"account"`
			Password    string `json:"password,omitempty"`
			CaptchaCode string `json:"captchaCode,omitempty"`
			Remember    bool   `json:"remember,omitempty"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "verify-wifi-login", Method: http.MethodPost, Path: "/api/wifi/login/verify"},
		func(ctx context.Context, in *wifiVerifyIn) (*authStatusOut, error) {
			res, err := svc.VerifyWifiLogin(ctx, sessionKeyFromContext(ctx), in.Body.Token, in.Body.Account, in.Body.Password, in.Body.CaptchaCode, in.Body.Remember)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "logout-wifi", Method: http.MethodPost, Path: "/api/wifi/logout"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if err := svc.LogoutWifi(ctx, sessionKeyFromContext(ctx)); err != nil {
				return nil, mapServiceError(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "forget-wifi-credentials", Method: http.MethodPost, Path: "/api/wifi/credentials/forget"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if err := svc.ForgetWifiCredentials(ctx, sessionKeyFromContext(ctx)); err != nil {
				return nil, mapServiceError(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	type wifiDashIn struct {
		Year int `query:"year"`
	}
	type wifiDashOut struct{ Body *domain.WifiDashboard }
	huma.Register(api, huma.Operation{OperationID: "get-wifi-dashboard", Method: http.MethodGet, Path: "/api/wifi/dashboard"},
		func(ctx context.Context, in *wifiDashIn) (*wifiDashOut, error) {
			res, err := svc.GetWifiDashboard(ctx, sessionKeyFromContext(ctx), in.Year)
			if err != nil {
				return nil, mapServiceError(err)
			}
			return &wifiDashOut{Body: res}, nil
		})

	type wifiUnbindIn struct {
		Body struct {
			MAC string `json:"mac"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "unbind-wifi-mac", Method: http.MethodPost, Path: "/api/wifi/unbind"},
		func(ctx context.Context, in *wifiUnbindIn) (*okOut, error) {
			if err := svc.UnbindWifiMAC(ctx, sessionKeyFromContext(ctx), in.Body.MAC); err != nil {
				return nil, mapServiceError(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	// Embedded SPA static frontend with fallback to index.html for client-side routes.
	if staticFS != nil {
		fileServer := http.FileServer(http.FS(staticFS))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/openapi.json" {
				http.NotFound(w, r)
				return
			}
			clean := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
			if clean == "" || clean == "." || clean == "index.html" {
				w.Header().Set("Cache-Control", "no-cache, must-revalidate")
				fileServer.ServeHTTP(w, r)
				return
			}
			if _, err := fs.Stat(staticFS, clean); err == nil {
				if strings.HasPrefix(clean, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				} else {
					w.Header().Set("Cache-Control", "public, max-age=3600")
				}
				fileServer.ServeHTTP(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-cache, must-revalidate")
			r2 := r.Clone(r.Context())
			r2.URL.Path = "/"
			fileServer.ServeHTTP(w, r2)
		})
	}

	// Session cookie middleware: issues an HttpOnly SameSite=Lax token and hashes it before touching SQLite.
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var rawToken string
		if ck, err := r.Cookie(sessionCookieName); err == nil && len(ck.Value) >= 16 {
			rawToken = ck.Value
		}
		if rawToken == "" && strings.HasPrefix(r.URL.Path, "/api/") {
			if tok, err := storage.RandomToken(); err == nil {
				rawToken = tok
				http.SetCookie(w, &http.Cookie{
					Name:     sessionCookieName,
					Value:    rawToken,
					Path:     "/",
					HttpOnly: true,
					Secure:   cookieSecure,
					SameSite: http.SameSiteLaxMode,
					MaxAge:   365 * 24 * 3600,
				})
			}
		}
		key := ""
		if rawToken != "" {
			key = storage.HashToken(rawToken)
		}
		ctx := context.WithValue(r.Context(), sessionKeyCtxKey{}, key)
		mux.ServeHTTP(w, r.WithContext(ctx))
	})

	return handler, api
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envBool(key string, fallback bool) bool {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return fallback
	}
	return b
}

func main() {
	addr := flag.String("addr", envOr("USTB_WEB_ADDR", "127.0.0.1:8032"), "HTTP listen address")
	dbPath := flag.String("db", envOr("USTB_WEB_DB", "./data/ustb-web.db"), "SQLite database path")
	printOpenAPI := flag.Bool("print-openapi", false, "Print OpenAPI 3.1 JSON and exit")
	flag.Parse()

	sessionKey := os.Getenv("USTB_SESSION_KEY")
	if *printOpenAPI && strings.TrimSpace(sessionKey) == "" {
		sessionKey, _ = storage.GenerateKey()
	}
	rawKey, err := storage.ParseKey(sessionKey)
	if err != nil {
		log.Fatalf("USTB_SESSION_KEY 缺失或格式无效（需 32 字节 Base64 密钥），拒绝启动: %v", err)
	}
	box, err := storage.NewCipherBox(rawKey)
	if err != nil {
		log.Fatalf("init cipher box: %v", err)
	}

	targetDB := *dbPath
	if *printOpenAPI {
		targetDB = ":memory:"
	}
	st, err := storage.Open(targetDB, box)
	if err != nil {
		log.Fatalf("open sqlite: %v", err)
	}
	defer st.Close()

	svc := app.NewService(st, app.Options{
		Mode:              "web-server",
		BYYTBaseURL:       strings.TrimSpace(os.Getenv("USTB_BYYT_BASE_URL")),
		SSOBaseURL:        strings.TrimSpace(os.Getenv("USTB_SSO_BASE_URL")),
		SISBaseURL:        strings.TrimSpace(os.Getenv("USTB_SIS_BASE_URL")),
		WifiDirectBaseURL: strings.TrimSpace(os.Getenv("USTB_WIFI_DIRECT_URL")),
		WifiPortalURL:     strings.TrimSpace(os.Getenv("USTB_WIFI_PORTAL_URL")),
	})
	distFS, err := web.DistFS()
	if err != nil {
		log.Fatalf("load embedded web dist: %v", err)
	}

	handler, api := newServerHandler(svc, envBool("USTB_COOKIE_SECURE", true), distFS)
	if *printOpenAPI {
		out, err := api.OpenAPI().MarshalJSON()
		if err != nil {
			log.Fatalf("marshal openapi: %v", err)
		}
		_, _ = os.Stdout.Write(out)
		return
	}

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("USTB Manager web server listening on http://%s", *addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
