package domain

import (
	"errors"
	"testing"
)

func TestUpstreamErrorClassification(t *testing.T) {
	if !IsSessionExpired(&UpstreamError{StatusCode: 401, Message: "unauthorized"}) {
		t.Fatal("expected IsSessionExpired to match UpstreamError 401")
	}
	if !IsSessionExpired(&UpstreamError{Code: "401", Message: "expired"}) {
		t.Fatal("expected IsSessionExpired to match UpstreamError code 401")
	}
	if !IsRateLimited(&UpstreamError{StatusCode: 429, Message: "too many requests"}) {
		t.Fatal("expected IsRateLimited to match UpstreamError 429")
	}
	if IsUnavailable(&UpstreamError{StatusCode: 500, Message: "business error"}) {
		t.Fatal("UpstreamError 500 without ErrUnavailable must not trigger auto-retry classification")
	}
	if IsSessionExpired(errors.New("other error")) {
		t.Fatal("unrelated error must not match IsSessionExpired")
	}
}
