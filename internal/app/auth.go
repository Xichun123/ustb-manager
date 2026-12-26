package app

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
	"ustb-manager/core/sso"
	"ustb-manager/core/storage"
)

// AuthStatus returns the current authentication status for sessionKey.
func (s *Service) AuthStatus(ctx context.Context, sessionKey string) (*domain.AuthStatus, error) {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil {
		return &domain.AuthStatus{Mode: s.opts.Mode}, nil
	}
	wifiSaved := strings.TrimSpace(sess.WifiAccount) != "" && strings.TrimSpace(sess.WifiPasswordMD5) != ""
	savedAccount := ""
	if wifiSaved {
		savedAccount = sess.WifiAccount
	}
	return &domain.AuthStatus{
		Authenticated:     len(sess.ByytCookies) > 0,
		StudentID:         sess.StudentID,
		StudentName:       sess.StudentName,
		WifiAuthenticated: strings.TrimSpace(sess.WifiCookie) != "",
		WifiMode:          sess.WifiMode,
		WifiSaved:         wifiSaved,
		WifiSavedAccount:  savedAccount,
		Mode:              s.opts.Mode,
	}, nil
}

// StartQRLogin starts a WeChat QR login flow and returns the QR image and challenge ID.
func (s *Service) StartQRLogin(ctx context.Context) (*domain.QRChallenge, error) {
	client, err := sso.NewClient(s.opts.SSOBaseURL, s.opts.SISBaseURL, s.opts.HTTPClient)
	if err != nil {
		return nil, err
	}
	redirectURI := strings.TrimRight(s.opts.BYYTBaseURL, "/") + "/oauth/login/code"
	ch, err := client.StartQR(ctx, sso.BYYTClientID, redirectURI)
	if err != nil {
		return nil, err
	}
	id, err := storage.RandomToken()
	if err != nil {
		return nil, err
	}
	ch.ChallengeID = id

	s.qrPool.put(id, &qrPending{client: client, challenge: ch})
	return ch, nil
}

// PollQRLogin polls a QR login challenge; upon confirmation it automatically activates and persists the BYYT session.
// Concurrent polls for the same challengeID serialize per challenge so CompleteQR executes at most once.
func (s *Service) PollQRLogin(ctx context.Context, sessionKey, challengeID string) (*domain.QRPollResult, error) {
	item, ok := s.qrPool.get(challengeID)
	if !ok {
		return &domain.QRPollResult{Status: "expired", Message: "二维码会话已过期，请重新获取"}, nil
	}

	item.mu.Lock()
	defer item.mu.Unlock()

	if item.consumed {
		if item.value.completedResult != nil && item.value.completedSessionKey == sessionKey {
			res := *item.value.completedResult
			return &res, nil
		}
		return &domain.QRPollResult{Status: "expired", Message: "二维码会话已过期，请重新获取"}, nil
	}

	res, err := item.value.client.PollQR(ctx, item.value.challenge.SID)
	if err != nil {
		return nil, err
	}
	if res.Status == "expired" {
		item.consumed = true
		s.qrPool.delete(challengeID)
		return res, nil
	}
	if res.Status != "confirmed" {
		return res, nil
	}

	if err := item.value.client.CompleteQR(ctx, item.value.challenge, res.AuthCode); err != nil {
		return nil, err
	}
	cookies := item.value.client.CookiesFor(s.opts.BYYTBaseURL)
	if len(cookies) == 0 {
		return nil, errors.New("微信扫码已确认，但未获取到教务系统会话 Cookie")
	}

	if err := s.activateByytSession(ctx, sessionKey, cookies); err != nil {
		return nil, err
	}

	completed := *res
	item.value.completedResult = &completed
	item.value.completedSessionKey = sessionKey
	item.consumed = true
	s.qrPool.delete(challengeID)
	return res, nil
}

// StartSMSLogin starts an SMS login flow and fetches block-puzzle captcha images.
func (s *Service) StartSMSLogin(ctx context.Context) (*domain.SMSChallenge, error) {
	client, err := sso.NewClient(s.opts.SSOBaseURL, s.opts.SISBaseURL, s.opts.HTTPClient)
	if err != nil {
		return nil, err
	}
	redirectURI := strings.TrimRight(s.opts.BYYTBaseURL, "/") + "/oauth/login/code"
	ch, err := client.StartSMS(ctx, sso.BYYTClientID, redirectURI)
	if err != nil {
		return nil, err
	}
	id, err := storage.RandomToken()
	if err != nil {
		return nil, err
	}
	ch.ChallengeID = id

	s.smsPool.put(id, &smsPending{client: client, challenge: ch})
	return ch, nil
}

// SendSMSCode submits the slider puzzle coordinates and sends an SMS verification code.
func (s *Service) SendSMSCode(ctx context.Context, challengeID, phone string, x, y int) error {
	item, ok := s.smsPool.get(challengeID)
	if !ok {
		return errors.New("滑块验证会话已过期，请刷新拼图")
	}
	item.mu.Lock()
	defer item.mu.Unlock()
	if item.consumed {
		return errors.New("滑块验证会话已过期，请刷新拼图")
	}
	return item.value.client.SendSMSCode(ctx, item.value.challenge, phone, x, y)
}

// VerifySMSLogin verifies the SMS code and persists the authenticated BYYT session.
func (s *Service) VerifySMSLogin(ctx context.Context, sessionKey, challengeID, phone, smsCode string) (*domain.AuthStatus, error) {
	item, ok := s.smsPool.get(challengeID)
	if !ok {
		return nil, errors.New("短信登录会话已过期，请重新获取验证码")
	}

	item.mu.Lock()
	defer item.mu.Unlock()

	if item.consumed {
		return nil, errors.New("短信登录会话已过期，请重新获取验证码")
	}
	if err := item.value.client.VerifySMS(ctx, item.value.challenge, sso.BYYTClientID, phone, smsCode); err != nil {
		return nil, err
	}
	cookies := item.value.client.CookiesFor(s.opts.BYYTBaseURL)
	if len(cookies) == 0 {
		return nil, errors.New("短信认证通过，但未获取到教务系统会话 Cookie")
	}
	if err := s.activateByytSession(ctx, sessionKey, cookies); err != nil {
		return nil, err
	}
	item.consumed = true
	s.smsPool.delete(challengeID)
	return s.AuthStatus(ctx, sessionKey)
}

// ImportByytCookies allows advanced users to paste raw BYYT Cookie header strings and verify immediately.
func (s *Service) ImportByytCookies(ctx context.Context, sessionKey, rawCookie string) (*domain.AuthStatus, error) {
	parsed := parseRawCookieHeader(rawCookie)
	if len(parsed) == 0 {
		return nil, fmt.Errorf("%w: 请粘贴有效的 Cookie 字符串", domain.ErrInvalidInput)
	}
	if err := s.activateByytSession(ctx, sessionKey, parsed); err != nil {
		return nil, err
	}
	return s.AuthStatus(ctx, sessionKey)
}

func (s *Service) activateByytSession(ctx context.Context, sessionKey string, cookies map[string]string) error {
	provider := byyt.NewMemoryCookieProvider(cookies)
	tempClient := byyt.NewClient(s.opts.BYYTBaseURL, provider, s.opts.HTTPClient)
	profile, err := tempClient.GetProfile(ctx)
	if err != nil {
		return fmt.Errorf("校验教务登录态失败: %w", err)
	}
	// Preserve any Set-Cookie rotation received during the initial profile check.
	effectiveCookies := provider.ByytCookies()
	if len(effectiveCookies) == 0 {
		effectiveCookies = cookies
	}

	unlock := s.sessionGate.lock(sessionKey)
	defer unlock()

	// Evict any earlier account's client before updating storage so late in-flight responses cannot write back.
	s.clients.delete(sessionKey)

	var prevStudentID string
	err = s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			cur = &storage.StoredSession{TokenHash: sessionKey}
		}
		prevStudentID = cur.StudentID
		cur.StudentID = profile.StudentID
		cur.StudentName = profile.Name
		cur.ByytCookies = effectiveCookies
		cur.LastSeenAt = s.now()
		return cur, nil
	})
	if err != nil {
		return err
	}
	if prevStudentID != profile.StudentID {
		if err := s.store.ClearAcademicSnapshots(ctx, sessionKey, keyWifiDashboard); err != nil {
			return err
		}
	}
	_ = s.store.SaveSnapshot(ctx, sessionKey, keyProfile, profile)
	return nil
}

// LogoutByyt clears BYYT cookies and cached academic snapshots for sessionKey while leaving WiFi intact.
func (s *Service) LogoutByyt(ctx context.Context, sessionKey string) error {
	unlock := s.sessionGate.lock(sessionKey)
	defer unlock()

	s.clients.delete(sessionKey)

	keepSession := false
	err := s.store.UpdateSession(ctx, sessionKey, func(cur *storage.StoredSession) (*storage.StoredSession, error) {
		if cur == nil {
			return nil, errSkipUpdate
		}
		cur.ByytCookies = nil
		cur.StudentID = ""
		cur.StudentName = ""
		if strings.TrimSpace(cur.WifiCookie) == "" && strings.TrimSpace(cur.WifiPasswordMD5) == "" {
			return nil, nil // atomically deletes session and all snapshots
		}
		keepSession = true
		return cur, nil
	})
	if err != nil && !errors.Is(err, errSkipUpdate) {
		return err
	}
	if keepSession {
		return s.store.ClearAcademicSnapshots(ctx, sessionKey, keyWifiDashboard)
	}
	return nil
}

func parseRawCookieHeader(raw string) map[string]string {
	out := make(map[string]string)
	for _, part := range strings.Split(raw, ";") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		k, v, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if k != "" && v != "" {
			out[k] = v
		}
	}
	return out
}
