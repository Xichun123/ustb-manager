package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/core/wifi"
)

func newTestStore(t testing.TB) *storage.Store {
	t.Helper()
	encoded, err := storage.GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := storage.ParseKey(encoded)
	if err != nil {
		t.Fatal(err)
	}
	box, err := storage.NewCipherBox(raw)
	if err != nil {
		t.Fatal(err)
	}
	st, err := storage.Open(":memory:", box)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func TestWifiAndByytConcurrentSessionMutationsPreserveBoth(t *testing.T) {
	const sessionKey = "concurrent-user"

	wifiVerifyStarted := make(chan struct{})
	wifiVerifyRelease := make(chan struct{})
	var wifiVerifyOnce sync.Once

	var validWifiSID atomic.Value
	validWifiSID.Store("WIFI_SID_1")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			if strings.Contains(r.Header.Get("Cookie"), "SESSION=byyt-new") {
				fmt.Fprint(w, `{"XH":"U202699999","XM":"新同学"}`)
				return
			}
			fmt.Fprint(w, `{"XH":"U202600001","XM":"旧同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "CH_SID", Path: "/"})
			fmt.Fprint(w, `<form><input type="hidden" name="checkcode" value="1234"><div class="form-group hide" id="randomDiv"></div></form>`)
		case "/Self/login/verify":
			wifiVerifyOnce.Do(func() { close(wifiVerifyStarted) })
			<-wifiVerifyRelease
			next := validWifiSID.Load().(string)
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: next, Path: "/"})
			w.WriteHeader(http.StatusOK)
			fmt.Fprint(w, "ok")
		case "/Self/dashboard":
			want := validWifiSID.Load().(string)
			if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID="+want) {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			fmt.Fprint(w, `<script>window.user=(function(u){return u;})({"userName":"U202600001","leftMoney":25.0,"useFlow":500,"userStatus":"正常","packageName":"校园网"});</script>`)
		default:
			fmt.Fprint(w, `{"rows":[]}`)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	svc := NewService(st, Options{
		BYYTBaseURL:       srv.URL,
		WifiDirectBaseURL: srv.URL,
	})
	defer svc.Close()
	ctx := t.Context()

	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=byyt-old"); err != nil {
		t.Fatalf("seed BYYT: %v", err)
	}
	ch, err := svc.StartWifiLogin(ctx, "direct")
	if err != nil {
		t.Fatalf("StartWifiLogin: %v", err)
	}

	wifiDone := make(chan error, 1)
	go func() {
		_, vErr := svc.VerifyWifiLogin(ctx, sessionKey, ch.Token, "U202600001", "secret-pass", "", true)
		wifiDone <- vErr
	}()

	<-wifiVerifyStarted
	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=byyt-new"); err != nil {
		close(wifiVerifyRelease)
		t.Fatalf("concurrent ImportByytCookies: %v", err)
	}
	close(wifiVerifyRelease)

	if err := <-wifiDone; err != nil {
		t.Fatalf("VerifyWifiLogin: %v", err)
	}

	sess, err := st.LoadSession(ctx, sessionKey)
	if err != nil || sess == nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if sess.StudentID != "U202699999" || sess.ByytCookies["SESSION"] != "byyt-new" {
		t.Fatalf("WiFi login clobbered concurrent BYYT switch: %+v", sess)
	}
	if sess.WifiCookie != "WIFI_SID_1" || sess.WifiAccount != "U202600001" {
		t.Fatalf("WiFi fields missing after concurrent merge: %+v", sess)
	}

	// Prime wifi_dashboard snapshot, then LogoutWifi must clear it without harming BYYT.
	if _, err := svc.GetWifiDashboard(ctx, sessionKey, 2026); err != nil {
		t.Fatalf("GetWifiDashboard: %v", err)
	}
	if err := svc.LogoutWifi(ctx, sessionKey); err != nil {
		t.Fatalf("LogoutWifi: %v", err)
	}
	var cachedDash domain.WifiDashboard
	if found, _, err := st.LoadSnapshot(ctx, sessionKey, "wifi_dashboard", &cachedDash); err != nil || found {
		t.Fatalf("LogoutWifi must clear wifi_dashboard snapshot, found=%v err=%v", found, err)
	}
	afterLogout, err := st.LoadSession(ctx, sessionKey)
	if err != nil || afterLogout == nil || afterLogout.ByytCookies["SESSION"] != "byyt-new" {
		t.Fatalf("LogoutWifi must preserve BYYT session: %+v err=%v", afterLogout, err)
	}
}

func TestWifiSilentReloginDoesNotResurrectForgottenCredentialsOrLoggedOutByyt(t *testing.T) {
	const sessionKey = "relogin-race"

	reloginStarted := make(chan struct{})
	reloginRelease := make(chan struct{})
	var reloginOnce sync.Once

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "CH_SID", Path: "/"})
			fmt.Fprint(w, `<form><input type="hidden" name="checkcode" value="9999"><div class="form-group hide" id="randomDiv"></div></form>`)
		case "/Self/login/verify":
			reloginOnce.Do(func() { close(reloginStarted) })
			<-reloginRelease
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_NEW", Path: "/"})
			w.WriteHeader(http.StatusOK)
		case "/Self/dashboard":
			if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_NEW") {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			fmt.Fprint(w, `<script>window.user=(function(u){return u;})({"userName":"U202600001","leftMoney":10.0,"useFlow":100,"userStatus":"正常","packageName":"校园网"});</script>`)
		default:
			fmt.Fprint(w, `{"rows":[]}`)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	ctx := t.Context()
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:       sessionKey,
		StudentID:       "U202600001",
		ByytCookies:     map[string]string{"SESSION": "byyt-1"},
		WifiCookie:      "SID_EXPIRED",
		WifiMode:        "direct",
		WifiAccount:     "U202600001",
		WifiPasswordMD5: wifi.HashPassword("pw"),
	}); err != nil {
		t.Fatal(err)
	}

	svc := NewService(st, Options{WifiDirectBaseURL: srv.URL})
	defer svc.Close()

	errCh := make(chan error, 1)
	go func() {
		_, err := svc.GetWifiDashboard(ctx, sessionKey, 2026)
		errCh <- err
	}()

	<-reloginStarted
	if err := svc.ForgetWifiCredentials(ctx, sessionKey); err != nil {
		close(reloginRelease)
		t.Fatal(err)
	}
	if err := svc.LogoutByyt(ctx, sessionKey); err != nil {
		close(reloginRelease)
		t.Fatal(err)
	}
	close(reloginRelease)

	if err := <-errCh; !domain.IsSessionExpired(err) {
		t.Fatalf("expected ErrSessionExpired after concurrent ForgetWifiCredentials, got %v", err)
	}
	sess, err := st.LoadSession(ctx, sessionKey)
	if err != nil {
		t.Fatal(err)
	}
	if sess != nil && (sess.WifiAccount != "" || sess.WifiPasswordMD5 != "" || len(sess.ByytCookies) > 0) {
		t.Fatalf("in-flight WiFi relogin resurrected forgotten credentials or logged-out BYYT: %+v", sess)
	}
}

func TestWifiConcurrentAutoReloginCoalescesToSingleLogin(t *testing.T) {
	const sessionKey = "wifi-sf-user"
	var verifyCalls atomic.Int32
	var currentSID atomic.Value
	currentSID.Store("EXPIRED_SID")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "CH_SID", Path: "/"})
			fmt.Fprint(w, `<form><input type="hidden" name="checkcode" value="1111"><div class="form-group hide" id="randomDiv"></div></form>`)
		case "/Self/login/verify":
			time.Sleep(40 * time.Millisecond)
			n := verifyCalls.Add(1)
			next := fmt.Sprintf("FRESH_SID_%d", n)
			currentSID.Store(next)
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: next, Path: "/"})
			w.WriteHeader(http.StatusOK)
		case "/Self/dashboard":
			want := currentSID.Load().(string)
			if want == "EXPIRED_SID" || !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID="+want) {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			fmt.Fprint(w, `<script>window.user=(function(u){return u;})({"userName":"U202600001","leftMoney":18.5,"useFlow":200,"userStatus":"正常","packageName":"校园网"});</script>`)
		default:
			fmt.Fprint(w, `{"rows":[]}`)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	ctx := t.Context()
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:       sessionKey,
		WifiCookie:      "OLD_EXPIRED_SID",
		WifiMode:        "direct",
		WifiAccount:     "U202600001",
		WifiPasswordMD5: wifi.HashPassword("pw"),
	}); err != nil {
		t.Fatal(err)
	}

	svc := NewService(st, Options{WifiDirectBaseURL: srv.URL})
	defer svc.Close()

	const workers = 8
	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			dash, err := svc.GetWifiDashboard(ctx, sessionKey, 2026)
			if err != nil {
				errs <- err
				return
			}
			if dash.Account.Account != "U202600001" {
				errs <- fmt.Errorf("unexpected account %+v", dash.Account)
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent GetWifiDashboard failed: %v", err)
	}
	if got := verifyCalls.Load(); got != 1 {
		t.Fatalf("expected concurrent expired WiFi dashboards to coalesce into 1 login, got %d", got)
	}
}

func TestOfflineFallbackDoesNotLeakNewAccountSnapshotOnAccountSwitch(t *testing.T) {
	const sessionKey = "local-switch"
	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			if strings.Contains(r.Header.Get("Cookie"), "SESSION=acct-b") {
				fmt.Fprint(w, `{"XH":"U_B","XM":"乙同学"}`)
				return
			}
			fmt.Fprint(w, `{"XH":"U_A","XM":"甲同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		case "/Xskbcx/queryXskbcxList":
			if strings.Contains(r.Header.Get("Cookie"), "SESSION=acct-a") {
				once.Do(func() { close(started) })
				<-release
				http.Error(w, "outage", http.StatusServiceUnavailable)
				return
			}
			fmt.Fprint(w, `[{"key":"xq1_jc1","ksjc":1,"jsjc":2,"kcmc":"乙同学专属课程"}]`)
		case "/component/queryKbjg":
			fmt.Fprint(w, `{"content":[]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	svc := NewService(st, Options{BYYTBaseURL: srv.URL})
	defer svc.Close()
	ctx := t.Context()

	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=acct-a"); err != nil {
		t.Fatal(err)
	}

	type schedRes struct {
		res *domain.ScheduleResult
		err error
	}
	oldResCh := make(chan schedRes, 1)
	go func() {
		res, err := svc.GetSchedule(ctx, sessionKey, "2026-2027", "1", 0, domain.SchedulePersonal)
		oldResCh <- schedRes{res: res, err: err}
	}()

	<-started
	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=acct-b"); err != nil {
		close(release)
		t.Fatal(err)
	}
	bSched, err := svc.GetSchedule(ctx, sessionKey, "2026-2027", "1", 0, domain.SchedulePersonal)
	if err != nil || len(bSched.Items) != 1 || bSched.Items[0].CourseName != "乙同学专属课程" {
		close(release)
		t.Fatalf("account B schedule failed: %+v err=%v", bSched, err)
	}
	close(release)

	oldRes := <-oldResCh
	if oldRes.res != nil || !domain.IsUnavailable(oldRes.err) {
		t.Fatalf("account A's failed request leaked account B's offline snapshot: res=%+v err=%v", oldRes.res, oldRes.err)
	}
}

func newQRMockServer(t *testing.T, onComplete func()) *httptest.Server {
	t.Helper()
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/login/code":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "qr-sess-ok", Path: "/"})
			fmt.Fprint(w, `{"code":200}`)
		case "/UserManager/queryxsxx":
			fmt.Fprint(w, `{"XH":"U202600001","XM":"扫码同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		case "/connect/qrpage":
			fmt.Fprint(w, `<script>var sid = "mock1234567890abcdef1234567890ab";</script>`)
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			fmt.Fprint(w, `{"code":1,"data":"qr-auth-code"}`)
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklck1234567890", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			fmt.Fprint(w, `{"code":200,"data":{}}`)
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app1",
					"returnUrl":   srv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mocklck1234567890",
					"url":         srv.URL + "/connect/qrpage",
					"randomToken": "rand1",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			onComplete()
			dest := url.QueryEscape(srv.URL + "/oauth/login/code?code=ok&state=null")
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprintf(w, `<script>var actionType="GET";var locationValue="%s";</script>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestConcurrentPollQRLogin(t *testing.T) {
	t.Run("SameSessionKeyRunsCompleteQROnce", func(t *testing.T) {
		var completeCalls atomic.Int32
		srv := newQRMockServer(t, func() {
			completeCalls.Add(1)
			time.Sleep(30 * time.Millisecond)
		})
		svc := NewService(newTestStore(t), Options{SSOBaseURL: srv.URL, SISBaseURL: srv.URL, BYYTBaseURL: srv.URL})
		defer svc.Close()

		ctx := t.Context()
		ch, err := svc.StartQRLogin(ctx)
		if err != nil {
			t.Fatalf("StartQRLogin: %v", err)
		}

		const polls = 6
		var wg sync.WaitGroup
		results := make(chan *domain.QRPollResult, polls)
		errs := make(chan error, polls)
		for i := 0; i < polls; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				res, pErr := svc.PollQRLogin(ctx, "qr-user", ch.ChallengeID)
				if pErr != nil {
					errs <- pErr
					return
				}
				results <- res
			}()
		}
		wg.Wait()
		close(errs)
		close(results)
		for err := range errs {
			t.Fatalf("concurrent PollQRLogin error: %v", err)
		}
		for res := range results {
			if res.Status != "confirmed" {
				t.Fatalf("expected confirmed poll result, got %+v", res)
			}
		}
		if got := completeCalls.Load(); got != 1 {
			t.Fatalf("expected CompleteQR once across %d polls, got %d", polls, got)
		}
	})

	t.Run("DistinctSessionKeysNeverConfirmUnactivatedSession", func(t *testing.T) {
		var completeCalls atomic.Int32
		completeStarted := make(chan struct{})
		completeRelease := make(chan struct{})
		var startOnce sync.Once
		srv := newQRMockServer(t, func() {
			completeCalls.Add(1)
			startOnce.Do(func() { close(completeStarted) })
			<-completeRelease
		})
		svc := NewService(newTestStore(t), Options{SSOBaseURL: srv.URL, SISBaseURL: srv.URL, BYYTBaseURL: srv.URL})
		defer svc.Close()

		ctx := t.Context()
		ch, err := svc.StartQRLogin(ctx)
		if err != nil {
			t.Fatalf("StartQRLogin: %v", err)
		}

		type pollOutcome struct {
			key string
			res *domain.QRPollResult
			err error
		}
		keys := []string{"qr-anon-1", "qr-anon-2", "qr-anon-3"}
		outCh := make(chan pollOutcome, len(keys))
		go func() {
			res, pErr := svc.PollQRLogin(ctx, keys[0], ch.ChallengeID)
			outCh <- pollOutcome{key: keys[0], res: res, err: pErr}
		}()
		<-completeStarted
		for _, k := range keys[1:] {
			key := k
			go func() {
				res, pErr := svc.PollQRLogin(ctx, key, ch.ChallengeID)
				outCh <- pollOutcome{key: key, res: res, err: pErr}
			}()
		}
		time.Sleep(20 * time.Millisecond)
		close(completeRelease)

		confirmedCount, expiredCount := 0, 0
		for range keys {
			o := <-outCh
			if o.err != nil {
				t.Fatalf("PollQRLogin(%s) error: %v", o.key, o.err)
			}
			stResp, stErr := svc.AuthStatus(ctx, o.key)
			if stErr != nil {
				t.Fatalf("AuthStatus(%s): %v", o.key, stErr)
			}
			switch o.res.Status {
			case "confirmed":
				confirmedCount++
				if !stResp.Authenticated {
					t.Fatalf("session %s got confirmed without authenticated storage row", o.key)
				}
			case "expired":
				expiredCount++
				if stResp.Authenticated {
					t.Fatalf("session %s got expired despite being authenticated", o.key)
				}
			default:
				t.Fatalf("unexpected status for %s: %+v", o.key, o.res)
			}
		}
		if confirmedCount != 1 || expiredCount != len(keys)-1 || completeCalls.Load() != 1 {
			t.Fatalf("expected 1 confirmed, %d expired, 1 CompleteQR; got %d / %d / %d", len(keys)-1, confirmedCount, expiredCount, completeCalls.Load())
		}
	})
}

func TestRotateSessionAndCleanupLifecycle(t *testing.T) {
	st := newTestStore(t)
	svc := NewService(st, Options{BYYTBaseURL: "http://127.0.0.1:1"})
	svc.cleanupInterval = 15 * time.Millisecond
	ctx := t.Context()

	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:   "old-key",
		StudentID:   "U1",
		ByytCookies: map[string]string{"SESSION": "s1"},
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.byytClientFor(ctx, "old-key"); err != nil {
		t.Fatal(err)
	}
	if err := svc.RotateSession(ctx, "old-key", "new-key"); err != nil {
		t.Fatalf("RotateSession: %v", err)
	}
	if _, ok := svc.clients.get("old-key"); ok {
		t.Fatal("RotateSession did not evict old in-memory client")
	}

	// StartCleanup background goroutine purges expired sessions and stops cleanly on idempotent Close().
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash: "expired-key",
		StudentID: "U_EXP",
		ExpiresAt: time.Now().Add(-time.Minute),
	}); err != nil {
		t.Fatal(err)
	}
	svc.StartCleanup(ctx)
	svc.StartCleanup(ctx)

	deadline := time.Now().Add(time.Second)
	for {
		s, _ := st.LoadSession(ctx, "expired-key")
		if s == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("background cleanup did not purge expired session")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := svc.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if err := svc.Close(); err != nil {
		t.Fatalf("second Close: %v", err)
	}
}

func TestDisableLocalWifiPortalFastReturnAndNegativeCache(t *testing.T) {
	st := newTestStore(t)

	svcDisabled := NewService(st, Options{
		Mode:                   "web-server",
		DisableLocalWifiPortal: true,
	})
	defer svcDisabled.Close()

	start := time.Now()
	stResp := svcDisabled.GetWifiPortalStatus(t.Context())
	if stResp == nil || stResp.Reachable || time.Since(start) > 20*time.Millisecond {
		t.Fatalf("expected fast unreachable portal when disabled, got %+v in %v", stResp, time.Since(start))
	}

	var portalHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		portalHits.Add(1)
		http.Error(w, "down", http.StatusServiceUnavailable)
	}))
	defer srv.Close()

	svcCached := NewService(st, Options{WifiPortalURL: srv.URL})
	defer svcCached.Close()

	if p := svcCached.GetWifiPortalStatus(t.Context()); p.Reachable {
		t.Fatalf("expected unreachable portal, got %+v", p)
	}
	if p := svcCached.GetWifiPortalStatus(t.Context()); p.Reachable {
		t.Fatalf("expected cached unreachable portal, got %+v", p)
	}
	if portalHits.Load() != 1 {
		t.Fatalf("expected negative cache to suppress second probe, got %d hits", portalHits.Load())
	}
}
