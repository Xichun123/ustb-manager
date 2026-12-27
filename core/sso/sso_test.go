package sso_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"ustb-manager/core/domain"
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

func TestSSOHTTPErrorsOversizedJSONAndCancellation(t *testing.T) {
	var mode atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode.Load() {
		case 1:
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte("<html>502 Bad Gateway</html>"))
		case 2:
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte("rate limited"))
		case 3:
			// Oversized JSON payload > 512 KiB
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"code":4,"message":"` + strings.Repeat("a", 600*1024) + `"}`))
		default:
			<-r.Context().Done()
		}
	}))
	defer srv.Close()

	client, err := sso.NewClient(srv.URL, srv.URL, nil)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}

	// 1. 502 Bad Gateway -> ErrUnavailable (not JSON decode error)
	mode.Store(1)
	if _, err := client.PollQR(context.Background(), "sid-1"); !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable on 502, got %v", err)
	}

	// 2. 429 Too Many Requests -> ErrRateLimited
	mode.Store(2)
	if _, err := client.PollQR(context.Background(), "sid-1"); !errors.Is(err, domain.ErrRateLimited) {
		t.Fatalf("expected ErrRateLimited on 429, got %v", err)
	}

	// 3. Oversized JSON > 512 KiB rejected cleanly
	mode.Store(3)
	if _, err := client.PollQR(context.Background(), "sid-1"); err == nil || !strings.Contains(err.Error(), "上限") {
		t.Fatalf("expected size-limit error on oversized JSON, got %v", err)
	}

	// 4. Context cancellation preserved (never masked as ErrUnavailable)
	mode.Store(0)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := client.PollQR(ctx, "sid-1"); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
}

func TestSSORedirectAllowlistBlocksSSRFAndUserinfo(t *testing.T) {
	var evilHits atomic.Int32
	evilSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		evilHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer evilSrv.Close()

	var (
		qrPageTarget atomic.Value
		handoffURL   atomic.Value
		smsNextURL   atomic.Value
		httpRedirect atomic.Bool
	)
	qrPageTarget.Store(evilSrv.URL + "/steal")
	handoffURL.Store(evilSrv.URL + "/handoff")
	smsNextURL.Store(evilSrv.URL + "/sms-next")

	ssoSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authCenter/authenticate":
			http.Redirect(w, r, "/ac/#/index?lck=mocklck", http.StatusFound)
		case "/idp/authn/queryAuthMethods":
			_, _ = w.Write([]byte(`{"code":200,"data":{}}`))
		case "/idp/authn/getMicroQr":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": "200",
				"data": map[string]string{
					"appId":       "app",
					"returnUrl":   "/idp/authCenter/thirdPartyAuthEngine",
					"url":         qrPageTarget.Load().(string),
					"randomToken": "tok",
				},
			})
		case "/idp/authCenter/thirdPartyAuthEngine":
			if httpRedirect.Load() {
				http.Redirect(w, r, evilSrv.URL+"/redirected", http.StatusFound)
				return
			}
			dest := url.QueryEscape(handoffURL.Load().(string))
			_, _ = fmt.Fprintf(w, `<script>var actionType = "GET"; var locationValue = "%s";</script>`, dest)
		case "/idp/authn/authExecute":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]string{"redirectUrl": smsNextURL.Load().(string)},
			})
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

	// 1. StartQR blocks unconfigured loopback/external/metadata/userinfo/non-standard-port URLs
	badTargets := []string{
		evilSrv.URL + "/steal",
		"https://evil.example.com/qrpage",
		"http://169.254.169.254/latest/meta-data/",
		"https://user:pass@portal.ustb.edu.cn/qrpage",
		"https://portal.ustb.edu.cn:6379/qrpage",
		"//evil.example.com/protocol-relative",
	}
	for _, target := range badTargets {
		qrPageTarget.Store(target)
		if _, err := client.StartQR(ctx, sso.BYYTClientID, ssoSrv.URL+"/oauth/login/code"); err == nil || errors.Is(err, domain.ErrUnavailable) {
			t.Fatalf("expected allowlist rejection for %q, got %v", target, err)
		}
	}

	// 2. CompleteQR blocks malicious ReturnURL
	if err := client.CompleteQR(ctx, &domain.QRChallenge{ReturnURL: evilSrv.URL + "/callback"}, "code-1"); err == nil || errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected CompleteQR to reject untrusted ReturnURL, got %v", err)
	}

	// 3. finishAuthDestination blocks malicious JS locationValue
	handoffURL.Store(evilSrv.URL + "/handoff")
	if err := client.CompleteQR(ctx, &domain.QRChallenge{ReturnURL: "/idp/authCenter/thirdPartyAuthEngine"}, "code-1"); err == nil || errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected finishAuthDestination to reject untrusted target, got %v", err)
	}

	// 4. HTTP 302 redirect to untrusted host blocked by CheckRedirect (and NOT masked as ErrUnavailable)
	httpRedirect.Store(true)
	if err := client.CompleteQR(ctx, &domain.QRChallenge{ReturnURL: "/idp/authCenter/thirdPartyAuthEngine"}, "code-1"); err == nil || errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected CheckRedirect to reject untrusted 302 hop, got %v", err)
	}
	httpRedirect.Store(false)

	// 5. VerifySMS blocks untrusted redirectUrl
	if err := client.VerifySMS(ctx, &domain.SMSChallenge{LCK: "mocklck"}, sso.BYYTClientID, "13800138000", "123456"); err == nil || errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected VerifySMS to reject untrusted redirectUrl, got %v", err)
	}

	if evilHits.Load() != 0 {
		t.Fatalf("untrusted target must never be contacted, got %d hits", evilHits.Load())
	}
}

type countingTransport struct {
	base  http.RoundTripper
	calls atomic.Int32
}

func (ct *countingTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	ct.calls.Add(1)
	return ct.base.RoundTrip(req)
}

func TestSSOClonesTransportAndIsolatesCookieJar(t *testing.T) {
	var leakedCookie atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.Header.Get("Cookie"), "PREEXISTING=secret") {
			leakedCookie.Store(true)
		}
		if r.URL.Path == "/connect/state" {
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 4})
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	callerJar, _ := cookiejar.New(nil)
	u, _ := url.Parse(srv.URL)
	callerJar.SetCookies(u, []*http.Cookie{{Name: "PREEXISTING", Value: "secret", Path: "/"}})

	ct := &countingTransport{base: srv.Client().Transport}
	callerClient := &http.Client{
		Transport: ct,
		Jar:       callerJar,
	}

	client, err := sso.NewClient(srv.URL, srv.URL, callerClient)
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	if _, err := client.PollQR(context.Background(), "sid-123"); err != nil {
		t.Fatalf("PollQR: %v", err)
	}
	if ct.calls.Load() != 1 {
		t.Fatalf("expected caller Transport to be reused, got %d calls", ct.calls.Load())
	}
	if leakedCookie.Load() {
		t.Fatalf("SSO client leaked caller CookieJar into isolated login challenge")
	}
	if callerClient.Jar != callerJar || callerClient.CheckRedirect != nil {
		t.Fatalf("NewClient must not mutate caller http.Client")
	}
}

func TestVerifySMSHandlesArrayDataCode4340AndSecondFactor(t *testing.T) {
	byytSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "mock-sms-array-ok", Path: "/"})
		_, _ = w.Write([]byte(`{"code":200}`))
	}))
	defer byytSrv.Close()

	var responseBody atomic.Value
	var ssoSrv *httptest.Server
	ssoSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/idp/authn/authExecute":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(responseBody.Load().(string)))
		case "/idp/authCenter/authnEngine", "/idp/redirect-4340":
			dest := url.QueryEscape(byytSrv.URL + "/oauth/login/code?code=ok&state=null")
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
	// Register byytSrv in allowlist via StartQR/bootstrap or direct VerifySMS with matching redirect host.
	_, _ = client.StartSMS(context.Background(), sso.BYYTClientID, byytSrv.URL+"/oauth/login/code")
	ch := &domain.SMSChallenge{LCK: "lck-1", AuthChainCode: "chain-1"}

	// 1. data: [] with top-level loginToken (BambooCloud real-world shape).
	responseBody.Store(`{"code":200,"loginToken":"tok-array","data":[]}`)
	if err := client.VerifySMS(context.Background(), ch, sso.BYYTClientID, "13800138000", "654321"); err != nil {
		t.Fatalf("VerifySMS with data=[] failed: %v", err)
	}
	if client.CookiesFor(byytSrv.URL)["SESSION"] != "mock-sms-array-ok" {
		t.Fatalf("missing BYYT SESSION cookie after data=[] login")
	}

	// 2. data: [] on business error surfaces clean server message (never Go struct unmarshal error).
	responseBody.Store(`{"code":500,"message":"动态码不正确或已过期","data":[]}`)
	if err := client.VerifySMS(context.Background(), ch, sso.BYYTClientID, "13800138000", "000000"); err == nil || err.Error() != "动态码不正确或已过期" {
		t.Fatalf("expected clean server error message, got %v", err)
	}

	// 3. code: 4340 with string data URL.
	responseBody.Store(fmt.Sprintf(`{"code":4340,"data":"%s/idp/redirect-4340"}`, ssoSrv.URL))
	if err := client.VerifySMS(context.Background(), ch, sso.BYYTClientID, "13800138000", "654321"); err != nil {
		t.Fatalf("VerifySMS with code 4340 string data failed: %v", err)
	}

	// 4. second: true returns clear Chinese guidance.
	responseBody.Store(`{"code":200,"second":true,"data":[]}`)
	if err := client.VerifySMS(context.Background(), ch, sso.BYYTClientID, "13800138000", "654321"); err == nil || !strings.Contains(err.Error(), "二次验证") {
		t.Fatalf("expected second-factor message, got %v", err)
	}
}

type flakyFirstDialTransport struct {
	base      http.RoundTripper
	failCount atomic.Int32
	calls     atomic.Int32
}

func (f *flakyFirstDialTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	n := f.calls.Add(1)
	if n <= f.failCount.Load() {
		return nil, errors.New("read tcp 10.60.1.1:42416->202.204.49.223:443: read: software caused connection abort")
	}
	return f.base.RoundTrip(req)
}

func TestPollQRRetriesStaleSocketAndSanitizesTransportErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"code": 1, "data": "auth-after-retry"})
	}))
	defer srv.Close()

	// 1. First dial fails with ECONNABORTED (Android background socket kill), second succeeds.
	ft := &flakyFirstDialTransport{base: srv.Client().Transport}
	ft.failCount.Store(1)
	client, err := sso.NewClient(srv.URL, srv.URL, &http.Client{Transport: ft})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	res, err := client.PollQR(context.Background(), "secret-sid-123456")
	if err != nil || res.Status != "confirmed" || res.AuthCode != "auth-after-retry" || ft.calls.Load() != 2 {
		t.Fatalf("expected stale-socket retry success, got res=%+v calls=%d err=%v", res, ft.calls.Load(), err)
	}

	// 2. Persistent network failure returns sanitized ErrUnavailable (never leaking sid or TCP IP).
	ft2 := &flakyFirstDialTransport{base: srv.Client().Transport}
	ft2.failCount.Store(5)
	client2, err := sso.NewClient(srv.URL, srv.URL, &http.Client{Transport: ft2})
	if err != nil {
		t.Fatalf("NewClient: %v", err)
	}
	_, err = client2.PollQR(context.Background(), "secret-sid-123456")
	if !errors.Is(err, domain.ErrUnavailable) {
		t.Fatalf("expected ErrUnavailable, got %v", err)
	}
	if strings.Contains(err.Error(), "secret-sid-123456") || strings.Contains(err.Error(), "202.204.49.223") || strings.Contains(err.Error(), "read tcp") {
		t.Fatalf("transport error leaked raw URL/sid/IP details: %q", err.Error())
	}
}
