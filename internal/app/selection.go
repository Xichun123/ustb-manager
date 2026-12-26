package app

import (
	"context"

	"ustb-manager/core/domain"
)

func (s *Service) GetSelectionContext(ctx context.Context, sessionKey string) (*domain.SelectionContext, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.GetSelectionContext(ctx)
}

func (s *Service) QueryAvailableCourses(ctx context.Context, sessionKey string, q domain.SelectionQuery) (*domain.SelectionCoursePage, error) {
	if q.PageSize > maxAppPageSize {
		q.PageSize = maxAppPageSize
	}
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QueryAvailableCourses(ctx, nil, q)
}

func (s *Service) QuerySelectedCourses(ctx context.Context, sessionKey string) (*domain.SelectionCoursePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QuerySelectedCourses(ctx, nil)
}

func (s *Service) QueryCart(ctx context.Context, sessionKey, methodCode string) (*domain.SelectionCoursePage, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QueryCart(ctx, nil, methodCode)
}

func (s *Service) QuerySelectionLogs(ctx context.Context, sessionKey string) ([]domain.SelectionLogItem, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.QuerySelectionLogs(ctx, nil)
}

func (s *Service) PreflightCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.PreflightResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.PreflightCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) SelectCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.SelectCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) AddToCart(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.AddToCart(ctx, nil, methodCode, actionID)
}

func (s *Service) DropCourse(ctx context.Context, sessionKey, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.DropCourse(ctx, nil, methodCode, actionID)
}

func (s *Service) RemoveFromCart(ctx context.Context, sessionKey, methodCode string, actionIDs []string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.RemoveFromCart(ctx, nil, methodCode, actionIDs)
}

func (s *Service) SubmitCart(ctx context.Context, sessionKey, methodCode string) (*domain.SelectionActionResult, error) {
	c, _, err := s.byytClientFor(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	return c.SubmitCart(ctx, nil, methodCode)
}
