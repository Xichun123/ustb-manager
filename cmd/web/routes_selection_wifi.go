package main

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"ustb-manager/core/domain"
	"ustb-manager/internal/app"
)

func registerSelectionAndWifiRoutes(api huma.API, svc *app.Service, sm *sessionManager, mapErr func(error) error) {
	// Course selection endpoints
	type selCtxOut struct{ Body *domain.SelectionContext }
	registerOp(api, huma.Operation{OperationID: "get-selection-context", Method: http.MethodGet, Path: "/api/selection/context"},
		func(ctx context.Context, _ *struct{}) (*selCtxOut, error) {
			res, err := svc.GetSelectionContext(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &selCtxOut{Body: res}, nil
		})

	type selQueryIn struct{ Body domain.SelectionQuery }
	type selPageOut struct{ Body *domain.SelectionCoursePage }
	registerOp(api, huma.Operation{OperationID: "query-available-courses", Method: http.MethodPost, Path: "/api/selection/courses"},
		func(ctx context.Context, in *selQueryIn) (*selPageOut, error) {
			res, err := svc.QueryAvailableCourses(ctx, sessionKeyFromContext(ctx), in.Body)
			if err != nil {
				return nil, mapErr(err)
			}
			return &selPageOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "query-selected-courses", Method: http.MethodGet, Path: "/api/selection/selected"},
		func(ctx context.Context, _ *struct{}) (*selPageOut, error) {
			res, err := svc.QuerySelectedCourses(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &selPageOut{Body: res}, nil
		})

	type cartQueryIn struct {
		MethodCode string `query:"methodCode" maxLength:"64"`
	}
	registerOp(api, huma.Operation{OperationID: "query-cart", Method: http.MethodGet, Path: "/api/selection/cart"},
		func(ctx context.Context, in *cartQueryIn) (*selPageOut, error) {
			res, err := svc.QueryCart(ctx, sessionKeyFromContext(ctx), in.MethodCode)
			if err != nil {
				return nil, mapErr(err)
			}
			return &selPageOut{Body: res}, nil
		})

	type selLogsOut struct{ Body []domain.SelectionLogItem }
	registerOp(api, huma.Operation{OperationID: "query-selection-logs", Method: http.MethodGet, Path: "/api/selection/logs"},
		func(ctx context.Context, _ *struct{}) (*selLogsOut, error) {
			res, err := svc.QuerySelectionLogs(ctx, sessionKeyFromContext(ctx))
			if err != nil {
				return nil, mapErr(err)
			}
			return &selLogsOut{Body: res}, nil
		})

	type selCourseActionIn struct {
		Body struct {
			MethodCode string `json:"methodCode,omitempty" maxLength:"64"`
			ActionID   string `json:"actionId" minLength:"1" maxLength:"128"`
		}
	}
	type selCartRemoveIn struct {
		Body struct {
			MethodCode string   `json:"methodCode,omitempty" maxLength:"64"`
			ActionIDs  []string `json:"actionIds" minItems:"1" maxItems:"100"`
		}
	}
	type selCartSubmitIn struct {
		Body struct {
			MethodCode string `json:"methodCode" minLength:"1" maxLength:"64"`
		}
	}

	type preflightOut struct{ Body *domain.PreflightResult }
	registerOp(api, huma.Operation{OperationID: "preflight-course", Method: http.MethodPost, Path: "/api/selection/preflight"},
		func(ctx context.Context, in *selCourseActionIn) (*preflightOut, error) {
			res, err := svc.PreflightCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapErr(err)
			}
			return &preflightOut{Body: res}, nil
		})

	type actionOut struct{ Body *domain.SelectionActionResult }
	registerOp(api, huma.Operation{OperationID: "select-course", Method: http.MethodPost, Path: "/api/selection/select"},
		func(ctx context.Context, in *selCourseActionIn) (*actionOut, error) {
			res, err := svc.SelectCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapErr(err)
			}
			return &actionOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "add-to-cart", Method: http.MethodPost, Path: "/api/selection/cart/add"},
		func(ctx context.Context, in *selCourseActionIn) (*actionOut, error) {
			res, err := svc.AddToCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapErr(err)
			}
			return &actionOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "drop-course", Method: http.MethodPost, Path: "/api/selection/drop"},
		func(ctx context.Context, in *selCourseActionIn) (*actionOut, error) {
			res, err := svc.DropCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			if err != nil {
				return nil, mapErr(err)
			}
			return &actionOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "remove-from-cart", Method: http.MethodPost, Path: "/api/selection/cart/remove"},
		func(ctx context.Context, in *selCartRemoveIn) (*actionOut, error) {
			res, err := svc.RemoveFromCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionIDs)
			if err != nil {
				return nil, mapErr(err)
			}
			return &actionOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "submit-cart", Method: http.MethodPost, Path: "/api/selection/cart/submit"},
		func(ctx context.Context, in *selCartSubmitIn) (*actionOut, error) {
			res, err := svc.SubmitCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode)
			if err != nil {
				return nil, mapErr(err)
			}
			return &actionOut{Body: res}, nil
		})

	// Campus WiFi endpoints
	type wifiPortalOut struct{ Body *domain.WifiPortalStatus }
	registerOp(api, huma.Operation{OperationID: "get-wifi-portal-status", Method: http.MethodGet, Path: "/api/wifi/portal"},
		func(ctx context.Context, _ *struct{}) (*wifiPortalOut, error) {
			return &wifiPortalOut{Body: svc.GetWifiPortalStatus(ctx)}, nil
		})

	type wifiStartIn struct {
		Body struct {
			PreferMode string `json:"preferMode,omitempty" maxLength:"32"`
		}
	}
	type wifiChallengeOut struct{ Body *domain.WifiLoginChallenge }
	registerOp(api, huma.Operation{OperationID: "start-wifi-login", Method: http.MethodPost, Path: "/api/wifi/login/start"},
		func(ctx context.Context, in *wifiStartIn) (*wifiChallengeOut, error) {
			res, err := svc.StartWifiLogin(ctx, in.Body.PreferMode)
			if err != nil {
				return nil, mapErr(err)
			}
			return &wifiChallengeOut{Body: res}, nil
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
	registerOp(api, huma.Operation{OperationID: "verify-wifi-login", Method: http.MethodPost, Path: "/api/wifi/login/verify"},
		func(ctx context.Context, in *wifiVerifyIn) (*authStatusOut, error) {
			workKey, hadExisting, provisionalRaw, err := sm.beginAuth(ctx)
			if err != nil {
				return nil, mapErr(err)
			}
			res, err := svc.VerifyWifiLogin(ctx, workKey, in.Body.Token, in.Body.Account, in.Body.Password, in.Body.CaptchaCode, in.Body.Remember)
			if err != nil {
				return nil, mapErr(err)
			}
			if err := sm.completeAuth(ctx, workKey, hadExisting, provisionalRaw); err != nil {
				return nil, mapErr(err)
			}
			return &authStatusOut{Body: res}, nil
		})

	registerOp(api, huma.Operation{OperationID: "logout-wifi", Method: http.MethodPost, Path: "/api/wifi/logout"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if key := sessionKeyFromContext(ctx); key != "" {
				if err := svc.LogoutWifi(ctx, key); err != nil {
					return nil, mapErr(err)
				}
			}
			sm.clearCookieIfEmpty(ctx)
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	registerOp(api, huma.Operation{OperationID: "forget-wifi-credentials", Method: http.MethodPost, Path: "/api/wifi/credentials/forget"},
		func(ctx context.Context, _ *struct{}) (*okOut, error) {
			if key := sessionKeyFromContext(ctx); key != "" {
				if err := svc.ForgetWifiCredentials(ctx, key); err != nil {
					return nil, mapErr(err)
				}
			}
			sm.clearCookieIfEmpty(ctx)
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})

	type wifiDashIn struct {
		Year int `query:"year" minimum:"0" maximum:"2100"`
	}
	type wifiDashOut struct{ Body *domain.WifiDashboard }
	registerOp(api, huma.Operation{OperationID: "get-wifi-dashboard", Method: http.MethodGet, Path: "/api/wifi/dashboard"},
		func(ctx context.Context, in *wifiDashIn) (*wifiDashOut, error) {
			res, err := svc.GetWifiDashboard(ctx, sessionKeyFromContext(ctx), in.Year)
			if err != nil {
				return nil, mapErr(err)
			}
			return &wifiDashOut{Body: res}, nil
		})

	type wifiUnbindIn struct {
		Body struct {
			MAC string `json:"mac" minLength:"12" maxLength:"32"`
		}
	}
	registerOp(api, huma.Operation{OperationID: "unbind-wifi-mac", Method: http.MethodPost, Path: "/api/wifi/unbind"},
		func(ctx context.Context, in *wifiUnbindIn) (*okOut, error) {
			if err := svc.UnbindWifiMAC(ctx, sessionKeyFromContext(ctx), in.Body.MAC); err != nil {
				return nil, mapErr(err)
			}
			out := &okOut{}
			out.Body.OK = true
			return out, nil
		})
}
