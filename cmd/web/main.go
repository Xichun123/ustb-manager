package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
	"ustb-manager/web"
)

type serverOptions struct {
	Store          *storage.Store
	CookieSecure   bool
	ExposeOpenAPI  bool
	SessionTTL     time.Duration
	TrustedProxies *trustedProxies
	AuthRateLimit  rateLimitSpec
	APIRateLimit   rateLimitSpec
	Logger         func(format string, args ...any)
	Now            func() time.Time
}

func defaultServerOptions(store *storage.Store) serverOptions {
	return serverOptions{
		Store:          store,
		CookieSecure:   envBool("USTB_COOKIE_SECURE", true),
		ExposeOpenAPI:  envBool("USTB_EXPOSE_OPENAPI", false),
		SessionTTL:     envDuration("USTB_SESSION_TTL", defaultSessionTTL),
		TrustedProxies: parseTrustedProxies(os.Getenv("USTB_TRUSTED_PROXIES")),
		AuthRateLimit: parseRateLimitSpec(os.Getenv("USTB_RATE_LIMIT_AUTH"), rateLimitSpec{
			RatePerMinute: defaultAuthRatePerMin,
			Burst:         defaultAuthBurst,
		}),
		APIRateLimit: parseRateLimitSpec(os.Getenv("USTB_RATE_LIMIT_API"), rateLimitSpec{
			RatePerMinute: defaultAPIRatePerMin,
			Burst:         defaultAPIBurst,
		}),
		Logger: log.Printf,
		Now:    time.Now,
	}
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

func envDuration(key string, fallback time.Duration) time.Duration {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	if strings.HasSuffix(v, "d") {
		if days, err := strconv.Atoi(strings.TrimSuffix(v, "d")); err == nil && days > 0 {
			return time.Duration(days) * 24 * time.Hour
		}
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil || d <= 0 {
		return fallback
	}
	return d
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

	wifiPortalURL := strings.TrimSpace(os.Getenv("USTB_WIFI_PORTAL_URL"))
	enableLocalPortal := envBool("USTB_ENABLE_LOCAL_WIFI_PORTAL", false)
	svc := app.NewService(st, app.Options{
		Mode:                   "web-server",
		BYYTBaseURL:            strings.TrimSpace(os.Getenv("USTB_BYYT_BASE_URL")),
		SSOBaseURL:             strings.TrimSpace(os.Getenv("USTB_SSO_BASE_URL")),
		SISBaseURL:             strings.TrimSpace(os.Getenv("USTB_SIS_BASE_URL")),
		WifiDirectBaseURL:      strings.TrimSpace(os.Getenv("USTB_WIFI_DIRECT_URL")),
		WifiWebVPNBaseURL:      strings.TrimSpace(os.Getenv("USTB_WIFI_WEBVPN_URL")),
		WifiPortalURL:          wifiPortalURL,
		DisableLocalWifiPortal: !enableLocalPortal && wifiPortalURL == "",
	})
	defer svc.Close()

	distFS, err := web.DistFS()
	if err != nil {
		log.Fatalf("load embedded web dist: %v", err)
	}

	opts := defaultServerOptions(st)
	handler, api, limiter := newServerHandler(svc, opts, distFS)
	if *printOpenAPI {
		out, err := api.OpenAPI().MarshalJSON()
		if err != nil {
			log.Fatalf("marshal openapi: %v", err)
		}
		_, _ = os.Stdout.Write(out)
		return
	}

	runCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	svc.StartCleanup(runCtx)
	limiter.StartCleanup(runCtx)
	defer limiter.Close()

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       20 * time.Second,
		WriteTimeout:      45 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("USTB Manager web server listening on http://%s", *addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			log.Fatalf("listen: %v", err)
		}
	case <-runCtx.Done():
		log.Printf("shutting down USTB Manager web server...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("graceful shutdown error: %v", err)
		}
	}
}
