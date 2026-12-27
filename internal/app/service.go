package app

import (
	"context"
	"errors"
	"net"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
	"ustb-manager/core/sso"
	"ustb-manager/core/storage"
	"ustb-manager/core/wifi"
)

// Options customizes upstream endpoints and runtime behavior for testing or server environments.
type Options struct {
	Mode                   string // "client-direct" or "web-server"
	SSOBaseURL             string
	SISBaseURL             string
	BYYTBaseURL            string
	WifiDirectBaseURL      string
	WifiWebVPNBaseURL      string
	WifiPortalURL          string
	DisableLocalWifiPortal bool
	HTTPClient             *http.Client
}

type qrPending struct {
	client              *sso.Client
	challenge           *domain.QRChallenge
	completedResult     *domain.QRPollResult
	completedSessionKey string
}

type smsPending struct {
	client    *sso.Client
	challenge *domain.SMSChallenge
}

type wifiGenTracker struct {
	gen  uint64
	refs int
}

type wifiReloginFlight struct {
	done   chan struct{}
	cookie string
	mode   string
	err    error
}

// Service is the unified application facade shared by both the local MyGo client and the lightweight web server.
type Service struct {
	opts            Options
	store           *storage.Store
	now             func() time.Time
	cleanupInterval time.Duration

	clients     *byytClientPool
	sessionGate *sessionGate
	qrPool        *challengePool[*qrPending]
	smsPool       *challengePool[*smsPending]
	wifiPool      *challengePool[*wifi.ChallengeState]
	wifiRetryPool *challengePool[*domain.WifiLoginChallenge]
	wifiClient    *wifi.Client

	wifiGenSeq      atomic.Uint64
	wifiGenMu       sync.Mutex
	wifiGenActive   map[string]*wifiGenTracker
	wifiReloginMu   sync.Mutex
	wifiReloginCall map[string]*wifiReloginFlight

	portalMu            sync.Mutex
	portalNegativeUntil time.Time

	cleanupMu     sync.Mutex
	cleanupCancel context.CancelFunc
	cleanupDone   chan struct{}
}

func newDefaultHTTPClient() *http.Client {
	transport := &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: (&net.Dialer{
			Timeout:   8 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          128,
		MaxIdleConnsPerHost:   32,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		ResponseHeaderTimeout: 20 * time.Second,
	}
	return &http.Client{
		Timeout:   25 * time.Second,
		Transport: transport,
	}
}

// NewService constructs a Service backed by the unified encrypted SQLite store.
func NewService(store *storage.Store, opts Options) *Service {
	if opts.Mode == "" {
		opts.Mode = "client-direct"
	}
	if opts.BYYTBaseURL == "" {
		opts.BYYTBaseURL = sso.DefaultBYYTBase
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = newDefaultHTTPClient()
	}
	store.PinSnapshotKeys(pinnedSnapshotKeys...)
	wc := wifi.NewClient(opts.WifiDirectBaseURL, opts.WifiWebVPNBaseURL, opts.HTTPClient)
	if strings.TrimSpace(opts.WifiPortalURL) != "" {
		wc.PortalURL = strings.TrimSpace(opts.WifiPortalURL)
	}
	s := &Service{
		opts:            opts,
		store:           store,
		now:             time.Now,
		cleanupInterval: defaultCleanupInterval,
		sessionGate:     newSessionGate(),
		wifiClient:      wc,
		wifiGenActive:   make(map[string]*wifiGenTracker),
		wifiReloginCall: make(map[string]*wifiReloginFlight),
	}
	nowFn := func() time.Time { return s.now() }
	s.clients = newByytClientPool(defaultMaxByytClients, defaultClientIdleTTL, nowFn)
	s.qrPool = newChallengePool[*qrPending](defaultMaxChallenges, defaultChallengeTTL, nowFn)
	s.smsPool = newChallengePool[*smsPending](defaultMaxChallenges, defaultChallengeTTL, nowFn)
	s.wifiPool = newChallengePool[*wifi.ChallengeState](defaultMaxChallenges, defaultChallengeTTL, nowFn)
	s.wifiRetryPool = newChallengePool[*domain.WifiLoginChallenge](defaultMaxChallenges, defaultChallengeTTL, nowFn)
	return s
}

func (s *Service) RuntimeInfo() domain.RuntimeInfo {
	return domain.RuntimeInfo{
		Mode:      s.opts.Mode,
		Platform:  runtime.GOOS + "/" + runtime.GOARCH,
		GoVersion: runtime.Version(),
	}
}

// Ping checks SQLite readiness.
func (s *Service) Ping(ctx context.Context) error {
	return s.store.Ping(ctx)
}

// StartCleanup starts a single idempotent background maintenance goroutine that periodically
// purges expired login challenges, idle in-memory BYYT clients, and expired SQLite sessions/snapshots.
func (s *Service) StartCleanup(ctx context.Context) {
	if ctx == nil {
		ctx = context.Background()
	}
	s.cleanupMu.Lock()
	if s.cleanupCancel != nil {
		s.cleanupMu.Unlock()
		return
	}
	runCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	s.cleanupCancel = cancel
	s.cleanupDone = done
	interval := s.cleanupInterval
	if interval <= 0 {
		interval = defaultCleanupInterval
	}
	s.cleanupMu.Unlock()

	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				s.runCleanupOnce(runCtx)
			}
		}
	}()
}

func (s *Service) runCleanupOnce(ctx context.Context) {
	now := s.now()
	s.qrPool.purgeExpired(now)
	s.smsPool.purgeExpired(now)
	s.wifiPool.purgeExpired(now)
	s.wifiRetryPool.purgeExpired(now)
	s.clients.purgeIdle(now)
	if s.store != nil {
		purgeCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		_, _ = s.store.PurgeExpiredSessions(purgeCtx)
	}
}

// Close stops background cleanup goroutines and releases in-memory caches.
// It is idempotent and does not close the caller-owned storage.Store.
func (s *Service) Close() error {
	s.cleanupMu.Lock()
	cancel := s.cleanupCancel
	done := s.cleanupDone
	s.cleanupCancel = nil
	s.cleanupDone = nil
	s.cleanupMu.Unlock()

	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}

	s.clients.clear()
	s.qrPool.clear()
	s.smsPool.clear()
	s.wifiPool.clear()
	s.wifiRetryPool.clear()
	return nil
}

// RotateSession atomically migrates persisted session and snapshots from oldKey to newKey
// and invalidates any cached in-memory clients so stale responses cannot write back under oldKey.
func (s *Service) RotateSession(ctx context.Context, oldKey, newKey string) error {
	if oldKey == "" || newKey == "" {
		return domain.ErrInvalidInput
	}
	if oldKey == newKey {
		return nil
	}
	unlock := s.sessionGate.lockPair(oldKey, newKey)
	defer unlock()

	s.clients.delete(oldKey)
	s.clients.delete(newKey)
	s.bumpWifiGen(oldKey)
	s.bumpWifiGen(newKey)

	if err := s.store.RotateSessionKey(ctx, oldKey, newKey); err != nil {
		return err
	}
	s.bumpWifiGen(oldKey)
	s.bumpWifiGen(newKey)
	return nil
}

type storeCookieAdapter struct {
	client     *byyt.Client
	svc        *Service
	sessionKey string
	mu         sync.RWMutex
	cookies    map[string]string
}

func (a *storeCookieAdapter) ByytCookies() map[string]string {
	a.mu.RLock()
	defer a.mu.RUnlock()
	cp := make(map[string]string, len(a.cookies))
	for k, v := range a.cookies {
		cp[k] = v
	}
	return cp
}

func (a *storeCookieAdapter) UpdateByytCookies(updates map[string]string) {
	if len(updates) == 0 {
		return
	}
	a.mu.Lock()
	for k, v := range updates {
		if k != "" && v != "" {
			a.cookies[k] = v
		}
	}
	snapshot := make(map[string]string, len(a.cookies))
	for k, v := range a.cookies {
		snapshot[k] = v
	}
	a.mu.Unlock()

	if !a.svc.clients.isActive(a.sessionKey, a.client) {
		return
	}
	unlock := a.svc.sessionGate.rlock(a.sessionKey)
	defer unlock()
	if !a.svc.clients.isActive(a.sessionKey, a.client) {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = a.svc.store.UpdateSession(ctx, a.sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if !a.svc.clients.isActive(a.sessionKey, a.client) || cur == nil || len(cur.ByytCookies) == 0 {
			return nil, errSkipUpdate
		}
		cur.ByytCookies = snapshot
		cur.LastSeenAt = a.svc.now()
		return cur, nil
	})
}

var errSkipUpdate = errors.New("skip session update")

func (s *Service) byytClientFor(ctx context.Context, sessionKey string) (*byyt.Client, string, error) {
	if ent, ok := s.clients.get(sessionKey); ok {
		return ent.client, ent.studentID, nil
	}

	unlock := s.sessionGate.lock(sessionKey)
	defer unlock()

	if ent, ok := s.clients.get(sessionKey); ok {
		return ent.client, ent.studentID, nil
	}

	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, "", err
	}
	if sess == nil || len(sess.ByytCookies) == 0 {
		return nil, "", domain.ErrSessionExpired
	}

	cp := make(map[string]string, len(sess.ByytCookies))
	for k, v := range sess.ByytCookies {
		cp[k] = v
	}
	adapter := &storeCookieAdapter{
		svc:        s,
		sessionKey: sessionKey,
		cookies:    cp,
	}
	c := byyt.NewClient(s.opts.BYYTBaseURL, adapter, s.opts.HTTPClient)
	adapter.client = c
	s.clients.put(&byytClientEntry{
		key:       sessionKey,
		client:    c,
		studentID: sess.StudentID,
		expiresAt: sess.ExpiresAt,
	})
	return c, sess.StudentID, nil
}

// saveByytSnapshot writes a snapshot only while c remains the active client for sessionKey.
func (s *Service) saveByytSnapshot(ctx context.Context, sessionKey string, c *byyt.Client, key string, value any) {
	if !s.clients.isActive(sessionKey, c) {
		return
	}
	unlock := s.sessionGate.rlock(sessionKey)
	defer unlock()
	if s.clients.isActive(sessionKey, c) {
		_ = s.store.SaveSnapshot(ctx, sessionKey, key, value)
	}
}

// loadByytSnapshot reads an offline snapshot only while c remains the active client for sessionKey,
// preventing a timed-out request from an earlier account from returning a newly switched account's cache.
func (s *Service) loadByytSnapshot(ctx context.Context, sessionKey string, c *byyt.Client, key string, dest any) (bool, time.Time, error) {
	if !s.clients.isActive(sessionKey, c) {
		return false, time.Time{}, nil
	}
	unlock := s.sessionGate.rlock(sessionKey)
	defer unlock()
	if !s.clients.isActive(sessionKey, c) {
		return false, time.Time{}, nil
	}
	return s.store.LoadSnapshot(ctx, sessionKey, key, dest)
}

func (s *Service) GetTheme(ctx context.Context) (string, error) {
	return s.store.GetPreference(ctx, "theme", "system")
}

func (s *Service) SetTheme(ctx context.Context, theme string) error {
	switch theme {
	case "light", "dark", "system":
		return s.store.SetPreference(ctx, "theme", theme)
	default:
		return domain.ErrInvalidInput
	}
}
