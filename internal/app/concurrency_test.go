package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"ustb-manager/core/byyt"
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

	// Seed initial BYYT session.
	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=byyt-old"); err != nil {
		t.Fatalf("seed BYYT: %v", err)
	}
	ch, err := svc.StartWifiLogin(ctx, "direct")
	if err != nil {
		t.Fatalf("StartWifiLogin: %v", err)
	}

	// Start slow VerifyWifiLogin while concurrently switching BYYT account.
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

	// Both new BYYT session and new WiFi session must be preserved atomically.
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

	// Prime wifi_dashboard snapshot, then LogoutWifi must clear it so offline fallback never leaks.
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
	// BYYT session must remain intact after LogoutWifi.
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
	// Concurrently forget WiFi credentials and log out BYYT while silent relogin is in flight.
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
		res, err := svc.GetSchedule(ctx, sessionKey, "2026-2027", "1", nil, domain.SchedulePersonal)
		oldResCh <- schedRes{res: res, err: err}
	}()

	<-started
	// Switch to Account B and populate Account B's schedule snapshot while Account A's request is still pending.
	if _, err := svc.ImportByytCookies(ctx, sessionKey, "SESSION=acct-b"); err != nil {
		close(release)
		t.Fatal(err)
	}
	bSched, err := svc.GetSchedule(ctx, sessionKey, "2026-2027", "1", nil, domain.SchedulePersonal)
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

func TestActivateByytSessionPersistsRotatedSetCookie(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "rotated-on-login", Path: "/"})
			fmt.Fprint(w, `{"XH":"U202600001","XM":"测试同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	svc := NewService(st, Options{BYYTBaseURL: srv.URL})
	defer svc.Close()

	ctx := t.Context()
	if _, err := svc.ImportByytCookies(ctx, "sess-rot", "SESSION=initial-cookie"); err != nil {
		t.Fatal(err)
	}
	sess, err := st.LoadSession(ctx, "sess-rot")
	if err != nil || sess == nil {
		t.Fatalf("LoadSession: %v", err)
	}
	if sess.ByytCookies["SESSION"] != "rotated-on-login" {
		t.Fatalf("expected rotated login cookie to be persisted, got %+v", sess.ByytCookies)
	}
}

func TestConcurrentPollQRLoginRunsCompleteQROnce(t *testing.T) {
	var completeCalls atomic.Int32
	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/login/code":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "qr-sess-ok", Path: "/"})
			fmt.Fprint(w, `{"code":200}`)
		case "/UserManager/queryxsxx":
			fmt.Fprint(w, `{"XH":"U202600001","XM":"扫码同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer byytSrv.Close()

	sisSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/connect/qrpage":
			fmt.Fprint(w, `<script>var sid = "mock1234567890abcdef1234567890ab";</script>`)
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			fmt.Fprint(w, `{"code":1,"data":"qr-auth-code"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer sisSrv.Close()

	var ssoSrv *httptest.Server
	ssoSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklck1234567890", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			fmt.Fprint(w, `{"code":200,"data":{}}`)
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app1",
					"returnUrl":   ssoSrv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mocklck1234567890",
					"url":         sisSrv.URL + "/connect/qrpage",
					"randomToken": "rand1",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			completeCalls.Add(1)
			time.Sleep(30 * time.Millisecond)
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=ok&state=null")
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprintf(w, `<script>var actionType="GET";var locationValue="%s";</script>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ssoSrv.Close()

	st := newTestStore(t)
	svc := NewService(st, Options{
		SSOBaseURL:  ssoSrv.URL,
		SISBaseURL:  sisSrv.URL,
		BYYTBaseURL: byytSrv.URL,
	})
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
		t.Fatalf("expected CompleteQR to run exactly once across %d concurrent polls, got %d", polls, got)
	}
}

func TestConcurrentPollQRLoginDifferentSessionKeysDoesNotConfirmUnactivatedSession(t *testing.T) {
	var completeCalls atomic.Int32
	completeStarted := make(chan struct{})
	completeRelease := make(chan struct{})
	var startOnce sync.Once

	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth/login/code":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "qr-sess-distinct", Path: "/"})
			fmt.Fprint(w, `{"code":200}`)
		case "/UserManager/queryxsxx":
			fmt.Fprint(w, `{"XH":"U202600002","XM":"并发扫码同学"}`)
		case "/user/me":
			fmt.Fprint(w, `{"role":[]}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer byytSrv.Close()

	sisSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/connect/qrpage":
			fmt.Fprint(w, `<script>var sid = "mock1234567890abcdef1234567890cd";</script>`)
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			fmt.Fprint(w, `{"code":1,"data":"qr-auth-code-2"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer sisSrv.Close()

	var ssoSrv *httptest.Server
	ssoSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklck1234567891", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			fmt.Fprint(w, `{"code":200,"data":{}}`)
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app1",
					"returnUrl":   ssoSrv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mocklck1234567891",
					"url":         sisSrv.URL + "/connect/qrpage",
					"randomToken": "rand2",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			completeCalls.Add(1)
			startOnce.Do(func() { close(completeStarted) })
			<-completeRelease
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=ok&state=null")
			w.Header().Set("Content-Type", "text/html")
			fmt.Fprintf(w, `<script>var actionType="GET";var locationValue="%s";</script>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ssoSrv.Close()

	st := newTestStore(t)
	svc := NewService(st, Options{
		SSOBaseURL:  ssoSrv.URL,
		SISBaseURL:  sisSrv.URL,
		BYYTBaseURL: byytSrv.URL,
	})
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

	// Launch first poll and wait until it holds item.mu inside CompleteQR.
	go func() {
		res, pErr := svc.PollQRLogin(ctx, keys[0], ch.ChallengeID)
		outCh <- pollOutcome{key: keys[0], res: res, err: pErr}
	}()
	<-completeStarted

	// Launch concurrent polls with distinct sessionKeys while item is still in qrPool.
	for _, k := range keys[1:] {
		key := k
		go func() {
			res, pErr := svc.PollQRLogin(ctx, key, ch.ChallengeID)
			outCh <- pollOutcome{key: key, res: res, err: pErr}
		}()
	}
	time.Sleep(20 * time.Millisecond)
	close(completeRelease)

	confirmedCount := 0
	expiredCount := 0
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
	if confirmedCount != 1 || expiredCount != len(keys)-1 {
		t.Fatalf("expected 1 confirmed and %d expired, got confirmed=%d expired=%d", len(keys)-1, confirmedCount, expiredCount)
	}
	if got := completeCalls.Load(); got != 1 {
		t.Fatalf("expected CompleteQR once, got %d", got)
	}
}

func TestWifiGenActiveStaysBoundedAndIsolatedAcrossSessions(t *testing.T) {
	reloginStarted := make(chan struct{})
	reloginRelease := make(chan struct{})
	var reloginOnce sync.Once

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "CH_ISO", Path: "/"})
			fmt.Fprint(w, `<form><input type="hidden" name="checkcode" value="4321"><div class="form-group hide" id="randomDiv"></div></form>`)
		case "/Self/login/verify":
			reloginOnce.Do(func() { close(reloginStarted) })
			<-reloginRelease
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_ISO_NEW", Path: "/"})
			w.WriteHeader(http.StatusOK)
		case "/Self/dashboard":
			if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_ISO_NEW") {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			fmt.Fprint(w, `<script>window.user=(function(u){return u;})({"userName":"U_A","leftMoney":15.0,"useFlow":80,"userStatus":"正常","packageName":"校园网"});</script>`)
		default:
			fmt.Fprint(w, `{"rows":[]}`)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	ctx := t.Context()
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:       "user-a",
		WifiCookie:      "SID_ISO_OLD",
		WifiMode:        "direct",
		WifiAccount:     "U_A",
		WifiPasswordMD5: wifi.HashPassword("pw"),
	}); err != nil {
		t.Fatal(err)
	}
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:   "user-b-0",
		ByytCookies: map[string]string{"SESSION": "b0"},
	}); err != nil {
		t.Fatal(err)
	}

	svc := NewService(st, Options{WifiDirectBaseURL: srv.URL})
	defer svc.Close()

	// Start silent relogin for user-a, then rotate & mutate many unrelated sessions for user-b.
	dashErrCh := make(chan error, 1)
	go func() {
		_, err := svc.GetWifiDashboard(ctx, "user-a", 2026)
		dashErrCh <- err
	}()
	<-reloginStarted

	prevKey := "user-b-0"
	for i := 1; i <= 200; i++ {
		nextKey := fmt.Sprintf("user-b-%d", i)
		if err := svc.RotateSession(ctx, prevKey, nextKey); err != nil {
			close(reloginRelease)
			t.Fatalf("RotateSession %d: %v", i, err)
		}
		prevKey = nextKey
	}
	_ = svc.LogoutWifi(ctx, prevKey)
	_ = svc.ForgetWifiCredentials(ctx, prevKey)
	close(reloginRelease)

	if err := <-dashErrCh; err != nil {
		t.Fatalf("unrelated session mutations must not abort user-a silent WiFi relogin: %v", err)
	}

	// Wait briefly for detached single-flight goroutine to release its tracker ref.
	deadline := time.Now().Add(time.Second)
	for {
		svc.wifiGenMu.Lock()
		n := len(svc.wifiGenActive)
		svc.wifiGenMu.Unlock()
		if n == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("expected wifiGenActive to return to 0 after idle, got %d", n)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestPoolsEvictionRotateSessionAndCleanupLifecycle(t *testing.T) {
	nowVal := time.Date(2026, 7, 10, 12, 0, 0, 0, time.UTC)
	var nowMu sync.Mutex
	nowFn := func() time.Time {
		nowMu.Lock()
		defer nowMu.Unlock()
		return nowVal
	}
	advance := func(d time.Duration) {
		nowMu.Lock()
		nowVal = nowVal.Add(d)
		nowMu.Unlock()
	}

	// 1. Bounded LRU + idle TTL for byytClientPool
	pool := newByytClientPool(3, 5*time.Minute, nowFn)
	for i := 1; i <= 4; i++ {
		pool.put(&byytClientEntry{
			key:    fmt.Sprintf("k%d", i),
			client: byyt.NewClient("http://127.0.0.1:1", nil, nil),
		})
	}
	if pool.len() != 3 {
		t.Fatalf("expected pool capped at 3, got %d", pool.len())
	}
	if _, ok := pool.get("k1"); ok {
		t.Fatal("expected oldest entry k1 evicted")
	}
	advance(6 * time.Minute)
	if evicted := pool.purgeIdle(nowFn()); evicted != 3 || pool.len() != 0 {
		t.Fatalf("expected 3 idle clients purged, got evicted=%d len=%d", evicted, pool.len())
	}

	// 2. Bounded capacity + TTL for challengePool
	cp := newChallengePool[string](3, 2*time.Minute, nowFn)
	for i := 1; i <= 5; i++ {
		cp.put(fmt.Sprintf("c%d", i), fmt.Sprintf("v%d", i))
	}
	if cp.len() != 3 {
		t.Fatalf("expected challenge pool capped at 3, got %d", cp.len())
	}
	if _, ok := cp.get("c1"); ok {
		t.Fatal("expected oldest challenge c1 evicted")
	}
	advance(3 * time.Minute)
	if removed := cp.purgeExpired(nowFn()); removed != 3 || cp.len() != 0 {
		t.Fatalf("expected 3 expired challenges removed, got %d (len=%d)", removed, cp.len())
	}

	// 3. RotateSession migrates storage and invalidates in-memory client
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
	if err := st.SaveSnapshot(ctx, "old-key", "grade_summary", domain.GradeSummary{EarnedCredits: 55}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.byytClientFor(ctx, "old-key"); err != nil {
		t.Fatal(err)
	}
	if err := svc.RotateSession(ctx, "old-key", "new-key"); err != nil {
		t.Fatalf("RotateSession: %v", err)
	}
	if _, ok := svc.clients.get("old-key"); ok {
		t.Fatal("RotateSession did not evict old client")
	}
	if oldSess, _ := st.LoadSession(ctx, "old-key"); oldSess != nil {
		t.Fatal("old session remained after RotateSession")
	}
	newSess, err := st.LoadSession(ctx, "new-key")
	if err != nil || newSess == nil || newSess.StudentID != "U1" {
		t.Fatalf("new session missing after RotateSession: %+v err=%v", newSess, err)
	}
	var sum domain.GradeSummary
	if found, _, err := st.LoadSnapshot(ctx, "new-key", "grade_summary", &sum); err != nil || !found || sum.EarnedCredits != 55 {
		t.Fatalf("rotated snapshot missing or unreadable: found=%v sum=%+v err=%v", found, sum, err)
	}

	// 4. StartCleanup background goroutine purges expired sessions and stops cleanly on Close().
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash: "expired-key",
		StudentID: "U_EXP",
		ExpiresAt: time.Now().Add(-time.Minute),
	}); err != nil {
		t.Fatal(err)
	}
	svc.StartCleanup(ctx)
	svc.StartCleanup(ctx) // idempotent second call must not spawn extra goroutine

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
	if err := svc.Close(); err != nil { // idempotent close
		t.Fatalf("second Close: %v", err)
	}
}

func TestDisableLocalWifiPortalFastReturnAndNegativeCache(t *testing.T) {
	st := newTestStore(t)

	// 1. DisableLocalWifiPortal returns <5ms with zero outbound probe.
	svcDisabled := NewService(st, Options{
		Mode:                   "web-server",
		DisableLocalWifiPortal: true,
	})
	defer svcDisabled.Close()

	start := time.Now()
	stResp := svcDisabled.GetWifiPortalStatus(t.Context())
	elapsed := time.Since(start)
	if stResp == nil || stResp.Reachable {
		t.Fatalf("expected unreachable portal status when disabled, got %+v", stResp)
	}
	if elapsed > 20*time.Millisecond {
		t.Fatalf("DisableLocalWifiPortal took too long (%v), expected <5ms", elapsed)
	}

	// 2. Unreachable portal triggers 30s negative cache avoiding repeated slow probes.
	var portalHits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		portalHits.Add(1)
		http.Error(w, "down", http.StatusServiceUnavailable)
	}))
	defer srv.Close()

	svcCached := NewService(st, Options{
		WifiPortalURL: srv.URL,
	})
	defer svcCached.Close()

	if p := svcCached.GetWifiPortalStatus(t.Context()); p.Reachable {
		t.Fatalf("expected unreachable portal, got %+v", p)
	}
	if p := svcCached.GetWifiPortalStatus(t.Context()); p.Reachable {
		t.Fatalf("expected cached unreachable portal, got %+v", p)
	}
	if portalHits.Load() != 1 {
		t.Fatalf("expected 30s negative cache to suppress second probe, got %d hits", portalHits.Load())
	}
}

func TestTodaySnapshotBeijingTimezoneAndAcademicCacheIsolation(t *testing.T) {
	var down atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "outage", http.StatusServiceUnavailable)
			return
		}
		switch r.URL.Path {
		case "/component/querydangqianxnxq":
			fmt.Fprint(w, `{"XN":"2025-2026","XQ":"2","XNXQ":"2025-2026-2"}`)
		case "/component/getXnxqByRq":
			rq := r.URL.Query().Get("rq")
			fmt.Fprintf(w, `{"content":{"rqxnxq":{"xn":"2025-2026","xq":"3","xnxq":"2025-2026-3","zc":2},"rq":%q}}`, rq)
		case "/cjgl/grcjcx/grcjcx":
			fmt.Fprint(w, `{"content":{"total":1,"list":[{"id":"g1","rwid":"t1","kcdm":"CS101","kcmc":"算法","xf":3,"xscj":"95"}]}}`)
		case "/component/queryTongZhiGongGaoPage":
			ps := 20
			if r.FormValue("pageSize") == "3" {
				ps = 3
			}
			var items []map[string]any
			for i := 1; i <= ps; i++ {
				items = append(items, map[string]any{"id": fmt.Sprintf("n%d", i), "bt": fmt.Sprintf("通知%d", i)})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"total": 20, "list": items})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	st := newTestStore(t)
	ctx := t.Context()
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:   "tz-user",
		StudentID:   "U1",
		ByytCookies: map[string]string{"SESSION": "s"},
	}); err != nil {
		t.Fatal(err)
	}

	svc := NewService(st, Options{BYYTBaseURL: srv.URL})
	defer svc.Close()
	// 2026-07-10 17:30 UTC == 2026-07-11 01:30 Asia/Shanghai
	svc.now = func() time.Time { return time.Date(2026, 7, 10, 17, 30, 0, 0, time.UTC) }

	// 1. Invalid dateStr returns ErrInvalidInput.
	if _, err := svc.GetAcademicContext(ctx, "tz-user", "not-a-date"); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for invalid dateStr, got %v", err)
	}

	// 2. Today query stores 2026-07-11 (Beijing date under UTC host).
	todayCtx, err := svc.GetAcademicContext(ctx, "tz-user", "")
	if err != nil || todayCtx.Date != "2026-07-11" {
		t.Fatalf("expected Beijing today 2026-07-11, got %+v err=%v", todayCtx, err)
	}

	// 3. Historical query must NOT overwrite today's cached academic_context.
	histCtx, err := svc.GetAcademicContext(ctx, "tz-user", "2026-05-01")
	if err != nil || histCtx.Date != "2026-05-01" {
		t.Fatalf("expected historical date 2026-05-01, got %+v err=%v", histCtx, err)
	}
	snap, err := svc.GetTodaySnapshot(ctx, "tz-user")
	if err != nil || snap.Academic == nil || snap.Academic.Date != "2026-07-11" || snap.Academic.CachedAt <= 0 {
		t.Fatalf("today snapshot overwritten or wrong Beijing date: %+v err=%v", snap, err)
	}

	// 4. Keyword grade search must NOT write to SQLite snapshots.
	if _, err := svc.GetGrades(ctx, "tz-user", "", "", "算法", 1, 20); err != nil {
		t.Fatal(err)
	}
	var kwSnap domain.GradePage
	if found, _, _ := st.LoadSnapshot(ctx, "tz-user", "grades:::算法:1:20", &kwSnap); found {
		t.Fatal("keyword grade query should not persist into SQLite snapshots")
	}

	// 5. Notices pageSize=20 cache must NOT be truncated by Today's pageSize=3 fetch.
	if _, err := svc.GetNotices(ctx, "tz-user", 1, 20); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.GetNotices(ctx, "tz-user", 1, 3); err != nil {
		t.Fatal(err)
	}
	down.Store(true)
	offlineFull, err := svc.GetNotices(ctx, "tz-user", 1, 20)
	if err != nil || !offlineFull.Offline || offlineFull.CachedAt <= 0 || len(offlineFull.Items) != 20 {
		t.Fatalf("expected 20 offline notices preserved, got %+v err=%v", offlineFull, err)
	}
}

func BenchmarkGetTodaySnapshot(b *testing.B) {
	st := newTestStore(b)
	ctx := context.Background()
	if err := st.SaveSession(ctx, &storage.StoredSession{
		TokenHash:   "bench-user",
		StudentID:   "U202600001",
		ByytCookies: map[string]string{"SESSION": "bench-cookie"},
	}); err != nil {
		b.Fatal(err)
	}
	week := 10
	todayStr := domain.BeijingNow().Format(time.DateOnly)
	_ = st.SaveSnapshot(ctx, "bench-user", "academic_context", domain.AcademicContext{
		Date: todayStr, IsInTeachingWeek: true, Week: &week,
		TeachingTerm: domain.Term{Year: "2026-2027", Semester: "1", Code: "2026-2027-1"},
	})
	_ = st.SaveSnapshot(ctx, "bench-user", scheduleKey("2026-2027", "1", &week), domain.ScheduleResult{
		Term: "2026-2027-1", Week: &week,
		Items: []domain.ScheduleCourse{
			{CourseCode: "CS101", CourseName: "操作系统", Weekday: 1, StartPeriod: 1, EndPeriod: 2, Weeks: []int{1, 2, 10}},
			{CourseCode: "CS102", CourseName: "计算机网络", Weekday: 2, StartPeriod: 3, EndPeriod: 4, Weeks: []int{1, 2, 10}},
		},
	})
	_ = st.SaveSnapshot(ctx, "bench-user", "grade_summary", domain.GradeSummary{EarnedCredits: 88.5, PassedCourses: 32})
	_ = st.SaveSnapshot(ctx, "bench-user", noticesLegacyPage1Key, domain.NoticePage{
		Items: []domain.NoticeItem{
			{ID: "1", Title: "选课通知"},
			{ID: "2", Title: "考试安排"},
			{ID: "3", Title: "放假通知"},
		},
		Total: 3,
	})

	svc := NewService(st, Options{BYYTBaseURL: "http://127.0.0.1:1"})
	defer svc.Close()

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		snap, err := svc.GetTodaySnapshot(ctx, "bench-user")
		if err != nil || snap.Academic == nil || snap.Schedule == nil || snap.Summary == nil || snap.Notices == nil {
			b.Fatalf("unexpected snapshot: %+v err=%v", snap, err)
		}
	}
}
