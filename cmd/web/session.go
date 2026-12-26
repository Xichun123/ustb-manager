package main

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
)

const (
	sessionCookieName   = "ustb_session"
	defaultSessionTTL   = 30 * 24 * time.Hour
	maxTouchedCacheSize = 4096
)

type sessionCtxKey struct{}

type sessionState struct {
	rawToken string
	key      string
	w        http.ResponseWriter
}

func sessionStateFromContext(ctx context.Context) *sessionState {
	if sc, ok := ctx.Value(sessionCtxKey{}).(*sessionState); ok {
		return sc
	}
	return nil
}

func sessionKeyFromContext(ctx context.Context) string {
	if sc := sessionStateFromContext(ctx); sc != nil {
		return sc.key
	}
	return ""
}

func isValidSessionToken(tok string) bool {
	if len(tok) < 32 || len(tok) > 128 {
		return false
	}
	for i := 0; i < len(tok); i++ {
		c := tok[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' {
			continue
		}
		return false
	}
	return true
}

type sessionManager struct {
	svc          *app.Service
	store        *storage.Store
	cookieSecure bool
	ttl          time.Duration
	now          func() time.Time

	rotMu       sync.Mutex
	touchMu     sync.Mutex
	lastTouched map[string]time.Time
}

func newSessionManager(svc *app.Service, store *storage.Store, cookieSecure bool, ttl time.Duration, nowFn func() time.Time) *sessionManager {
	if ttl <= 0 {
		ttl = defaultSessionTTL
	}
	if nowFn == nil {
		nowFn = time.Now
	}
	return &sessionManager{
		svc:          svc,
		store:        store,
		cookieSecure: cookieSecure,
		ttl:          ttl,
		now:          nowFn,
		lastTouched:  make(map[string]time.Time),
	}
}

func (sm *sessionManager) middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sc := &sessionState{w: w}
		if ck, err := r.Cookie(sessionCookieName); err == nil && isValidSessionToken(ck.Value) {
			sc.rawToken = ck.Value
			sc.key = storage.HashToken(ck.Value)
		}
		if sc.key != "" && isSlidableAPIPath(r.URL.Path) {
			sm.maybeSlideSession(r.Context(), sc)
		}
		ctx := context.WithValue(r.Context(), sessionCtxKey{}, sc)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (sm *sessionManager) setCookie(w http.ResponseWriter, rawToken string) {
	if w == nil || rawToken == "" {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    rawToken,
		Path:     "/",
		HttpOnly: true,
		Secure:   sm.cookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(sm.ttl.Seconds()),
	})
}

func (sm *sessionManager) clearCookie(w http.ResponseWriter) {
	if w == nil {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   sm.cookieSecure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
	})
}

func (sm *sessionManager) beginAuth(ctx context.Context) (workKey string, hadExisting bool, provisionalRaw string, err error) {
	if sc := sessionStateFromContext(ctx); sc != nil && sc.key != "" {
		return sc.key, true, "", nil
	}
	raw, err := storage.RandomToken()
	if err != nil {
		return "", false, "", err
	}
	return storage.HashToken(raw), false, raw, nil
}

var errNoSessionRow = errors.New("no session row")

func (sm *sessionManager) applyExpiry(ctx context.Context, key string) {
	if sm.store == nil || key == "" {
		return
	}
	now := sm.now()
	_ = sm.store.UpdateSession(ctx, key, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			return nil, errNoSessionRow
		}
		cur.LastSeenAt = now
		cur.ExpiresAt = now.Add(sm.ttl)
		return cur, nil
	})
	sm.recordTouch(key, now)
}

func (sm *sessionManager) completeAuth(ctx context.Context, workKey string, hadExisting bool, provisionalRaw string) error {
	sc := sessionStateFromContext(ctx)
	if !hadExisting {
		sm.applyExpiry(ctx, workKey)
		if sc != nil {
			sc.rawToken = provisionalRaw
			sc.key = workKey
			sm.setCookie(sc.w, provisionalRaw)
		}
		return nil
	}

	sm.rotMu.Lock()
	defer sm.rotMu.Unlock()

	newRaw, err := storage.RandomToken()
	if err != nil {
		return err
	}
	newKey := storage.HashToken(newRaw)
	if err := sm.svc.RotateSession(ctx, workKey, newKey); err != nil {
		return err
	}
	sm.applyExpiry(ctx, newKey)
	if sc != nil {
		sc.rawToken = newRaw
		sc.key = newKey
		sm.setCookie(sc.w, newRaw)
	}
	return nil
}

func (sm *sessionManager) finishByytLogout(ctx context.Context) error {
	sc := sessionStateFromContext(ctx)
	if sc == nil || sc.key == "" {
		return nil
	}
	oldKey := sc.key
	st, err := sm.svc.AuthStatus(ctx, oldKey)
	if err == nil && st != nil && (st.WifiAuthenticated || st.WifiSaved) {
		sm.rotMu.Lock()
		defer sm.rotMu.Unlock()
		newRaw, rErr := storage.RandomToken()
		if rErr != nil {
			return rErr
		}
		newKey := storage.HashToken(newRaw)
		if rErr := sm.svc.RotateSession(ctx, oldKey, newKey); rErr != nil {
			return rErr
		}
		sm.applyExpiry(ctx, newKey)
		sc.rawToken = newRaw
		sc.key = newKey
		sm.setCookie(sc.w, newRaw)
		return nil
	}
	sc.rawToken = ""
	sc.key = ""
	sm.clearCookie(sc.w)
	return nil
}

func (sm *sessionManager) clearCookieIfEmpty(ctx context.Context) {
	sc := sessionStateFromContext(ctx)
	if sc == nil || sc.key == "" {
		return
	}
	st, err := sm.svc.AuthStatus(ctx, sc.key)
	if err == nil && st != nil && !st.Authenticated && !st.WifiAuthenticated && !st.WifiSaved {
		sc.rawToken = ""
		sc.key = ""
		sm.clearCookie(sc.w)
	}
}

func (sm *sessionManager) recordTouch(key string, now time.Time) {
	sm.touchMu.Lock()
	if len(sm.lastTouched) >= maxTouchedCacheSize {
		sm.lastTouched = make(map[string]time.Time)
	}
	sm.lastTouched[key] = now
	sm.touchMu.Unlock()
}

func (sm *sessionManager) maybeSlideSession(ctx context.Context, sc *sessionState) {
	if sm.store == nil || sc == nil || sc.key == "" {
		return
	}
	now := sm.now()
	touchInterval := sm.ttl / 4
	if touchInterval > 6*time.Hour {
		touchInterval = 6 * time.Hour
	}
	if touchInterval < time.Minute {
		touchInterval = time.Minute
	}

	sm.touchMu.Lock()
	last, seen := sm.lastTouched[sc.key]
	sm.touchMu.Unlock()
	if seen && now.Sub(last) < touchInterval {
		return
	}

	sess, err := sm.store.LoadSession(ctx, sc.key)
	if err != nil || sess == nil {
		return
	}
	if sess.ExpiresAt.Sub(now) < sm.ttl/2 {
		sm.applyExpiry(ctx, sc.key)
		sm.setCookie(sc.w, sc.rawToken)
		return
	}
	sm.recordTouch(sc.key, now)
}
