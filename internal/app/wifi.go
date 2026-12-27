package app

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/core/wifi"
)

const wifiPortalNegativeCacheTTL = 30 * time.Second

func (s *Service) acquireWifiGen(sessionKey string) (uint64, func()) {
	s.wifiGenMu.Lock()
	t := s.wifiGenActive[sessionKey]
	if t == nil {
		t = &wifiGenTracker{gen: s.wifiGenSeq.Add(1)}
		s.wifiGenActive[sessionKey] = t
	}
	t.refs++
	gen := t.gen
	s.wifiGenMu.Unlock()

	var once sync.Once
	return gen, func() {
		once.Do(func() {
			s.wifiGenMu.Lock()
			t.refs--
			if t.refs == 0 && s.wifiGenActive[sessionKey] == t {
				delete(s.wifiGenActive, sessionKey)
			}
			s.wifiGenMu.Unlock()
		})
	}
}

func (s *Service) isWifiGenCurrent(sessionKey string, startGen uint64) bool {
	s.wifiGenMu.Lock()
	t := s.wifiGenActive[sessionKey]
	ok := t != nil && t.gen == startGen
	s.wifiGenMu.Unlock()
	return ok
}

func (s *Service) bumpWifiGen(sessionKey string) {
	s.wifiGenMu.Lock()
	if t, ok := s.wifiGenActive[sessionKey]; ok {
		t.gen = s.wifiGenSeq.Add(1)
	}
	s.wifiGenMu.Unlock()
}

// GetWifiPortalStatus probes the on-campus Dr.COM gateway (202.204.48.66) without requiring a password.
// When DisableLocalWifiPortal is enabled without an explicit custom WifiPortalURL (e.g. cloud web server),
// it immediately returns Reachable=false without initiating outbound probes.
func (s *Service) GetWifiPortalStatus(ctx context.Context) *domain.WifiPortalStatus {
	if s.opts.DisableLocalWifiPortal && strings.TrimSpace(s.opts.WifiPortalURL) == "" {
		return &domain.WifiPortalStatus{Reachable: false}
	}

	now := s.now()
	s.portalMu.Lock()
	negCached := now.Before(s.portalNegativeUntil)
	s.portalMu.Unlock()
	if negCached {
		return &domain.WifiPortalStatus{Reachable: false}
	}

	st := s.wifiClient.FetchPortalStatus(ctx)
	s.portalMu.Lock()
	if st == nil || !st.Reachable {
		s.portalNegativeUntil = s.now().Add(wifiPortalNegativeCacheTTL)
	} else {
		s.portalNegativeUntil = time.Time{}
	}
	s.portalMu.Unlock()
	if st == nil {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	return st
}

// StartWifiLogin starts a Campus WiFi captcha login challenge.
func (s *Service) StartWifiLogin(ctx context.Context, preferMode string) (*domain.WifiLoginChallenge, error) {
	ch, state, err := s.wifiClient.StartLoginChallenge(ctx, preferMode)
	if err != nil {
		return nil, err
	}
	token, err := storage.RandomToken()
	if err != nil {
		return nil, err
	}
	ch.Token = token
	state.Token = token

	s.wifiPool.put(token, state)
	return ch, nil
}

// RefreshWifiLogin continues a failed WiFi login on the preserved server session
// (e.g. when Dr.COM reveals a captcha after a failed attempt) or refreshes an active
// captcha PNG in-place without resetting server-side trytimes state.
func (s *Service) RefreshWifiLogin(ctx context.Context, preferMode, prevToken string) (*domain.WifiLoginChallenge, error) {
	mode := strings.TrimSpace(preferMode)
	prev := strings.TrimSpace(prevToken)
	if prev != "" {
		if nextCh, ok := s.wifiRetryPool.take(prev); ok && nextCh != nil {
			if mode == "" || nextCh.Mode == mode {
				if _, exists := s.wifiPool.get(nextCh.Token); exists {
					return nextCh, nil
				}
			}
		}
		if state, ok := s.wifiPool.take(prev); ok && state != nil {
			if state.CaptchaRequired && (mode == "" || state.Mode == mode) {
				ch, nextState, err := s.wifiClient.RefreshChallengeCaptcha(ctx, state)
				if err == nil && ch != nil && nextState != nil {
					token, tokErr := storage.RandomToken()
					if tokErr != nil {
						return nil, tokErr
					}
					ch.Token = token
					nextState.Token = token
					s.wifiPool.put(token, nextState)
					return ch, nil
				}
				if ctx.Err() != nil {
					return nil, ctx.Err()
				}
			}
		}
	}
	return s.StartWifiLogin(ctx, preferMode)
}

// VerifyWifiLogin completes Campus WiFi login and atomically merges WiFi credentials into SQLite
// without overwriting concurrent BYYT session updates.
func (s *Service) VerifyWifiLogin(ctx context.Context, sessionKey, token, account, password, captchaCode string, remember bool) (*domain.AuthStatus, error) {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	account = strings.TrimSpace(account)
	var (
		passwordPlain string
		passwordMD5   string
	)
	if password != "" {
		passwordPlain = password
		passwordMD5 = wifi.HashPassword(password)
	} else if sess != nil && (strings.TrimSpace(sess.WifiPasswordMD5) != "" || sess.WifiPassword != "") && (account == "" || strings.EqualFold(account, sess.WifiAccount)) {
		passwordPlain = sess.WifiPassword
		passwordMD5 = sess.WifiPasswordMD5
		if passwordMD5 == "" && passwordPlain != "" {
			passwordMD5 = wifi.HashPassword(passwordPlain)
		}
		if account == "" {
			account = sess.WifiAccount
		}
	} else {
		return nil, fmt.Errorf("%w: 请输入校园网密码", domain.ErrInvalidInput)
	}
	if account == "" {
		return nil, fmt.Errorf("%w: 请输入上网账号", domain.ErrInvalidInput)
	}

	// Check WebVPN plaintext requirement before consuming the challenge token so the user can enter their password immediately.
	if preview, exists := s.wifiPool.get(token); exists && preview != nil && preview.value != nil && preview.value.WebVPNAuthPending && passwordPlain == "" {
		return nil, fmt.Errorf("%w: 校外 WebVPN 首次登录需要输入校园网密码", domain.ErrInvalidInput)
	}

	state, ok := s.wifiPool.take(token)
	if !ok || state == nil {
		return nil, errors.New("校园网验证码已过期，请刷新后重试")
	}

	cookie, mode, err := s.wifiClient.VerifyLoginWithCredentials(ctx, state, account, passwordPlain, passwordMD5, captchaCode)
	if err != nil {
		var loginErr *wifi.LoginFailedError
		if errors.As(err, &loginErr) && loginErr.NextChallenge != nil && loginErr.NextState != nil {
			if nextToken, tokErr := storage.RandomToken(); tokErr == nil {
				nextCh := *loginErr.NextChallenge
				nextCh.Token = nextToken
				nextState := *loginErr.NextState
				nextState.Token = nextToken
				s.wifiPool.put(nextToken, &nextState)
				s.wifiRetryPool.put(token, &nextCh)
			}
		}
		return nil, err
	}

	var clearDashSnapshot bool
	err = s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			cur = &storage.StoredSession{TokenHash: sessionKey}
		}
		if cur.WifiAccount == "" || !strings.EqualFold(cur.WifiAccount, account) {
			clearDashSnapshot = true
		}
		cur.WifiCookie = cookie
		cur.WifiMode = mode
		if remember {
			cur.WifiAccount = account
			cur.WifiPasswordMD5 = passwordMD5
			cur.WifiPassword = passwordPlain
		} else {
			cur.WifiAccount = ""
			cur.WifiPasswordMD5 = ""
			cur.WifiPassword = ""
		}
		cur.LastSeenAt = s.now()
		return cur, nil
	})
	if err != nil {
		return nil, err
	}
	s.bumpWifiGen(sessionKey)
	if clearDashSnapshot {
		_ = s.store.DeleteSnapshot(ctx, sessionKey, keyWifiDashboard)
	}
	return s.AuthStatus(ctx, sessionKey)
}

// LogoutWifi clears the active Campus WiFi session cookie and cached WiFi snapshot
// while preserving remembered credentials if opted in and leaving BYYT intact.
func (s *Service) LogoutWifi(ctx context.Context, sessionKey string) error {
	s.bumpWifiGen(sessionKey)

	err := s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			return nil, errSkipUpdate
		}
		cur.WifiCookie = ""
		if len(cur.ByytCookies) == 0 && strings.TrimSpace(cur.WifiPasswordMD5) == "" && cur.WifiPassword == "" {
			return nil, nil // atomically deletes session and all snapshots
		}
		return cur, nil
	})
	if err != nil && !errors.Is(err, errSkipUpdate) {
		return err
	}
	s.bumpWifiGen(sessionKey)
	return s.store.DeleteSnapshot(ctx, sessionKey, keyWifiDashboard)
}

// ForgetWifiCredentials atomically removes saved Campus WiFi account/password from encrypted storage.
func (s *Service) ForgetWifiCredentials(ctx context.Context, sessionKey string) error {
	s.bumpWifiGen(sessionKey)

	err := s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			return nil, errSkipUpdate
		}
		cur.WifiAccount = ""
		cur.WifiPasswordMD5 = ""
		cur.WifiPassword = ""
		if len(cur.ByytCookies) == 0 && strings.TrimSpace(cur.WifiCookie) == "" {
			return nil, nil
		}
		return cur, nil
	})
	if err != nil && !errors.Is(err, errSkipUpdate) {
		return err
	}
	s.bumpWifiGen(sessionKey)
	return nil
}

// reloginWifiSingleFlight coalesces concurrent silent WiFi re-logins for the same sessionKey
// and verifies session generation/credentials atomically before persisting the new cookie.
func (s *Service) reloginWifiSingleFlight(
	ctx context.Context,
	sessionKey string,
	startGen uint64,
	mode, account, passwordPlain, passwordMD5 string,
) (string, string, error) {
	flightKey := fmt.Sprintf("%s:%d", sessionKey, startGen)
	s.wifiReloginMu.Lock()
	if call, ok := s.wifiReloginCall[flightKey]; ok {
		s.wifiReloginMu.Unlock()
		select {
		case <-call.done:
			return call.cookie, call.mode, call.err
		case <-ctx.Done():
			return "", "", ctx.Err()
		}
	}
	call := &wifiReloginFlight{done: make(chan struct{})}
	s.wifiReloginCall[flightKey] = call
	s.wifiReloginMu.Unlock()

	_, releaseFlight := s.acquireWifiGen(sessionKey)
	go func() {
		defer releaseFlight()
		flightCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
		defer cancel()

		cookie, newMode, err := s.executeSilentWifiRelogin(flightCtx, sessionKey, startGen, mode, account, passwordPlain, passwordMD5)
		call.cookie = cookie
		call.mode = newMode
		call.err = err
		close(call.done)

		s.wifiReloginMu.Lock()
		if s.wifiReloginCall[flightKey] == call {
			delete(s.wifiReloginCall, flightKey)
		}
		s.wifiReloginMu.Unlock()
	}()

	select {
	case <-call.done:
		return call.cookie, call.mode, call.err
	case <-ctx.Done():
		return "", "", ctx.Err()
	}
}

func (s *Service) executeSilentWifiRelogin(
	ctx context.Context,
	sessionKey string,
	startGen uint64,
	mode, account, passwordPlain, passwordMD5 string,
) (string, string, error) {
	ch, state, chErr := s.wifiClient.StartLoginChallenge(ctx, mode)
	if chErr != nil {
		if domain.IsUnavailable(chErr) {
			return "", "", chErr
		}
		return "", "", domain.ErrSessionExpired
	}
	if ch.CaptchaRequired || (state.WebVPNAuthPending && passwordPlain == "") {
		return "", "", domain.ErrSessionExpired
	}

	newCookie, newMode, loginErr := s.wifiClient.VerifyLoginWithCredentials(ctx, state, account, passwordPlain, passwordMD5, "")
	if loginErr != nil {
		if domain.IsUnavailable(loginErr) {
			return "", "", loginErr
		}
		var lf *wifi.LoginFailedError
		if errors.As(loginErr, &lf) && lf.NextChallenge != nil && lf.NextChallenge.CaptchaRequired && !strings.Contains(lf.Message, "密码") {
			return "", "", domain.ErrSessionExpired
		}
		_ = s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
			if !s.isWifiGenCurrent(sessionKey, startGen) || cur == nil {
				return nil, errSkipUpdate
			}
			if !strings.EqualFold(cur.WifiAccount, account) || cur.WifiPasswordMD5 != passwordMD5 {
				return nil, errSkipUpdate
			}
			cur.WifiCookie = ""
			return cur, nil
		})
		return "", "", errors.New("已记住的校园网密码可能已变更，请重新输入密码登录")
	}

	stale := false
	err := s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if !s.isWifiGenCurrent(sessionKey, startGen) || cur == nil || strings.TrimSpace(cur.WifiCookie) == "" {
			stale = true
			return nil, errSkipUpdate
		}
		if !strings.EqualFold(cur.WifiAccount, account) || cur.WifiPasswordMD5 != passwordMD5 {
			stale = true
			return nil, errSkipUpdate
		}
		cur.WifiCookie = newCookie
		cur.WifiMode = newMode
		cur.LastSeenAt = s.now()
		return cur, nil
	})
	if stale {
		return "", "", domain.ErrSessionExpired
	}
	if err != nil && !errors.Is(err, errSkipUpdate) {
		return "", "", err
	}
	return newCookie, newMode, nil
}

// GetWifiDashboard fetches live campus network telemetry with single-flight automatic silent re-login
// (when credentials are remembered and no captcha is required) and offline fallback on transient unavailability.
func (s *Service) GetWifiDashboard(ctx context.Context, sessionKey string, year int) (*domain.WifiDashboard, error) {
	startGen, releaseGen := s.acquireWifiGen(sessionKey)
	defer releaseGen()

	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil || strings.TrimSpace(sess.WifiCookie) == "" {
		return nil, domain.ErrSessionExpired
	}

	dash, err := s.wifiClient.FetchDashboard(ctx, sess.WifiCookie, sess.WifiMode, year)
	if err == nil {
		if s.isWifiGenCurrent(sessionKey, startGen) {
			_ = s.store.SaveSnapshot(ctx, sessionKey, keyWifiDashboard, dash)
		}
		return dash, nil
	}

	if domain.IsSessionExpired(err) && strings.TrimSpace(sess.WifiAccount) != "" && (strings.TrimSpace(sess.WifiPasswordMD5) != "" || sess.WifiPassword != "") {
		newCookie, newMode, reloginErr := s.reloginWifiSingleFlight(ctx, sessionKey, startGen, sess.WifiMode, sess.WifiAccount, sess.WifiPassword, sess.WifiPasswordMD5)
		if reloginErr == nil {
			dash, err = s.wifiClient.FetchDashboard(ctx, newCookie, newMode, year)
			if err == nil {
				if s.isWifiGenCurrent(sessionKey, startGen) {
					_ = s.store.SaveSnapshot(ctx, sessionKey, keyWifiDashboard, dash)
				}
				return dash, nil
			}
		} else {
			err = reloginErr
		}
	}

	if domain.IsUnavailable(err) && s.isWifiGenCurrent(sessionKey, startGen) {
		var cached domain.WifiDashboard
		if found, updatedAt, cErr := s.store.LoadSnapshot(ctx, sessionKey, keyWifiDashboard, &cached); cErr == nil && found {
			cached.Offline = true
			cached.CachedAt = updatedAt.Unix()
			return &cached, nil
		}
	}
	return nil, err
}

// UnbindWifiMAC unbinds a MAC address on the campus network (strictly no auto-retry).
func (s *Service) UnbindWifiMAC(ctx context.Context, sessionKey, mac string) error {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return err
	}
	if sess == nil || strings.TrimSpace(sess.WifiCookie) == "" {
		return domain.ErrSessionExpired
	}
	return s.wifiClient.UnbindMAC(ctx, sess.WifiCookie, sess.WifiMode, mac)
}
