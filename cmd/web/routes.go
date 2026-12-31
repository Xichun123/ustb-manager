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

type bodyOut[T any] struct{ Body T }

type okOut struct {
	Body struct {
		OK bool `json:"ok"`
	}
}

// routes bundles the dependencies every API handler needs so each route is declared in one line.
type routes struct {
	api    huma.API
	svc    *app.Service
	sm     *sessionManager
	mapErr func(error) error
}

// handle registers an operation whose handler returns a JSON body; service errors are mapped centrally.
func handle[I, O any](r *routes, method, path, id string, fn func(ctx context.Context, in *I) (O, error)) {
	registerOp(r.api, huma.Operation{OperationID: id, Method: method, Path: path},
		func(ctx context.Context, in *I) (*bodyOut[O], error) {
			res, err := fn(ctx, in)
			if err != nil {
				return nil, r.mapErr(err)
			}
			return &bodyOut[O]{Body: res}, nil
		})
}

// handleOK registers an operation that only acknowledges success with {"ok": true}.
func handleOK[I any](r *routes, method, path, id string, fn func(ctx context.Context, in *I) error) {
	registerOp(r.api, huma.Operation{OperationID: id, Method: method, Path: path},
		func(ctx context.Context, in *I) (*okOut, error) {
			if err := fn(ctx, in); err != nil {
				return nil, r.mapErr(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})
}

// withAuth runs a login step under a provisional session key and promotes it to a real session on success.
func (r *routes) withAuth(ctx context.Context, login func(workKey string) (*domain.AuthStatus, error)) (*domain.AuthStatus, error) {
	workKey, hadExisting, provisionalRaw, err := r.sm.beginAuth(ctx)
	if err != nil {
		return nil, err
	}
	res, err := login(workKey)
	if err != nil {
		return nil, err
	}
	if err := r.sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw); err != nil {
		return nil, err
	}
	return res, nil
}

type noInput = struct{}

func newServerHandler(svc *app.Service, opts serverOptions, staticFS fs.FS) (http.Handler, huma.API, *apiRateLimiter) {
	mux := http.NewServeMux()
	cfg := huma.DefaultConfig("USTB Manager Web API", "1.1.1")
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

	r := &routes{api: api, svc: svc, sm: sm, mapErr: mapErr}
	registerAuthRoutes(r)
	registerAcademicRoutes(r)
	registerSelectionRoutes(r)
	registerWifiRoutes(r)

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

func registerAuthRoutes(r *routes) {
	svc, sm := r.svc, r.sm

	handle(r, http.MethodGet, "/api/runtime", "get-runtime",
		func(_ context.Context, _ *noInput) (domain.RuntimeInfo, error) {
			info := svc.RuntimeInfo()
			info.Platform = ""
			info.GoVersion = ""
			return info, nil
		})

	handle(r, http.MethodGet, "/api/auth/status", "get-auth-status",
		func(ctx context.Context, _ *noInput) (*domain.AuthStatus, error) {
			return svc.AuthStatus(ctx, sessionKeyFromContext(ctx))
		})

	handle(r, http.MethodPost, "/api/auth/qr/start", "start-qr-login",
		func(ctx context.Context, _ *noInput) (*domain.QRChallenge, error) {
			return svc.StartQRLogin(ctx)
		})

	type qrPollIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
		}
	}
	var qrCompleteMu sync.Mutex
	handle(r, http.MethodPost, "/api/auth/qr/poll", "poll-qr-login",
		func(ctx context.Context, in *qrPollIn) (*domain.QRPollResult, error) {
			workKey, hadExisting, provisionalRaw, err := sm.beginAuth(ctx)
			if err != nil {
				return nil, err
			}
			res, err := svc.PollQRLogin(ctx, workKey, in.Body.ChallengeID)
			if err != nil || res == nil || res.Status != "confirmed" {
				return res, err
			}
			qrCompleteMu.Lock()
			defer qrCompleteMu.Unlock()
			st, err := svc.AuthStatus(ctx, workKey)
			if err != nil {
				return nil, err
			}
			if st != nil && st.Authenticated {
				if err := sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw); err != nil {
					return nil, err
				}
			}
			return res, nil
		})

	handle(r, http.MethodPost, "/api/auth/sms/start", "start-sms-login",
		func(ctx context.Context, _ *noInput) (*domain.SMSChallenge, error) {
			return svc.StartSMSLogin(ctx)
		})

	type smsSendIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
			Phone       string `json:"phone" minLength:"5" maxLength:"32"`
			X           int    `json:"x" minimum:"0" maximum:"2000"`
			Y           int    `json:"y" minimum:"0" maximum:"2000"`
		}
	}
	handleOK(r, http.MethodPost, "/api/auth/sms/send", "send-sms-code",
		func(ctx context.Context, in *smsSendIn) error {
			return svc.SendSMSCode(ctx, in.Body.ChallengeID, in.Body.Phone, in.Body.X, in.Body.Y)
		})

	type smsVerifyIn struct {
		Body struct {
			ChallengeID string `json:"challengeId" minLength:"1" maxLength:"256"`
			Phone       string `json:"phone" minLength:"5" maxLength:"32"`
			SMSCode     string `json:"smsCode" minLength:"1" maxLength:"32"`
		}
	}
	handle(r, http.MethodPost, "/api/auth/sms/verify", "verify-sms-login",
		func(ctx context.Context, in *smsVerifyIn) (*domain.AuthStatus, error) {
			return r.withAuth(ctx, func(workKey string) (*domain.AuthStatus, error) {
				return svc.VerifySMSLogin(ctx, workKey, in.Body.ChallengeID, in.Body.Phone, in.Body.SMSCode)
			})
		})

	type cookieImportIn struct {
		Body struct {
			Cookie string `json:"cookie" minLength:"1" maxLength:"32768"`
		}
	}
	handle(r, http.MethodPost, "/api/auth/cookie", "import-byyt-cookies",
		func(ctx context.Context, in *cookieImportIn) (*domain.AuthStatus, error) {
			return r.withAuth(ctx, func(workKey string) (*domain.AuthStatus, error) {
				return svc.ImportByytCookies(ctx, workKey, in.Body.Cookie)
			})
		})

	handleOK(r, http.MethodPost, "/api/auth/logout", "logout-byyt",
		func(ctx context.Context, _ *noInput) error {
			if key := sessionKeyFromContext(ctx); key != "" {
				if err := svc.LogoutByyt(ctx, key); err != nil {
					return err
				}
			}
			return sm.finishByytLogout(ctx)
		})
}
