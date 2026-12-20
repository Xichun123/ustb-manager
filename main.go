package main

import (
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
)

// AppService exposes the local direct-connect Go core to the shared React WebView frontend via typed IPC.
type AppService struct {
	svc *app.Service
}

func (a *AppService) GetRuntimeInfo(_ context.Context) domain.RuntimeInfo {
	return a.svc.RuntimeInfo()
}

func (a *AppService) GetAuthStatus(ctx context.Context) (*domain.AuthStatus, error) {
	return a.svc.AuthStatus(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) StartQRLogin(ctx context.Context) (*domain.QRChallenge, error) {
	return a.svc.StartQRLogin(ctx)
}

func (a *AppService) PollQRLogin(ctx context.Context, challengeID string) (*domain.QRPollResult, error) {
	return a.svc.PollQRLogin(ctx, storage.DefaultLocalSessionID, challengeID)
}

func (a *AppService) StartSMSLogin(ctx context.Context) (*domain.SMSChallenge, error) {
	return a.svc.StartSMSLogin(ctx)
}

func (a *AppService) SendSMSCode(ctx context.Context, challengeID, phone string, x, y int) error {
	return a.svc.SendSMSCode(ctx, challengeID, phone, x, y)
}

func (a *AppService) VerifySMSLogin(ctx context.Context, challengeID, phone, smsCode string) (*domain.AuthStatus, error) {
	return a.svc.VerifySMSLogin(ctx, storage.DefaultLocalSessionID, challengeID, phone, smsCode)
}

func (a *AppService) ImportByytCookies(ctx context.Context, rawCookie string) (*domain.AuthStatus, error) {
	return a.svc.ImportByytCookies(ctx, storage.DefaultLocalSessionID, rawCookie)
}

func (a *AppService) LogoutByyt(ctx context.Context) error {
	return a.svc.LogoutByyt(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetTodaySnapshot(ctx context.Context) (*domain.TodaySnapshot, error) {
	return a.svc.GetTodaySnapshot(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetProfile(ctx context.Context) (*domain.UserProfile, error) {
	return a.svc.GetProfile(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetTerms(ctx context.Context) ([]domain.TermOption, error) {
	return a.svc.GetTerms(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetAcademicContext(ctx context.Context, dateStr string) (*domain.AcademicContext, error) {
	return a.svc.GetAcademicContext(ctx, storage.DefaultLocalSessionID, dateStr)
}

func (a *AppService) GetCalendarMonth(ctx context.Context, term string, month int) (*domain.CalendarMonth, error) {
	return a.svc.GetCalendarMonth(ctx, storage.DefaultLocalSessionID, term, month)
}

func (a *AppService) GetSchedule(ctx context.Context, year, semester string, week int, kind string) (*domain.ScheduleResult, error) {
	var wp *int
	if week > 0 {
		wp = &week
	}
	return a.svc.GetSchedule(ctx, storage.DefaultLocalSessionID, year, semester, wp, domain.ScheduleKind(kind))
}

func (a *AppService) GetGrades(ctx context.Context, year, semester, keyword string, page, pageSize int) (*domain.GradePage, error) {
	return a.svc.GetGrades(ctx, storage.DefaultLocalSessionID, year, semester, keyword, page, pageSize)
}

func (a *AppService) GetGradeSummary(ctx context.Context) (*domain.GradeSummary, error) {
	return a.svc.GetGradeSummary(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetGradeComponents(ctx context.Context, taskID, gradeID string) ([]domain.GradeComponent, error) {
	return a.svc.GetGradeComponents(ctx, storage.DefaultLocalSessionID, taskID, gradeID)
}

func (a *AppService) GetExams(ctx context.Context, year, semester string) ([]domain.ExamItem, error) {
	return a.svc.GetExams(ctx, storage.DefaultLocalSessionID, year, semester)
}

func (a *AppService) GetNotices(ctx context.Context, page, pageSize int) (*domain.NoticePage, error) {
	return a.svc.GetNotices(ctx, storage.DefaultLocalSessionID, page, pageSize)
}

func (a *AppService) GetNoticeArticle(ctx context.Context, rawURL string) (*domain.NoticeArticle, error) {
	return a.svc.GetNoticeArticle(ctx, storage.DefaultLocalSessionID, rawURL)
}

func (a *AppService) GetProgress(ctx context.Context, cutoffTerm string) (*domain.ProgressSnapshot, error) {
	return a.svc.GetProgress(ctx, storage.DefaultLocalSessionID, cutoffTerm)
}

func (a *AppService) GetProgressCourses(ctx context.Context, q domain.ProgressCourseQuery) (*domain.ProgressCoursePage, error) {
	return a.svc.GetProgressCourses(ctx, storage.DefaultLocalSessionID, q)
}

func (a *AppService) GetWarnings(ctx context.Context, term string) (*domain.AcademicWarning, error) {
	return a.svc.GetWarnings(ctx, storage.DefaultLocalSessionID, term)
}

func (a *AppService) GetSelectionContext(ctx context.Context) (*domain.SelectionContext, error) {
	return a.svc.GetSelectionContext(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) QueryAvailableCourses(ctx context.Context, q domain.SelectionQuery) (*domain.SelectionCoursePage, error) {
	return a.svc.QueryAvailableCourses(ctx, storage.DefaultLocalSessionID, q)
}

func (a *AppService) QuerySelectedCourses(ctx context.Context) (*domain.SelectionCoursePage, error) {
	return a.svc.QuerySelectedCourses(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) QueryCart(ctx context.Context, methodCode string) (*domain.SelectionCoursePage, error) {
	return a.svc.QueryCart(ctx, storage.DefaultLocalSessionID, methodCode)
}

func (a *AppService) QuerySelectionLogs(ctx context.Context) ([]domain.SelectionLogItem, error) {
	return a.svc.QuerySelectionLogs(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) PreflightCourse(ctx context.Context, methodCode, actionID string) (*domain.PreflightResult, error) {
	return a.svc.PreflightCourse(ctx, storage.DefaultLocalSessionID, methodCode, actionID)
}

func (a *AppService) SelectCourse(ctx context.Context, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	return a.svc.SelectCourse(ctx, storage.DefaultLocalSessionID, methodCode, actionID)
}

func (a *AppService) AddToCart(ctx context.Context, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	return a.svc.AddToCart(ctx, storage.DefaultLocalSessionID, methodCode, actionID)
}

func (a *AppService) DropCourse(ctx context.Context, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	return a.svc.DropCourse(ctx, storage.DefaultLocalSessionID, methodCode, actionID)
}

func (a *AppService) RemoveFromCart(ctx context.Context, methodCode string, actionIDs []string) (*domain.SelectionActionResult, error) {
	return a.svc.RemoveFromCart(ctx, storage.DefaultLocalSessionID, methodCode, actionIDs)
}

func (a *AppService) SubmitCart(ctx context.Context, methodCode string) (*domain.SelectionActionResult, error) {
	return a.svc.SubmitCart(ctx, storage.DefaultLocalSessionID, methodCode)
}

func (a *AppService) GetWifiPortalStatus(ctx context.Context) *domain.WifiPortalStatus {
	return a.svc.GetWifiPortalStatus(ctx)
}

func (a *AppService) StartWifiLogin(ctx context.Context, preferMode string) (*domain.WifiLoginChallenge, error) {
	return a.svc.StartWifiLogin(ctx, preferMode)
}

func (a *AppService) VerifyWifiLogin(ctx context.Context, token, account, password, captchaCode string, remember bool) (*domain.AuthStatus, error) {
	return a.svc.VerifyWifiLogin(ctx, storage.DefaultLocalSessionID, token, account, password, captchaCode, remember)
}

func (a *AppService) LogoutWifi(ctx context.Context) error {
	return a.svc.LogoutWifi(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) ForgetWifiCredentials(ctx context.Context) error {
	return a.svc.ForgetWifiCredentials(ctx, storage.DefaultLocalSessionID)
}

func (a *AppService) GetWifiDashboard(ctx context.Context, year int) (*domain.WifiDashboard, error) {
	return a.svc.GetWifiDashboard(ctx, storage.DefaultLocalSessionID, year)
}

func (a *AppService) UnbindWifiMAC(ctx context.Context, mac string) error {
	return a.svc.UnbindWifiMAC(ctx, storage.DefaultLocalSessionID, mac)
}

func (a *AppService) GetTheme(ctx context.Context) (string, error) {
	return a.svc.GetTheme(ctx)
}

func (a *AppService) SetTheme(ctx context.Context, theme string) error {
	if err := a.svc.SetTheme(ctx, theme); err != nil {
		return err
	}
	switch theme {
	case "light":
		mygo.Theme.SetSource(mygo.ThemeLight)
	case "dark":
		mygo.Theme.SetSource(mygo.ThemeDark)
	default:
		mygo.Theme.SetSource(mygo.ThemeSystem)
	}
	return nil
}

func loadOrCreateLocalMasterKey(dataDir string, isolated bool) ([]byte, error) {
	const secretAccount = "master-encryption-key"
	if !isolated {
		if raw, err := mygo.Secrets.Get(secretAccount); err == nil {
			if key, kErr := storage.ParseKey(string(raw)); kErr == nil {
				return key, nil
			}
		} else if !errors.Is(err, mygo.ErrSecretNotFound) && !errors.Is(err, errors.ErrUnsupported) {
			log.Printf("system credential store read fallback: %v", err)
		}
	}

	// Fallback (or isolated E2E test) key file inside app-private directory (0600).
	keyFile := filepath.Join(dataDir, ".master.key")
	if b, err := os.ReadFile(keyFile); err == nil {
		if key, kErr := storage.ParseKey(strings.TrimSpace(string(b))); kErr == nil {
			return key, nil
		}
	}

	encoded, err := storage.GenerateKey()
	if err != nil {
		return nil, err
	}
	key, err := storage.ParseKey(encoded)
	if err != nil {
		return nil, err
	}

	if !isolated {
		if err := mygo.Secrets.Set(secretAccount, []byte(encoded)); err == nil {
			return key, nil
		}
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, err
	}
	if err := os.WriteFile(keyFile, []byte(encoded), 0o600); err != nil {
		return nil, err
	}
	return key, nil
}

type launchOverrides struct {
	dataDir       string
	byytURL       string
	ssoURL        string
	sisURL        string
	wifiDirectURL string
	wifiPortalURL string
}

func parseLaunchOverrides(args []string) launchOverrides {
	out := launchOverrides{
		dataDir:       strings.TrimSpace(os.Getenv("USTB_DATA_DIR")),
		byytURL:       strings.TrimSpace(os.Getenv("USTB_BYYT_BASE_URL")),
		ssoURL:        strings.TrimSpace(os.Getenv("USTB_SSO_BASE_URL")),
		sisURL:        strings.TrimSpace(os.Getenv("USTB_SIS_BASE_URL")),
		wifiDirectURL: strings.TrimSpace(os.Getenv("USTB_WIFI_DIRECT_URL")),
		wifiPortalURL: strings.TrimSpace(os.Getenv("USTB_WIFI_PORTAL_URL")),
	}
	for _, arg := range args {
		switch {
		case strings.HasPrefix(arg, "--data-dir="):
			out.dataDir = strings.TrimSpace(strings.TrimPrefix(arg, "--data-dir="))
		case strings.HasPrefix(arg, "--byyt-url="):
			out.byytURL = strings.TrimSpace(strings.TrimPrefix(arg, "--byyt-url="))
		case strings.HasPrefix(arg, "--sso-url="):
			out.ssoURL = strings.TrimSpace(strings.TrimPrefix(arg, "--sso-url="))
		case strings.HasPrefix(arg, "--sis-url="):
			out.sisURL = strings.TrimSpace(strings.TrimPrefix(arg, "--sis-url="))
		case strings.HasPrefix(arg, "--wifi-direct-url="):
			out.wifiDirectURL = strings.TrimSpace(strings.TrimPrefix(arg, "--wifi-direct-url="))
		case strings.HasPrefix(arg, "--wifi-portal-url="):
			out.wifiPortalURL = strings.TrimSpace(strings.TrimPrefix(arg, "--wifi-portal-url="))
		}
	}
	return out
}

func resolveDataDir(custom string) (string, bool) {
	if custom != "" {
		return custom, true
	}
	if dir, err := os.UserConfigDir(); err == nil && dir != "" {
		return filepath.Join(dir, "ustb-manager"), false
	}
	return filepath.Join(os.TempDir(), "ustb-manager"), false
}

func main() {
	ov := parseLaunchOverrides(os.Args[1:])
	dataDir, isolated := resolveDataDir(ov.dataDir)
	key, err := loadOrCreateLocalMasterKey(dataDir, isolated)
	if err != nil {
		log.Fatalf("init encryption key: %v", err)
	}
	box, err := storage.NewCipherBox(key)
	if err != nil {
		log.Fatalf("init cipher box: %v", err)
	}
	st, err := storage.Open(filepath.Join(dataDir, "ustb.db"), box)
	if err != nil {
		log.Fatalf("open local sqlite: %v", err)
	}
	defer st.Close()

	svc := app.NewService(st, app.Options{
		Mode:              "client-direct",
		BYYTBaseURL:       ov.byytURL,
		SSOBaseURL:        ov.ssoURL,
		SISBaseURL:        ov.sisURL,
		WifiDirectBaseURL: ov.wifiDirectURL,
		WifiPortalURL:     ov.wifiPortalURL,
	})
	if theme, err := svc.GetTheme(context.Background()); err == nil {
		switch theme {
		case "light":
			mygo.Theme.SetSource(mygo.ThemeLight)
		case "dark":
			mygo.Theme.SetSource(mygo.ThemeDark)
		default:
			mygo.Theme.SetSource(mygo.ThemeSystem)
		}
	}

	mygo.Bind(&AppService{svc: svc})
	mygo.App.WhenReady(func() {
		mygo.NewWindow(mygo.WindowOptions{
			Title:  "USTB Manager",
			URL:    "/",
			Width:  1120,
			Height: 760,
		})
	})

	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
