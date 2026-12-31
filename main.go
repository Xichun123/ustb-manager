package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"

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
	return a.svc.GetSchedule(ctx, storage.DefaultLocalSessionID, year, semester, week, domain.ScheduleKind(kind))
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

func (a *AppService) RefreshWifiLogin(ctx context.Context, preferMode, prevToken string) (*domain.WifiLoginChallenge, error) {
	return a.svc.RefreshWifiLogin(ctx, preferMode, prevToken)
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
	applyNativeTheme(theme)
	return nil
}

// applyNativeTheme keeps native window chrome in sync with the web UI theme preference.
func applyNativeTheme(theme string) {
	switch theme {
	case "light":
		mygo.Theme.SetSource(mygo.ThemeLight)
	case "dark":
		mygo.Theme.SetSource(mygo.ThemeDark)
	default:
		mygo.Theme.SetSource(mygo.ThemeSystem)
	}
}

type secretStore interface {
	Get(account string) ([]byte, error)
	Set(account string, value []byte) error
}

type mygoSecretStore struct{}

func (mygoSecretStore) Get(account string) ([]byte, error) {
	return mygo.Secrets.Get(account)
}

func (mygoSecretStore) Set(account string, value []byte) error {
	return mygo.Secrets.Set(account, value)
}

func loadOrCreateLocalMasterKey(dataDir string, isolated bool) ([]byte, error) {
	return loadOrCreateLocalMasterKeyWithStore(dataDir, isolated, mygoSecretStore{})
}

func loadOrCreateLocalMasterKeyWithStore(dataDir string, isolated bool, secrets secretStore) ([]byte, error) {
	const secretAccount = "master-encryption-key"
	useKeyFile := isolated || secrets == nil
	if !useKeyFile {
		raw, err := secrets.Get(secretAccount)
		switch {
		case err == nil:
			key, kErr := storage.ParseKey(string(raw))
			if kErr != nil {
				return nil, fmt.Errorf("系统钥匙串中的加密密钥格式无效，为保护已有数据已中止启动: %w", kErr)
			}
			return key, nil
		case errors.Is(err, errors.ErrUnsupported):
			// Platform has no system credential store (e.g. headless Linux without libsecret);
			// fall back to a 0600 key file inside the app-private data directory.
			useKeyFile = true
		case errors.Is(err, mygo.ErrSecretNotFound), errors.Is(err, mygo.ErrSecretInvalidated):
			// No readable key yet in the credential store; guard against rotating a key for an existing DB below.
		default:
			return nil, fmt.Errorf("无法读取系统钥匙串中的加密密钥（可能已锁定或缺少授权），为保护已有本地数据已中止启动: %w", err)
		}
	}

	keyFile := filepath.Join(dataDir, ".master.key")
	if useKeyFile {
		if b, err := os.ReadFile(keyFile); err == nil {
			key, kErr := storage.ParseKey(strings.TrimSpace(string(b)))
			if kErr == nil {
				return key, nil
			}
			return nil, fmt.Errorf("本地加密密钥文件已损坏（%s），为避免覆盖已有数据已中止启动: %w", keyFile, kErr)
		} else if !errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("读取本地加密密钥文件失败（%s）: %w", keyFile, err)
		}
	}

	// Never silently generate a replacement master key when a local database already exists,
	// because rotating the key permanently breaks decryption of persisted sessions and snapshots.
	dbPath := filepath.Join(dataDir, "ustb.db")
	if info, statErr := os.Stat(dbPath); statErr == nil && !info.IsDir() {
		return nil, fmt.Errorf("检测到已有本地数据库（%s）但未找到对应加密密钥，为保护已有数据已中止启动；请检查系统钥匙串授权或数据目录", dbPath)
	}

	encoded, err := storage.GenerateKey()
	if err != nil {
		return nil, err
	}
	key, err := storage.ParseKey(encoded)
	if err != nil {
		return nil, err
	}

	if !useKeyFile {
		err := secrets.Set(secretAccount, []byte(encoded))
		if err == nil {
			return key, nil
		}
		if !errors.Is(err, errors.ErrUnsupported) {
			return nil, fmt.Errorf("无法将加密密钥写入系统钥匙串，已中止启动: %w", err)
		}
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return nil, err
	}
	if err := writeFileAtomic(keyFile, []byte(encoded), 0o600); err != nil {
		return nil, err
	}
	return key, nil
}

func writeFileAtomic(targetPath string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(targetPath)
	tmp, err := os.CreateTemp(dir, ".master.key.tmp-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	if err := tmp.Chmod(perm); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		return err
	}
	cleanup = false
	return nil
}

type launchOverrides struct {
	dataDir       string
	byytURL       string
	ssoURL        string
	sisURL        string
	wifiDirectURL string
	wifiWebVPNURL string
	wifiPortalURL string
}

func parseLaunchOverrides(args []string) launchOverrides {
	out := launchOverrides{
		dataDir:       strings.TrimSpace(os.Getenv("USTB_DATA_DIR")),
		byytURL:       strings.TrimSpace(os.Getenv("USTB_BYYT_BASE_URL")),
		ssoURL:        strings.TrimSpace(os.Getenv("USTB_SSO_BASE_URL")),
		sisURL:        strings.TrimSpace(os.Getenv("USTB_SIS_BASE_URL")),
		wifiDirectURL: strings.TrimSpace(os.Getenv("USTB_WIFI_DIRECT_URL")),
		wifiWebVPNURL: strings.TrimSpace(os.Getenv("USTB_WIFI_WEBVPN_URL")),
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
		case strings.HasPrefix(arg, "--wifi-webvpn-url="):
			out.wifiWebVPNURL = strings.TrimSpace(strings.TrimPrefix(arg, "--wifi-webvpn-url="))
		case strings.HasPrefix(arg, "--wifi-portal-url="):
			out.wifiPortalURL = strings.TrimSpace(strings.TrimPrefix(arg, "--wifi-portal-url="))
		}
	}
	return out
}

// startService opens the encrypted local store and the shared application facade.
// The returned function releases them when the app exits.
func startService(ov launchOverrides) (*app.Service, func(), error) {
	isolated := ov.dataDir != ""
	if isolated {
		mygo.App.SetPath(mygo.PathUserData, ov.dataDir)
	}
	dataDir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return nil, nil, fmt.Errorf("init data directory: %w", err)
	}
	key, err := loadOrCreateLocalMasterKey(dataDir, isolated)
	if err != nil {
		return nil, nil, fmt.Errorf("init encryption key: %w", err)
	}
	box, err := storage.NewCipherBox(key)
	if err != nil {
		return nil, nil, fmt.Errorf("init cipher box: %w", err)
	}
	st, err := storage.Open(filepath.Join(dataDir, "ustb.db"), box)
	if err != nil {
		return nil, nil, fmt.Errorf("open local sqlite: %w", err)
	}

	svc := app.NewService(st, app.Options{
		Mode:              "client-direct",
		BYYTBaseURL:       ov.byytURL,
		SSOBaseURL:        ov.ssoURL,
		SISBaseURL:        ov.sisURL,
		WifiDirectBaseURL: ov.wifiDirectURL,
		WifiWebVPNBaseURL: ov.wifiWebVPNURL,
		WifiPortalURL:     ov.wifiPortalURL,
	})
	cleanupCtx, stopCleanup := context.WithCancel(context.Background())
	svc.StartCleanup(cleanupCtx)
	return svc, func() {
		stopCleanup()
		_ = svc.Close()
		_ = st.Close()
	}, nil
}

func main() {
	ov := parseLaunchOverrides(os.Args[1:])

	// Keep isolated test/data-dir runs independent of the user's primary desktop instance.
	if ov.dataDir == "" && !mygo.App.RequestSingleInstanceLock() {
		return
	}

	mygo.App.SetDMABUFRenderer(mygo.DMABUFRendererAuto)

	// Binding only needs the method set; the key store and database are opened once the app is
	// actually launching, so generating the TypeScript client never touches local secrets or data.
	bound := &AppService{}
	mygo.Bind(bound)

	var (
		mainWin      *mygo.Window
		shutdown     func()
		shutdownOnce sync.Once
	)
	runShutdown := func() {
		shutdownOnce.Do(func() {
			if shutdown != nil {
				shutdown()
			}
		})
	}
	openMainWindow := func() {
		if mainWin != nil {
			mainWin.Restore()
			mainWin.Show()
			mainWin.Focus()
			return
		}
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:           "北科教务",
			URL:             "/",
			Width:           1120,
			Height:          760,
			MinWidth:        380,
			MinHeight:       560,
			StateKey:        "main",
			TitleBarStyle:   mygo.TitleBarHidden,
			TitleBarHeight:  56,
			BackgroundColor: "light-dark(#f5f5f7, #000000)",
		})
		mainWin = win
		win.OnClosed(func() {
			if mainWin == win {
				mainWin = nil
			}
		})
		win.Page().OnRenderProcessGone(func(_ string) {
			win.Page().Reload()
		})
	}

	mygo.App.OnSecondInstance(func(_ []string, _ string) {
		if bound.svc != nil {
			openMainWindow()
		}
	})
	mygo.App.OnWindowAllClosed(func() {
		if runtime.GOOS != "darwin" {
			mygo.App.Quit()
		}
	})
	mygo.App.OnActivate(func(hasVisibleWindows bool) {
		if !hasVisibleWindows && bound.svc != nil {
			openMainWindow()
		}
	})
	mygo.App.OnQuit(runShutdown)

	mygo.App.WhenReady(func() {
		svc, stop, err := startService(ov)
		if err != nil {
			log.Fatal(err)
		}
		bound.svc, shutdown = svc, stop
		if theme, err := svc.GetTheme(context.Background()); err == nil {
			applyNativeTheme(theme)
		}
		openMainWindow()
	})

	err := mygo.App.Run()
	runShutdown()
	if err != nil {
		log.Fatal(err)
	}
}
