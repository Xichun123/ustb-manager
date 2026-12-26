package main

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"strings"
	"sync"
	"unicode"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"

	"ustb-manager/core/domain"
	"ustb-manager/internal/app"
)

func mapServiceError(err error, logger func(string, ...any)) error {
	if err == nil {
		return nil
	}
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return huma.Error504GatewayTimeout("请求学校系统超时，请稍后重试")
	case errors.Is(err, context.Canceled):
		return huma.NewError(499, "请求已取消")
	case domain.IsSessionExpired(err):
		return huma.Error401Unauthorized(domain.ErrSessionExpired.Error())
	case domain.IsRateLimited(err):
		return huma.Error429TooManyRequests(domain.ErrRateLimited.Error())
	case domain.IsUnavailable(err):
		return huma.Error503ServiceUnavailable(domain.ErrUnavailable.Error())
	case domain.IsInvalidInput(err):
		return huma.Error400BadRequest(err.Error())
	case domain.IsCourseConflict(err):
		return huma.Error409Conflict(err.Error())
	case domain.IsCourseBlocked(err):
		return huma.Error403Forbidden(err.Error())
	}

	var ue *domain.UpstreamError
	if errors.As(err, &ue) {
		switch {
		case ue.StatusCode == http.StatusForbidden:
			return huma.Error403Forbidden(ue.Error())
		case ue.StatusCode >= 400 && ue.StatusCode < 500:
			return huma.Error400BadRequest(ue.Error())
		default:
			return huma.Error502BadGateway(ue.Error())
		}
	}

	if isUserFacingBusinessError(err) {
		return huma.Error400BadRequest(err.Error())
	}

	if logger == nil {
		logger = log.Printf
	}
	logger("level=ERROR event=internal_service_error err_type=%T", err)
	return huma.Error500InternalServerError("服务器内部错误，请稍后重试")
}

func isUserFacingBusinessError(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, sql.ErrConnDone) || errors.Is(err, sql.ErrNoRows) || errors.Is(err, sql.ErrTxDone) {
		return false
	}
	msg := err.Error()
	lower := strings.ToLower(msg)
	for _, marker := range []string{
		"sqlite", "sql:", "database", "decrypt", "ciphertext", "cipher:",
		"no such table", "token hash", "permission denied", "invalid character",
	} {
		if strings.Contains(lower, marker) {
			return false
		}
	}
	for _, r := range msg {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func registerOp[I, O any](api huma.API, op huma.Operation, handler func(context.Context, *I) (*O, error)) {
	if op.MaxBodyBytes == 0 {
		op.MaxBodyBytes = maxRequestBodyBytes
	}
	huma.Register(api, op, handler)
}

type okOut struct {
	Body struct {
		OK bool `json:"ok"`
	}
}

type authStatusOut struct{ Body *domain.AuthStatus }

func newServerHandler(svc *app.Service, opts serverOptions, staticFS fs.FS) (http.Handler, huma.API, *apiRateLimiter) {
	mux := http.NewServeMux()
	cfg := huma.DefaultConfig("USTB Manager Web API", "1.0.0")
	cfg.DocsPath = ""
	cfg.CreateHooks = nil // never inject $schema / Link headers into API responses
	if !opts.ExposeOpenAPI {
		cfg.OpenAPIPath = ""
		cfg.SchemasPath = ""
	}
	api := humago.New(mux, cfg)

	sm := newSessionManager(svc, opts.Store, opts.CookieSecure, opts.SessionTTL, opts.Now)
	proxies := opts.TrustedProxies
	if proxies == nil {
		proxies = parseTrustedProxies("")
	}
	rl := newAPIRateLimiter(proxies, opts.AuthRateLimit, opts.APIRateLimit, opts.Now)
	mapErr := func(err error) error { return mapServiceError(err, opts.Logger) }

	// Health & readiness probes (always JSON + no-store).
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		if err := svc.Ping(r.Context()); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"status":"not_ready"}`))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ready"}`))
	})

	registerAuthRoutes(api, svc, sm, mapErr)
	registerAcademicRoutes(api, svc, mapErr)
	registerSelectionAndWifiRoutes(api, svc, sm, mapErr)

	// Embedded SPA static frontend with strict boundaries, strong ETag, and pre-compressed gzip.
	if staticFS != nil {
		mux.Handle("/", newStaticHandler(staticFS))
	}

	var h http.Handler = mux
	h = sm.middleware(h)
	h = apiGzipMiddleware(h)
	h = maxBodyMiddleware(maxRequestBodyBytes, h)
	h = rl.middleware(h)
	h = newCSRFMiddleware(h)
	h = securityHeadersMiddleware(opts.CookieSecure, h)
	h = recoveryAndLogMiddleware(proxies, opts.Logger, h)

	return h, api, rl
}

func registerAuthRoutes(api huma.API, svc *app.Service, sm *sessionManager, mapErr func(error) error) {
	type runtimeOut struct{ Body domain.RuntimeInfo }
	registerOp(api, huma.Operation{OperationID: "get-runtime", Method: http.MethodGet, Path: "/api/runtime"},
		func(_ context.Context, _ *struct{}) (*runtimeOut, error) {
			info := svc.RuntimeInfo()
			if info.Mode == "web-server" {
				info.Platform = ""
				info.GoVersion = ""
			}
			return &runtimeOut{Body: info}, nil
		})

	registerOp(api, huma.Operation{OperationID: "get-auth-status", Method: http.MethodGet, Path: "/api/auth/status"},
		func(ctx context.Context, _ *struct{}) (*authStatusOut, error) {
			res, err := svc.AuthStatus(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	type qrStartOut struct{ Body *domain.QRChallenge }
	registerOp(api, huma.Operation{OperationID: "start-qr-login", Method: http.MethodPost, Path: "/api/auth/qr/start"},
		func(ctx context.Context, _ *struct{}) (*qrStartOut, error) {
			res, err := svc.StartQRLogin(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			return &qrStartOut{Body: res}, nil
		})

	type qrPollIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
		}
	}
	type qrPollOut struct{ Body *domain.QRPollResult }
	var qrCompleteMu sync.Mutex
	registerOp(api, huma.Operation{OperationID: "poll-qr-login", Method: http.MethodPost, Path: "/api/auth/qr/poll"},
		func(ctx context.Context, in *qrPollIn) (*qrPollOut, error) {
			workKey, hadExisting, provisionalRaw, err := sm.beginAuth(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			res, err := svc.PollQRLogin(ctx, workKey, in.Body.ChallengeID)
			if err != nil {
				return nil, mapErr(err)
			}
			if res != nil && res.Status == "confirmed" {
				qrCompleteMu.Lock()
				st, stErr := svc.AuthStatus(ctx, workKey)
				var completeErr error
				if stErr != nil {
					completeErr = stErr
				} else if st != nil && st.Authenticated {
					completeErr = sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw)
				}
				qrCompleteMu.Unlock()
				if completeErr != nil {
					return nil, mapErr(completeErr)
				}
			}
			return &qrPollOut{Body: res}, nil
		})

	type smsStartOut struct{ Body *domain.SMSChallenge }
	registerOp(api, huma.Operation{OperationID: "start-sms-login", Method: http.MethodPost, Path: "/api/auth/sms/start"},
		func(ctx context.Context, _ *struct{}) (*smsStartOut, error) {
			res, err := svc.StartSMSLogin(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			return &smsStartOut{Body: res}, nil
		})

	type smsSendIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
			Phone       string `json:"phone" minLength:"5" maxLength:"32"`
			X           int    `json:"x" minimum:"0" maximum:"2000"`
			Y           int    `json:"y" minimum:"0" maximum:"2000"`
		}
	}
	registerOp(api, huma.Operation{OperationID: "send-sms-code", Method: http.MethodPost, Path: "/api/auth/sms/send"},
		func(ctx context.Context, in *smsSendIn) (*okOut, error) {
			if err := svc.SendSMSCode(ctx, in.Body.ChallengeID, in.Body.Phone, in.Body.X, in.Body.Y); err != nil {
				return nil, mapErr(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	type smsVerifyIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
			Phone       string `json:"phone" minLength:"5" maxLength:"32"`
			SMSCode     string `json:"smsCode" minLength:"1" maxLength:"32"`
		}
	}
	registerOp(api, huma.Operation{OperationID: "verify-sms-login", Method: http.MethodPost, Path: "/api/auth/sms/verify"},
		func(ctx context.Context, in *smsVerifyIn) (*authStatusOut, error) {
			workKey, hadExisting, provisionalRaw, err := sm.beginAuth(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			res, err := svc.VerifySMSLogin(ctx, workKey, in.Body.ChallengeID, in.Body.Phone, in.Body.SMSCode)
			if err != nil {
				return nil, mapErr(err)
			}
			if err := sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw); err != nil {
				return nil, mapErr(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	type cookieImportIn struct {
		Body struct {
			Cookie string `json:"cookie" minLength:"1" maxLength:"32768"`
		}
	}
	registerOp(api, huma.Operation{OperationID: "import-byyt-cookies", Method: http.MethodPost, Path: "/api/auth/cookie"},
		func(ctx context.Context, in *cookieImportIn) (*authStatusOut, error) {
			workKey, hadExisting, provisionalRaw, err := sm.beginAuth(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			res, err := svc.ImportByytCookies(ctx, workKey, in.Body.Cookie)
			if err != nil {
				return nil, mapErr(err)
			}
			if err := sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw); err != nil {
				return nil, mapErr(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "logout-byyt", Method: http.MethodPost, Path: "/api/auth/logout"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if key := sessionKeyFromContext(ctx); key != "" {
				if err := svc.LogoutByyt(ctx, key); err != nil {
					return nil, mapErr(err)
				}
			}
			if err := sm.finishByytLogout(ctx); err != nil {
				return nil, mapErr(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})
}
