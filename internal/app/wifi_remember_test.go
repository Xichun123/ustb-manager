package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/core/wifi"
)

func wifiTestService(t *testing.T, handler http.HandlerFunc) (*Service, *storage.Store) {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	st := newTestStore(t)
	svc := NewService(st, Options{
		Mode:              "client-direct",
		WifiDirectBaseURL: srv.URL,
	})
	t.Cleanup(func() { _ = svc.Close() })
	return svc, st
}

func TestWifiRememberPasswordAutoReloginAndForget(t *testing.T) {
	const (
		sessionKey = "local-wifi-test"
		account    = "U202400001"
		password   = "demo-campus-secret"
	)
	expectedMD5 := wifi.HashPassword(password)

	var (
		validCookie     atomic.Value
		captchaRequired atomic.Bool
		passwordChanged atomic.Bool
		verifyCount     atomic.Int32
	)
	validCookie.Store("SID_1")

	svc, st := wifiTestService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "CHALLENGE_SID", Path: "/"})
			divClass := "form-group hide"
			if captchaRequired.Load() {
				divClass = "form-group"
			}
			fmt.Fprintf(w, `<form><input type="hidden" name="checkcode" value="4321"><div class="%s" id="randomDiv"></div></form>`, divClass)
		case "/Self/login/randomCode":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 0x50, 0x4e, 0x47})
		case "/Self/login/verify":
			if err := r.ParseForm(); err != nil {
				t.Errorf("parse form: %v", err)
			}
			n := verifyCount.Add(1)
			wantMD5 := expectedMD5
			if passwordChanged.Load() {
				wantMD5 = wifi.HashPassword("changed-secret")
			}
			if r.FormValue("account") == account && r.FormValue("password") == wantMD5 {
				nextSID := fmt.Sprintf("SID_%d", n)
				validCookie.Store(nextSID)
				http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: nextSID, Path: "/"})
			} else {
				http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "BAD_SID", Path: "/"})
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok"))
		case "/Self/dashboard":
			want := validCookie.Load().(string)
			if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID="+want) {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":18.5,"useFlow":1024,"leftFlow":2048,"userStatus":"正常","packageName":"校园网"});</script>`))
		default:
			_, _ = w.Write([]byte(`{"rows":[]}`))
		}
	})

	ctx := context.Background()

	// 1. Login with remember=true and verify AuthStatus exposes only non-secret metadata.
	ch, err := svc.StartWifiLogin(ctx, "direct")
	if err != nil {
		t.Fatalf("StartWifiLogin: %v", err)
	}
	status, err := svc.VerifyWifiLogin(ctx, sessionKey, ch.Token, account, password, "", true)
	if err != nil {
		t.Fatalf("VerifyWifiLogin(remember=true): %v", err)
	}
	if !status.WifiAuthenticated || !status.WifiSaved || status.WifiSavedAccount != account {
		t.Fatalf("unexpected AuthStatus after save: %+v", status)
	}
	statusJSON, _ := json.Marshal(status)
	if strings.Contains(string(statusJSON), password) || strings.Contains(string(statusJSON), expectedMD5) {
		t.Fatalf("AuthStatus leaked secret material: %s", string(statusJSON))
	}

	// Verify stored session holds only MD5 digest (never plaintext) and works after reload.
	sess, err := st.LoadSession(ctx, sessionKey)
	if err != nil || sess == nil || sess.WifiPasswordMD5 != expectedMD5 {
		t.Fatalf("stored session missing expected MD5 digest: %+v %v", sess, err)
	}

	// 2. Simulate server-side JSESSIONID expiration: GetWifiDashboard should silently auto re-login!
	validCookie.Store("EXPIRED_ON_SERVER")
	beforeCount := verifyCount.Load()
	dash, err := svc.GetWifiDashboard(ctx, sessionKey, 2026)
	if err != nil {
		t.Fatalf("GetWifiDashboard auto re-login failed: %v", err)
	}
	if dash.Account.Account != account || verifyCount.Load() != beforeCount+1 {
		t.Fatalf("expected 1 silent auto re-login, got count %d -> %d, dash=%+v", beforeCount, verifyCount.Load(), dash)
	}

	// 3. When captcha is required during expiration, auto re-login must NOT bypass captcha.
	validCookie.Store("EXPIRED_AGAIN")
	captchaRequired.Store(true)
	if _, err := svc.GetWifiDashboard(ctx, sessionKey, 2026); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired when captcha required, got %v", err)
	}
	captchaRequired.Store(false)

	// 4. Explicit LogoutWifi preserves saved credentials for 1-click re-login with empty password.
	if err := svc.LogoutWifi(ctx, sessionKey); err != nil {
		t.Fatalf("LogoutWifi: %v", err)
	}
	if _, err := svc.GetWifiDashboard(ctx, sessionKey, 2026); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired after explicit logout, got %v", err)
	}
	ch2, err := svc.StartWifiLogin(ctx, "direct")
	if err != nil {
		t.Fatalf("StartWifiLogin #2: %v", err)
	}
	// Empty password must be rejected for a different account.
	if _, err := svc.VerifyWifiLogin(ctx, sessionKey, ch2.Token, "U999999999", "", "", true); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for mismatched account with empty password, got %v", err)
	}
	// Empty password succeeds for the remembered account using the same challenge token (not burned on validation error).
	if _, err := svc.VerifyWifiLogin(ctx, sessionKey, ch2.Token, account, "", "", true); err != nil {
		t.Fatalf("VerifyWifiLogin with saved password failed: %v", err)
	}

	// 5. If the school password changed, auto re-login surfaces a clear non-expired error.
	validCookie.Store("EXPIRED_AFTER_PW_CHANGE")
	passwordChanged.Store(true)
	_, err = svc.GetWifiDashboard(ctx, sessionKey, 2026)
	if err == nil || errors.Is(err, domain.ErrSessionExpired) || !strings.Contains(err.Error(), "已记住的校园网密码") {
		t.Fatalf("expected clear password-changed error, got %v", err)
	}

	// 6. ForgetWifiCredentials wipes saved account & digest cleanly.
	if err := svc.ForgetWifiCredentials(ctx, sessionKey); err != nil {
		t.Fatalf("ForgetWifiCredentials: %v", err)
	}
	afterForget, err := svc.AuthStatus(ctx, sessionKey)
	if err != nil {
		t.Fatalf("AuthStatus after forget: %v", err)
	}
	if afterForget.WifiSaved || afterForget.WifiSavedAccount != "" {
		t.Fatalf("expected cleared WifiSaved status, got %+v", afterForget)
	}
}

func TestWifiLoginEscalatesToCaptchaAcrossRetryPoolAndSilentRelogin(t *testing.T) {
	const (
		sessionKey = "local-wifi-captcha-escalation"
		account    = "U202400001"
		password   = "demo-campus-secret"
	)

	var (
		sessionNeedsCaptcha atomic.Bool
		validCookie         atomic.Value
		randomSeq           atomic.Int32
	)
	validCookie.Store("")

	svc, _ := wifiTestService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/Self/login/":
			if !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID=SID_ESCALATE") {
				http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_ESCALATE", Path: "/Self"})
			}
			if sessionNeedsCaptcha.Load() {
				_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="chk-cap"><div class="form-group" id="randomDiv" data-trytimes="1"></div></form>
				<script>(function (tip) { if (tip) { $(html).appendTo("#errorTip"); } })('请输入验证码');</script>`))
				return
			}
			_, _ = w.Write([]byte(`<form><input type="hidden" name="checkcode" value="chk-init"><div class="form-group hide" id="randomDiv" data-trytimes=""></div></form>`))
		case "/Self/login/randomCode":
			n := randomSeq.Add(1)
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', byte(n)})
		case "/Self/login/verify":
			_ = r.ParseForm()
			if r.FormValue("code") == "" {
				sessionNeedsCaptcha.Store(true)
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			if r.FormValue("checkcode") == "chk-cap" && r.FormValue("code") == "9988" {
				validCookie.Store("SID_OK")
				http.SetCookie(w, &http.Cookie{Name: "JSESSIONID", Value: "SID_OK", Path: "/Self"})
				http.Redirect(w, r, "/Self/dashboard", http.StatusFound)
				return
			}
			http.Redirect(w, r, "/Self/login/", http.StatusFound)
		case "/Self/dashboard":
			want, _ := validCookie.Load().(string)
			if want == "" || !strings.Contains(r.Header.Get("Cookie"), "JSESSIONID="+want) {
				http.Redirect(w, r, "/Self/login/", http.StatusFound)
				return
			}
			_, _ = w.Write([]byte(`<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":18.5,"useFlow":1024,"leftFlow":2048,"userStatus":"正常","packageName":"校园网"});</script>`))
		default:
			_, _ = w.Write([]byte(`{"rows":[]}`))
		}
	})

	ctx := context.Background()

	// 1. Initial start has hidden captcha; verify escalates with exact error and stashes NextChallenge.
	ch, err := svc.StartWifiLogin(ctx, "direct")
	if err != nil || ch.CaptchaRequired {
		t.Fatalf("StartWifiLogin: ch=%+v err=%v", ch, err)
	}
	if _, err := svc.VerifyWifiLogin(ctx, sessionKey, ch.Token, account, password, "", true); err == nil || err.Error() != "请输入验证码" {
		t.Fatalf("expected '请输入验证码' error, got %v", err)
	}

	// 2. RefreshWifiLogin with failed token immediately yields the session-preserved captcha challenge.
	retryCh, err := svc.RefreshWifiLogin(ctx, "direct", ch.Token)
	if err != nil || !retryCh.CaptchaRequired || retryCh.CaptchaBase64 == "" {
		t.Fatalf("expected revealed captcha on RefreshWifiLogin, got ch=%+v err=%v", retryCh, err)
	}

	// 3. Clicking captcha refresh rotates the PNG in-place without dropping CaptchaRequired.
	rotatedCh, err := svc.RefreshWifiLogin(ctx, "direct", retryCh.Token)
	if err != nil || !rotatedCh.CaptchaRequired || rotatedCh.CaptchaBase64 == retryCh.CaptchaBase64 {
		t.Fatalf("expected in-place captcha PNG rotation, got ch=%+v err=%v", rotatedCh, err)
	}

	// 4. Submitting with the captcha succeeds and persists remembered credentials.
	st, err := svc.VerifyWifiLogin(ctx, sessionKey, rotatedCh.Token, account, password, "9988", true)
	if err != nil || !st.WifiAuthenticated || !st.WifiSaved {
		t.Fatalf("VerifyWifiLogin with escalated captcha failed: st=%+v err=%v", st, err)
	}

	// 5. If session later expires and server requires captcha mid-relogin, silent relogin returns ErrSessionExpired (not false password-changed error).
	validCookie.Store("EXPIRED_NOW")
	sessionNeedsCaptcha.Store(false)
	if _, err := svc.GetWifiDashboard(ctx, sessionKey, 2026); !errors.Is(err, domain.ErrSessionExpired) {
		t.Fatalf("expected ErrSessionExpired when silent relogin hits captcha gate, got %v", err)
	}
}
