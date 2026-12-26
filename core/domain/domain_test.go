package domain

import (
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestBeijingTimeHelpers(t *testing.T) {
	loc := BeijingLocation()
	if loc == nil {
		t.Fatal("BeijingLocation returned nil")
	}

	// Verify UTC 2026-05-01 20:30:00 maps to Beijing 2026-05-02 04:30:00 (+08:00).
	utcTime := time.Date(2026, 5, 1, 20, 30, 0, 0, time.UTC)
	bj := InBeijing(utcTime)
	_, offset := bj.Zone()
	if offset != 8*3600 {
		t.Fatalf("expected UTC+8 offset 28800, got %d", offset)
	}
	if bj.Format("2006-01-02 15:04") != "2026-05-02 04:30" {
		t.Fatalf("unexpected Beijing time conversion: %s", bj.Format(time.RFC3339))
	}

	if !InBeijing(time.Time{}).IsZero() {
		t.Fatal("expected zero time to stay zero")
	}

	now := BeijingNow()
	_, nowOffset := now.Zone()
	if nowOffset != 8*3600 {
		t.Fatalf("expected BeijingNow offset 28800, got %d", nowOffset)
	}
}

func TestErrorClassificationHelpers(t *testing.T) {
	wrappedExpired := fmt.Errorf("request failed: %w", ErrSessionExpired)
	if !IsSessionExpired(wrappedExpired) {
		t.Fatal("expected IsSessionExpired to match wrapped ErrSessionExpired")
	}
	if !IsSessionExpired(&UpstreamError{StatusCode: 401, Message: "unauthorized"}) {
		t.Fatal("expected IsSessionExpired to match UpstreamError 401")
	}
	if !IsSessionExpired(&UpstreamError{Code: "401", Message: "expired"}) {
		t.Fatal("expected IsSessionExpired to match UpstreamError code 401")
	}

	if !IsRateLimited(fmt.Errorf("wrap: %w", ErrRateLimited)) {
		t.Fatal("expected IsRateLimited to match wrapped ErrRateLimited")
	}
	if !IsRateLimited(&UpstreamError{StatusCode: 429, Message: "too many requests"}) {
		t.Fatal("expected IsRateLimited to match UpstreamError 429")
	}

	if !IsUnavailable(fmt.Errorf("wrap: %w", ErrUnavailable)) {
		t.Fatal("expected IsUnavailable to match wrapped ErrUnavailable")
	}
	if IsUnavailable(&UpstreamError{StatusCode: 500, Message: "business error"}) {
		t.Fatal("UpstreamError 500 without ErrUnavailable must not trigger auto-retry classification")
	}

	if !IsInvalidInput(fmt.Errorf("bad arg: %w", ErrInvalidInput)) {
		t.Fatal("expected IsInvalidInput to match wrapped ErrInvalidInput")
	}
	if !IsCourseConflict(fmt.Errorf("slot clash: %w", ErrCourseConflict)) {
		t.Fatal("expected IsCourseConflict to match wrapped ErrCourseConflict")
	}
	if !IsCourseBlocked(fmt.Errorf("rule block: %w", ErrCourseBlocked)) {
		t.Fatal("expected IsCourseBlocked to match wrapped ErrCourseBlocked")
	}
	if IsSessionExpired(errors.New("other error")) {
		t.Fatal("unrelated error must not match IsSessionExpired")
	}
}
