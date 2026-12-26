package main

import (
	"context"
	"net/http"

	"ustb-manager/core/domain"
)

func registerSelectionRoutes(r *routes) {
	svc := r.svc

	handle(r, http.MethodGet, "/api/selection/context", "get-selection-context",
		func(ctx context.Context, _ *noInput) (*domain.SelectionContext, error) {
			return svc.GetSelectionContext(ctx, sessionKeyFromContext(ctx))
		})

	type selQueryIn struct{ Body domain.SelectionQuery }
	handle(r, http.MethodPost, "/api/selection/courses", "query-available-courses",
		func(ctx context.Context, in *selQueryIn) (*domain.SelectionCoursePage, error) {
			return svc.QueryAvailableCourses(ctx, sessionKeyFromContext(ctx), in.Body)
		})

	handle(r, http.MethodGet, "/api/selection/selected", "query-selected-courses",
		func(ctx context.Context, _ *noInput) (*domain.SelectionCoursePage, error) {
			return svc.QuerySelectedCourses(ctx, sessionKeyFromContext(ctx))
		})

	type cartQueryIn struct {
		MethodCode string `query:"methodCode" maxLength:"64"`
	}
	handle(r, http.MethodGet, "/api/selection/cart", "query-cart",
		func(ctx context.Context, in *cartQueryIn) (*domain.SelectionCoursePage, error) {
			return svc.QueryCart(ctx, sessionKeyFromContext(ctx), in.MethodCode)
		})

	handle(r, http.MethodGet, "/api/selection/logs", "query-selection-logs",
		func(ctx context.Context, _ *noInput) ([]domain.SelectionLogItem, error) {
			return svc.QuerySelectionLogs(ctx, sessionKeyFromContext(ctx))
		})

	// Write operations: the service layer enforces /Xsxk/cxmtctPd preflight and never retries.
	type courseActionIn struct {
		Body struct {
			MethodCode string `json:"methodCode,omitempty" maxLength:"64"`
			ActionID   string `json:"actionId" minLength:"1" maxLength:"128"`
		}
	}
	handle(r, http.MethodPost, "/api/selection/preflight", "preflight-course",
		func(ctx context.Context, in *courseActionIn) (*domain.PreflightResult, error) {
			return svc.PreflightCourse(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
		})

	courseActions := []struct {
		path, id string
		run      func(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error)
	}{
		{"/api/selection/select", "select-course", svc.SelectCourse},
		{"/api/selection/cart/add", "add-to-cart", svc.AddToCart},
		{"/api/selection/drop", "drop-course", svc.DropCourse},
	}
	for _, a := range courseActions {
		handle(r, http.MethodPost, a.path, a.id,
			func(ctx context.Context, in *courseActionIn) (*domain.SelectionActionResult, error) {
				return a.run(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionID)
			})
	}

	type cartRemoveIn struct {
		Body struct {
			MethodCode string   `json:"methodCode,omitempty" maxLength:"64"`
			ActionIDs  []string `json:"actionIds" minItems:"1" maxItems:"100"`
		}
	}
	handle(r, http.MethodPost, "/api/selection/cart/remove", "remove-from-cart",
		func(ctx context.Context, in *cartRemoveIn) (*domain.SelectionActionResult, error) {
			return svc.RemoveFromCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode, in.Body.ActionIDs)
		})

	type cartSubmitIn struct {
		Body struct {
			MethodCode string `json:"methodCode" minLength:"1" maxLength:"64"`
		}
	}
	handle(r, http.MethodPost, "/api/selection/cart/submit", "submit-cart",
		func(ctx context.Context, in *cartSubmitIn) (*domain.SelectionActionResult, error) {
			return svc.SubmitCart(ctx, sessionKeyFromContext(ctx), in.Body.MethodCode)
		})
}
