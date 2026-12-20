package app

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"time"

	"ustb-manager/core/byyt"
	"ustb-manager/core/domain"
	"ustb-manager/core/sso"
	"ustb-manager/core/storage"
	"ustb-manager/core/wifi"
)

// Options customizes upstream endpoints for testing or custom environments.
type Options struct {
	Mode              string // "client-direct" or "web-server"
	SSOBaseURL        string
	SISBaseURL        string
	BYYTBaseURL       string
	WifiDirectBaseURL string
	WifiWebVPNBaseURL string
	WifiPortalURL     string
	HTTPClient        *http.Client
}

type qrPending struct {
	client    *sso.Client
	challenge *domain.QRChallenge
	createdAt time.Time
}

type smsPending struct {
	client    *sso.Client
	challenge *domain.SMSChallenge
	createdAt time.Time
}

// Service is the unified application facade shared by both the local MyGo client and the lightweight web server.
type Service struct {
	opts  Options
	store *storage.Store

	mu          sync.RWMutex
	byytClients map[string]*byyt.Client
	qrPending   map[string]*qrPending
	smsPending  map[string]*smsPending
	wifiPending map[string]*wifi.ChallengeState
	wifiClient  *wifi.Client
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
		opts.HTTPClient = &http.Client{Timeout: 25 * time.Second}
	}
	wc := wifi.NewClient(opts.WifiDirectBaseURL, opts.WifiWebVPNBaseURL, opts.HTTPClient)
	if strings.TrimSpace(opts.WifiPortalURL) != "" {
		wc.PortalURL = strings.TrimSpace(opts.WifiPortalURL)
	}
	return &Service{
		opts:        opts,
		store:       store,
		byytClients: make(map[string]*byyt.Client),
		qrPending:   make(map[string]*qrPending),
		smsPending:  make(map[string]*smsPending),
		wifiPending: make(map[string]*wifi.ChallengeState),
		wifiClient:  wc,
	}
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

func (s *Service) loadOrEmptySession(ctx context.Context, sessionKey string) (*storage.StoredSession, error) {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil {
		return &storage.StoredSession{
			TokenHash:   sessionKey,
			ByytCookies: map[string]string{},
		}, nil
	}
	if sess.ByytCookies == nil {
		sess.ByytCookies = map[string]string{}
	}
	return sess, nil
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
		a.cookies[k] = v
	}
	snapshot := make(map[string]string, len(a.cookies))
	for k, v := range a.cookies {
		snapshot[k] = v
	}
	a.mu.Unlock()

	a.svc.mu.RLock()
	defer a.svc.mu.RUnlock()
	if a.svc.byytClients[a.sessionKey] != a.client {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	sess, err := a.svc.store.LoadSession(ctx, a.sessionKey)
	if err == nil && sess != nil && len(sess.ByytCookies) > 0 {
		sess.ByytCookies = snapshot
		sess.LastSeenAt = time.Now()
		_ = a.svc.store.SaveSession(ctx, sess)
	}
}

func (s *Service) byytClientFor(ctx context.Context, sessionKey string) (*byyt.Client, *storage.StoredSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, nil, err
	}
	if sess == nil || len(sess.ByytCookies) == 0 {
		return nil, nil, domain.ErrSessionExpired
	}

	if existing, ok := s.byytClients[sessionKey]; ok {
		return existing, sess, nil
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
	s.byytClients[sessionKey] = c
	return c, sess, nil
}

// Save only results for the still-active login. The same local key can be
// reused while a request from a previous account is completing.
func (s *Service) saveByytSnapshot(ctx context.Context, sessionKey string, c *byyt.Client, key string, value any) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.byytClients[sessionKey] == c {
		_ = s.store.SaveSnapshot(ctx, sessionKey, key, value)
	}
}

func (s *Service) resetByytClientLocked(sessionKey string) {
	if c, ok := s.byytClients[sessionKey]; ok {
		c.ClearShortCache()
		delete(s.byytClients, sessionKey)
	}
}

func (s *Service) purgeStaleChallengesLocked() {
	cutoff := time.Now().Add(-10 * time.Minute)
	for k, v := range s.qrPending {
		if v.createdAt.Before(cutoff) {
			delete(s.qrPending, k)
		}
	}
	for k, v := range s.smsPending {
		if v.createdAt.Before(cutoff) {
			delete(s.smsPending, k)
		}
	}
	for k, v := range s.wifiPending {
		if v.CreatedAt.Before(cutoff) {
			delete(s.wifiPending, k)
		}
	}
}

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
	client, err := sso.NewClient(s.opts.SSOBaseURL, s.opts.SISBaseURL, nil)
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

	s.mu.Lock()
	s.purgeStaleChallengesLocked()
	s.qrPending[id] = &qrPending{client: client, challenge: ch, createdAt: time.Now()}
	s.mu.Unlock()
	return ch, nil
}

// PollQRLogin polls a QR login challenge; upon confirmation it automatically activates and persists the BYYT session.
func (s *Service) PollQRLogin(ctx context.Context, sessionKey, challengeID string) (*domain.QRPollResult, error) {
	s.mu.Lock()
	pending := s.qrPending[challengeID]
	s.mu.Unlock()
	if pending == nil {
		return &domain.QRPollResult{Status: "expired", Message: "二维码会话已过期，请重新获取"}, nil
	}

	res, err := pending.client.PollQR(ctx, pending.challenge.SID)
	if err != nil {
		return nil, err
	}
	if res.Status == "expired" {
		s.mu.Lock()
		delete(s.qrPending, challengeID)
		s.mu.Unlock()
		return res, nil
	}
	if res.Status != "confirmed" {
		return res, nil
	}

	if err := pending.client.CompleteQR(ctx, pending.challenge, res.AuthCode); err != nil {
		return nil, err
	}
	cookies := pending.client.CookiesFor(s.opts.BYYTBaseURL)
	if len(cookies) == 0 {
		return nil, errors.New("微信扫码已确认，但未获取到教务系统会话 Cookie")
	}

	if err := s.activateByytSession(ctx, sessionKey, cookies); err != nil {
		return nil, err
	}

	s.mu.Lock()
	delete(s.qrPending, challengeID)
	s.mu.Unlock()
	return res, nil
}

// StartSMSLogin starts an SMS login flow and fetches block-puzzle captcha images.
func (s *Service) StartSMSLogin(ctx context.Context) (*domain.SMSChallenge, error) {
	client, err := sso.NewClient(s.opts.SSOBaseURL, s.opts.SISBaseURL, nil)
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

	s.mu.Lock()
	s.purgeStaleChallengesLocked()
	s.smsPending[id] = &smsPending{client: client, challenge: ch, createdAt: time.Now()}
	s.mu.Unlock()
	return ch, nil
}

// SendSMSCode submits the slider puzzle coordinates and sends an SMS verification code.
func (s *Service) SendSMSCode(ctx context.Context, challengeID, phone string, x, y int) error {
	s.mu.Lock()
	pending := s.smsPending[challengeID]
	s.mu.Unlock()
	if pending == nil {
		return errors.New("滑块验证会话已过期，请刷新拼图")
	}
	return pending.client.SendSMSCode(ctx, pending.challenge, phone, x, y)
}

// VerifySMSLogin verifies the SMS code and persists the authenticated BYYT session.
func (s *Service) VerifySMSLogin(ctx context.Context, sessionKey, challengeID, phone, smsCode string) (*domain.AuthStatus, error) {
	s.mu.Lock()
	pending := s.smsPending[challengeID]
	s.mu.Unlock()
	if pending == nil {
		return nil, errors.New("短信登录会话已过期，请重新获取验证码")
	}
	if err := pending.client.VerifySMS(ctx, pending.challenge, sso.BYYTClientID, phone, smsCode); err != nil {
		return nil, err
	}
	cookies := pending.client.CookiesFor(s.opts.BYYTBaseURL)
	if len(cookies) == 0 {
		return nil, errors.New("短信认证通过，但未获取到教务系统会话 Cookie")
	}
	if err := s.activateByytSession(ctx, sessionKey, cookies); err != nil {
		return nil, err
	}
	s.mu.Lock()
	delete(s.smsPending, challengeID)
	s.mu.Unlock()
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
	tempClient := byyt.NewClient(s.opts.BYYTBaseURL, byyt.NewMemoryCookieProvider(cookies), s.opts.HTTPClient)
	profile, err := tempClient.GetProfile(ctx)
	if err != nil {
		return fmt.Errorf("校验教务登录态失败: %w", err)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	sess, err := s.loadOrEmptySession(ctx, sessionKey)
	if err != nil {
		return err
	}
	// A local session key can be reused when signing in with another account.
	if sess.StudentID != profile.StudentID {
		if err := s.store.ClearAcademicSnapshots(ctx, sessionKey); err != nil {
			return err
		}
	}
	sess.StudentID = profile.StudentID
	sess.StudentName = profile.Name
	sess.ByytCookies = cookies
	sess.LastSeenAt = time.Now()
	if err := s.store.SaveSession(ctx, sess); err != nil {
		return err
	}
	_ = s.store.SaveSnapshot(ctx, sessionKey, "profile", profile)
	s.resetByytClientLocked(sessionKey)
	return nil
}

// LogoutByyt clears BYYT cookies and cached academic snapshots for sessionKey.
func (s *Service) LogoutByyt(ctx context.Context, sessionKey string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.resetByytClientLocked(sessionKey)
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil || sess == nil {
		return err
	}
	sess.ByytCookies = nil
	sess.StudentID = ""
	sess.StudentName = ""
	if strings.TrimSpace(sess.WifiCookie) == "" && strings.TrimSpace(sess.WifiPasswordMD5) == "" {
		if err := s.store.DeleteSession(ctx, sessionKey); err != nil {
			return err
		}
		return s.store.ClearSnapshots(ctx, sessionKey)
	}
	if err := s.store.SaveSession(ctx, sess); err != nil {
		return err
	}
	return s.store.ClearAcademicSnapshots(ctx, sessionKey)
}

// GetProfile returns the user profile, falling back to offline SQLite snapshot on transient unavailability.
func (s *Service) GetProfile(ctx context.Context, sessionKey string) (*domain.UserProfile, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	res, err := boundedRead(ctx, c.GetProfile)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, "profile", res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.UserProfile
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, "profile", &cached); cErr == nil && found {
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetTerms(ctx context.Context, sessionKey string) ([]domain.TermOption, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	res, err := boundedRead(ctx, c.GetTerms)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, "terms", res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached []domain.TermOption
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, "terms", &cached); cErr == nil && found {
			return cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetAcademicContext(ctx context.Context, sessionKey, dateStr string) (*domain.AcademicContext, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	onDate := time.Now()
	if strings.TrimSpace(dateStr) != "" {
		if parsed, pErr := time.Parse("2006-01-02", strings.TrimSpace(dateStr)); pErr == nil {
			onDate = parsed
		}
	}
	res, err := boundedRead(ctx, func(query context.Context) (*domain.AcademicContext, error) {
		return c.GetAcademicContext(query, onDate)
	})
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, "academic_context", res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.AcademicContext
		// Manual term pickers can open at the last known term even on a new day.
		// A query for a specific date must never substitute another date.
		found, _, cacheErr := s.store.LoadSnapshot(ctx, sessionKey, "academic_context", &cached)
		if cacheErr == nil && found && (dateStr == "" || cached.Date == onDate.Format(time.DateOnly)) {
			cached.Offline = true
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetCalendarMonth(ctx context.Context, sessionKey, term string, month int) (*domain.CalendarMonth, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := fmt.Sprintf("calendar:%s:%d", term, month)
	res, err := c.GetCalendarMonth(ctx, term, month)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.CalendarMonth
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetSchedule(ctx context.Context, sessionKey, year, semester string, week *int, kind domain.ScheduleKind) (*domain.ScheduleResult, error) {
	if kind == "" {
		kind = domain.SchedulePersonal
	}
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := scheduleKey(year, semester, week)
	// Older recommendation snapshots included rows with no corresponding grid cell.
	switch kind {
	case domain.ScheduleRecommended:
		cacheKey = "recommended-grid:" + cacheKey
	case domain.ScheduleCart:
		cacheKey = "cart:" + cacheKey
	}
	res, err := boundedRead(ctx, func(query context.Context) (*domain.ScheduleResult, error) {
		return c.GetSchedule(query, year, semester, week, kind)
	})
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.ScheduleResult
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			cached.Offline = true
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetGrades(ctx context.Context, sessionKey, year, semester, keyword string, page, pageSize int) (*domain.GradePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := fmt.Sprintf("grades:%s:%s:%s:%d:%d", year, semester, keyword, page, pageSize)
	res, err := c.GetGrades(ctx, year, semester, keyword, page, pageSize)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.GradePage
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetGradeSummary(ctx context.Context, sessionKey string) (*domain.GradeSummary, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	res, err := boundedRead(ctx, c.GetGradeSummary)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, "grade_summary", res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.GradeSummary
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, "grade_summary", &cached); cErr == nil && found {
			cached.Offline = true
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetGradeComponents(ctx context.Context, sessionKey, taskID, gradeID string) ([]domain.GradeComponent, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.GetGradeComponents(ctx, taskID, gradeID)
}

func (s *Service) GetExams(ctx context.Context, sessionKey, year, semester string) ([]domain.ExamItem, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := fmt.Sprintf("exams:%s-%s", year, semester)
	res, err := c.GetExams(ctx, year, semester)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached []domain.ExamItem
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			return cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetNotices(ctx context.Context, sessionKey string, page, pageSize int) (*domain.NoticePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	res, err := boundedRead(ctx, func(query context.Context) (*domain.NoticePage, error) {
		return c.GetNotices(query, page, pageSize)
	})
	if err == nil {
		if page == 1 {
			s.saveByytSnapshot(ctx, sessionKey, c, "notices:page1", res)
		}
		return res, nil
	}
	if page == 1 && domain.IsUnavailable(err) {
		var cached domain.NoticePage
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, "notices:page1", &cached); cErr == nil && found {
			cached.Offline = true
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetNoticeArticle(ctx context.Context, sessionKey, rawURL string) (*domain.NoticeArticle, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.FetchNoticeArticle(ctx, rawURL)
}

func (s *Service) GetProgress(ctx context.Context, sessionKey, cutoffTerm string) (*domain.ProgressSnapshot, error) {
	c, sess, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := "progress:" + cutoffTerm
	res, err := c.GetProgress(ctx, sess.StudentID, cutoffTerm)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.ProgressSnapshot
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetProgressCourses(ctx context.Context, sessionKey string, q domain.ProgressCourseQuery) (*domain.ProgressCoursePage, error) {
	c, sess, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	key := fmt.Sprintf("progress-courses:%s:%d:%s", q.Kind, q.Page, q.ID)
	res, err := c.GetProgressCourses(ctx, sess.StudentID, q)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, key, res)
	} else if domain.IsUnavailable(err) {
		var cached domain.ProgressCoursePage
		if found, _, cacheErr := s.store.LoadSnapshot(ctx, sessionKey, key, &cached); cacheErr == nil && found {
			return &cached, nil
		}
	}
	return res, err
}

func (s *Service) GetWarnings(ctx context.Context, sessionKey, term string) (*domain.AcademicWarning, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	cacheKey := "warnings:" + term
	res, err := c.GetWarnings(ctx, term)
	if err == nil {
		s.saveByytSnapshot(ctx, sessionKey, c, cacheKey, res)
		return res, nil
	}
	if domain.IsUnavailable(err) {
		var cached domain.AcademicWarning
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, cacheKey, &cached); cErr == nil && found {
			return &cached, nil
		}
	}
	return nil, err
}

func (s *Service) GetSelectionContext(ctx context.Context, sessionKey string) (*domain.SelectionContext, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.GetSelectionContext(ctx)
}

func (s *Service) QueryAvailableCourses(ctx context.Context, sessionKey string, q domain.SelectionQuery) (*domain.SelectionCoursePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QueryAvailableCourses(ctx, nil, q)
}

func (s *Service) QuerySelectedCourses(ctx context.Context, sessionKey string) (*domain.SelectionCoursePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QuerySelectedCourses(ctx, nil)
}

func (s *Service) QueryCart(ctx context.Context, sessionKey, methodCode string) (*domain.SelectionCoursePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QueryCart(ctx, nil, methodCode)
}

func (s *Service) QuerySelectionLogs(ctx context.Context, sessionKey string) ([]domain.SelectionLogItem, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QuerySelectionLogs(ctx, nil)
}

func (s *Service) PreflightCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.PreflightResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.PreflightCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) SelectCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.SelectCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) AddToCart(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.AddToCart(ctx, nil, methodCode, actionID)
}

func (s *Service) DropCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.DropCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) RemoveFromCart(ctx context.Context, sessionKey, methodCode string, actionIDs []string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.RemoveFromCart(ctx, nil, methodCode, actionIDs)
}

func (s *Service) SubmitCart(ctx context.Context, sessionKey, methodCode string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.SubmitCart(ctx, nil, methodCode)
}

// GetWifiPortalStatus probes the on-campus Dr.COM gateway (202.204.48.66) without requiring a password.
func (s *Service) GetWifiPortalStatus(ctx context.Context) *domain.WifiPortalStatus {
	return s.wifiClient.FetchPortalStatus(ctx)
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

	s.mu.Lock()
	s.purgeStaleChallengesLocked()
	s.wifiPending[token] = state
	s.mu.Unlock()
	return ch, nil
}

// VerifyWifiLogin completes Campus WiFi login and encrypts the resulting session into SQLite.
// When password is empty, any previously saved encrypted password digest for the same account is reused.
func (s *Service) VerifyWifiLogin(ctx context.Context, sessionKey, token, account, password, captchaCode string, remember bool) (*domain.AuthStatus, error) {
	sess, err := s.loadOrEmptySession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	account = strings.TrimSpace(account)
	var passwordMD5 string
	if password != "" {
		passwordMD5 = wifi.HashPassword(password)
	} else if strings.TrimSpace(sess.WifiPasswordMD5) != "" && (account == "" || strings.EqualFold(account, sess.WifiAccount)) {
		passwordMD5 = sess.WifiPasswordMD5
		if account == "" {
			account = sess.WifiAccount
		}
	} else {
		return nil, fmt.Errorf("%w: 请输入校园网密码", domain.ErrInvalidInput)
	}
	if account == "" {
		return nil, fmt.Errorf("%w: 请输入上网账号", domain.ErrInvalidInput)
	}

	s.mu.Lock()
	state := s.wifiPending[token]
	delete(s.wifiPending, token)
	s.mu.Unlock()
	if state == nil {
		return nil, errors.New("校园网验证码已过期，请刷新后重试")
	}

	cookie, mode, err := s.wifiClient.VerifyLoginWithHash(ctx, state, account, passwordMD5, captchaCode)
	if err != nil {
		return nil, err
	}
	sess.WifiCookie = cookie
	sess.WifiMode = mode
	if remember {
		sess.WifiAccount = account
		sess.WifiPasswordMD5 = passwordMD5
	} else {
		sess.WifiAccount = ""
		sess.WifiPasswordMD5 = ""
	}
	sess.LastSeenAt = time.Now()
	if err := s.store.SaveSession(ctx, sess); err != nil {
		return nil, err
	}
	return s.AuthStatus(ctx, sessionKey)
}

// LogoutWifi clears the active Campus WiFi session cookie while preserving remembered credentials if opted in.
func (s *Service) LogoutWifi(ctx context.Context, sessionKey string) error {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil || sess == nil {
		return err
	}
	sess.WifiCookie = ""
	if len(sess.ByytCookies) == 0 && strings.TrimSpace(sess.WifiPasswordMD5) == "" {
		return s.store.DeleteSession(ctx, sessionKey)
	}
	return s.store.SaveSession(ctx, sess)
}

// ForgetWifiCredentials removes saved Campus WiFi account/password digest from encrypted storage.
func (s *Service) ForgetWifiCredentials(ctx context.Context, sessionKey string) error {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil || sess == nil {
		return err
	}
	sess.WifiAccount = ""
	sess.WifiPasswordMD5 = ""
	if len(sess.ByytCookies) == 0 && strings.TrimSpace(sess.WifiCookie) == "" {
		return s.store.DeleteSession(ctx, sessionKey)
	}
	return s.store.SaveSession(ctx, sess)
}

// GetWifiDashboard fetches live campus network telemetry with automatic silent re-login (when credentials
// are remembered and no captcha is required) and offline fallback on transient unavailability.
func (s *Service) GetWifiDashboard(ctx context.Context, sessionKey string, year int) (*domain.WifiDashboard, error) {
	sess, err := s.store.LoadSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if sess == nil || strings.TrimSpace(sess.WifiCookie) == "" {
		return nil, domain.ErrSessionExpired
	}
	dash, err := s.wifiClient.FetchDashboard(ctx, sess.WifiCookie, sess.WifiMode, year)
	if err == nil {
		_ = s.store.SaveSnapshot(ctx, sessionKey, "wifi_dashboard", dash)
		return dash, nil
	}
	if domain.IsSessionExpired(err) && strings.TrimSpace(sess.WifiAccount) != "" && strings.TrimSpace(sess.WifiPasswordMD5) != "" {
		ch, state, chErr := s.wifiClient.StartLoginChallenge(ctx, sess.WifiMode)
		if chErr != nil {
			if domain.IsUnavailable(chErr) {
				err = chErr
			} else {
				return nil, domain.ErrSessionExpired
			}
		} else if ch.CaptchaRequired {
			return nil, domain.ErrSessionExpired
		} else {
			newCookie, newMode, loginErr := s.wifiClient.VerifyLoginWithHash(ctx, state, sess.WifiAccount, sess.WifiPasswordMD5, "")
			if loginErr != nil {
				if domain.IsUnavailable(loginErr) {
					err = loginErr
				} else {
					sess.WifiCookie = ""
					_ = s.store.SaveSession(ctx, sess)
					return nil, errors.New("已记住的校园网密码可能已变更，请重新输入密码登录")
				}
			} else {
				sess.WifiCookie = newCookie
				sess.WifiMode = newMode
				sess.LastSeenAt = time.Now()
				_ = s.store.SaveSession(ctx, sess)
				dash, err = s.wifiClient.FetchDashboard(ctx, newCookie, newMode, year)
				if err == nil {
					_ = s.store.SaveSnapshot(ctx, sessionKey, "wifi_dashboard", dash)
					return dash, nil
				}
			}
		}
	}
	if domain.IsUnavailable(err) {
		var cached domain.WifiDashboard
		if found, _, cErr := s.store.LoadSnapshot(ctx, sessionKey, "wifi_dashboard", &cached); cErr == nil && found {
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
