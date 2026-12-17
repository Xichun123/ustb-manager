package sso_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"ustb-manager/core/sso"
)

func TestQRAuthFullFlow(t *testing.T) {
	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/oauth/login/code" || r.URL.Query().Get("code") != "mock-oauth-code" {
			http.Error(w, "bad oauth callback", http.StatusBadRequest)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: "INCO", Value: "mock-inco-cookie", Path: "/", HttpOnly: true})
		http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "mock-byyt-cookie", Path: "/", HttpOnly: true})
		_, _ = w.Write([]byte(`{"code":200}`))
	}))
	defer byytSrv.Close()

	pollStep := 0
	sisSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/connect/qrpage":
			_, _ = w.Write([]byte(`<script>var sid = "mock1234567890abcdef1234567890ab";</script>`))
		case "/connect/qrimg":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a})
		case "/connect/state":
			pollStep++
			switch pollStep {
			case 1:
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 4})
			case 2:
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 2})
			default:
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 1, "data": "mock-auth-code"})
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer sisSrv.Close()

	var ssoSrv *httptest.Server
	ssoSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=context_oauth2_mocklck&entityId=YW2025006", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 200, "data": map[string]any{}})
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "mock-app",
					"returnUrl":   ssoSrv.URL + "/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=context_oauth2_mocklck",
					"url":         sisSrv.URL + "/connect/qrpage",
					"randomToken": "mock-rand",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			if r.URL.Query().Get("auth_code") != "mock-auth-code" || r.URL.Query().Get("appid") != "mock-app" {
				http.Error(w, "invalid callback params", http.StatusBadRequest)
				return
			}
			// Mirror real USTB SSO JS handoff page (var actionType / var locationValue).
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=mock-oauth-code&state=null")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = fmt.Fprintf(w, `<html><script>var actionType = "GET"; var locationValue = "%s";</script></html>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ssoSrv.Close()

	client, err := sso.NewClient(ssoSrv.URL, sisSrv.URL, nil)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	ctx := context.Background()
	ch, err := client.StartQR(ctx, sso.BYYTClientID, byytSrv.URL+"/oauth/login/code")
	if err != nil {
		t.Fatalf("StartQR: %v", err)
	}
	if !strings.HasPrefix(ch.QRImageBase64, "data:image/png;base64,") {
		t.Fatalf("missing png data URI prefix")
	}

	p1, err := client.PollQR(ctx, ch.SID)
	if err != nil || p1.Status != "pending" {
		t.Fatalf("expected pending, got %+v err=%v", p1, err)
	}
	p2, err := client.PollQR(ctx, ch.SID)
	if err != nil || p2.Status != "scanned" {
		t.Fatalf("expected scanned, got %+v err=%v", p2, err)
	}
	p3, err := client.PollQR(ctx, ch.SID)
	if err != nil || p3.Status != "confirmed" {
		t.Fatalf("expected confirmed, got %+v err=%v", p3, err)
	}

	if err := client.CompleteQR(ctx, ch, p3.AuthCode); err != nil {
		t.Fatalf("CompleteQR: %v", err)
	}

	cookies := client.CookiesFor(byytSrv.URL)
	if cookies["SESSION"] != "mock-byyt-cookie" || cookies["INCO"] != "mock-inco-cookie" {
		t.Fatalf("expected BYYT INCO/SESSION cookies, got %+v", cookies)
	}
}

func TestSMSAuthWithPuzzleFlow(t *testing.T) {
	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "mock-sms-session", Path: "/"})
		_, _ = w.Write([]byte(`{"code":200}`))
	}))
	defer byytSrv.Close()

	ssoSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=context_oauth2_smslck&entityId=YW2025006", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"authMethods": []map[string]any{
						{"moduleCode": "userAndSms", "authChainCode": "chain_sms_01"},
					},
				},
			})
		case "/idp/captcha/checkOpen":
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 200, "data": true})
		case "/idp/captcha/getBlockPuzzle":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]string{
					"originalImageBase64": "iVBORw0KGgo=",
					"jigsawImageBase64":   "iVBORw0KGgo=",
					"token":               "puzzle-token-1",
				},
			})
		case "/idp/authn/sendSmsMsg":
			var body map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["token"] != "puzzle-token-1" || !strings.Contains(body["pointJson"], `"x":142`) {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"code": 200,
					"data": map[string]any{"data": map[string]any{"code": "5054", "message": "puzzle failed"}},
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{"data": map[string]any{"code": "200"}},
			})
		case "/idp/authn/authExecute":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["authChainCode"] != "chain_sms_01" {
				http.Error(w, "missing authChainCode", http.StatusBadRequest)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code":       200,
				"loginToken": "mock-login-token-xyz",
			})
		case "/idp/authCenter/authnEngine":
			if r.Method != http.MethodPost {
				http.Error(w, "expected POST", http.StatusMethodNotAllowed)
				return
			}
			_ = r.ParseForm()
			if r.FormValue("loginToken") != "mock-login-token-xyz" {
				http.Error(w, "bad loginToken", http.StatusBadRequest)
				return
			}
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=smsok&state=null")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = fmt.Fprintf(w, `<html><script>var actionType = "GET"; var locationValue = "%s";</script></html>`, dest)
		default:
			http.NotFound(w, r)
		}
	}))
	defer ssoSrv.Close()

	client, err := sso.NewClient(ssoSrv.URL, ssoSrv.URL, nil)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	ctx := context.Background()
	ch, err := client.StartSMS(ctx, sso.BYYTClientID, byytSrv.URL+"/oauth/login/code")
	if err != nil {
		t.Fatalf("StartSMS: %v", err)
	}
	if ch.AuthChainCode != "chain_sms_01" {
		t.Fatalf("expected authChainCode=chain_sms_01, got %q", ch.AuthChainCode)
	}
	if err := client.SendSMSCode(ctx, ch, "13800138000", 50, 5); err == nil {
		t.Fatalf("expected bad puzzle coordinate to fail")
	}
	if err := client.SendSMSCode(ctx, ch, "13800138000", 142, 5); err != nil {
		t.Fatalf("SendSMSCode with correct coordinate: %v", err)
	}
	if err := client.VerifySMS(ctx, ch, sso.BYYTClientID, "13800138000", "123456"); err != nil {
		t.Fatalf("VerifySMS: %v", err)
	}

	cookies := client.CookiesFor(byytSrv.URL)
	if cookies["SESSION"] != "mock-sms-session" {
		t.Fatalf("expected BYYT SESSION cookie after SMS login, got %+v", cookies)
	}
}
