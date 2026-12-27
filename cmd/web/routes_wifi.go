package main

import (
	"context"
	"net/http"

	"ustb-manager/core/domain"
)

func registerWifiRoutes(r *routes) {
	svc, sm := r.svc, r.sm

	handle(r, http.MethodGet, "/api/wifi/portal", "get-wifi-portal-status",
		func(ctx context.Context, _ *noInput) (*domain.WifiPortalStatus, error) {
			return svc.GetWifiPortalStatus(ctx), nil
		})

	type wifiStartIn struct {
		Body struct {
			PreferMode string `json:"preferMode,omitempty" maxLength:"32"`
			PrevToken  string `json:"prevToken,omitempty" maxLength:"256"`
		}
	}
	handle(r, http.MethodPost, "/api/wifi/login/start", "start-wifi-login",
		func(ctx context.Context, in *wifiStartIn) (*domain.WifiLoginChallenge, error) {
			if in.Body.PrevToken != "" {
				return svc.RefreshWifiLogin(ctx, in.Body.PreferMode, in.Body.PrevToken)
			}
			return svc.StartWifiLogin(ctx, in.Body.PreferMode)
		})

	type wifiVerifyIn struct {
		Body struct {
			Token       string `json:"token" minLength:"1" maxLength:"256"`
			Account     string `json:"account,omitempty" maxLength:"128"`
			Password    string `json:"password,omitempty" maxLength:"256"`
			CaptchaCode string `json:"captchaCode,omitempty" maxLength:"32"`
			Remember    bool   `json:"remember,omitempty"`
		}
	}
	handle(r, http.MethodPost, "/api/wifi/login/verify", "verify-wifi-login",
		func(ctx context.Context, in *wifiVerifyIn) (*domain.AuthStatus, error) {
			return r.withAuth(ctx, func(workKey string) (*domain.AuthStatus, error) {
				b := in.Body
				return svc.VerifyWifiLogin(ctx, workKey, b.Token, b.Account, b.Password, b.CaptchaCode, b.Remember)
			})
		})

	sessionScoped := func(run func(ctx context.Context, sessionKey string) error) func(context.Context, *noInput) error {
		return func(ctx context.Context, _ *noInput) error {
			if key := sessionKeyFromContext(ctx); key != "" {
				if err := run(ctx, key); err != nil {
					return err
				}
			}
			sm.clearCookieIfEmpty(ctx)
			return nil
		}
	}
	handleOK(r, http.MethodPost, "/api/wifi/logout", "logout-wifi", sessionScoped(svc.LogoutWifi))
	handleOK(r, http.MethodPost, "/api/wifi/credentials/forget", "forget-wifi-credentials", sessionScoped(svc.ForgetWifiCredentials))

	type wifiDashIn struct {
		Year int `query:"year" minimum:"0" maximum:"2100"`
	}
	handle(r, http.MethodGet, "/api/wifi/dashboard", "get-wifi-dashboard",
		func(ctx context.Context, in *wifiDashIn) (*domain.WifiDashboard, error) {
			return svc.GetWifiDashboard(ctx, sessionKeyFromContext(ctx), in.Year)
		})

	type wifiUnbindIn struct {
		Body struct {
			MAC string `json:"mac" minLength:"12" maxLength:"32"`
		}
	}
	handleOK(r, http.MethodPost, "/api/wifi/unbind", "unbind-wifi-mac",
		func(ctx context.Context, in *wifiUnbindIn) error {
			return svc.UnbindWifiMAC(ctx, sessionKeyFromContext(ctx), in.Body.MAC)
		})
}
