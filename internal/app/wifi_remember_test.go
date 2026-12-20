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
	t.Cleanup(func() { st.Close() })

	return NewService(st, Options{
		Mode:              "client-direct",
		WifiDirectBaseURL: srv.URL,
	}), st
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
