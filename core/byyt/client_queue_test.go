package byyt

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestQueuedReadCanTimeOutWithoutReachingUpstream(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) == 1 {
			close(started)
			<-release
		}
		_, _ = w.Write([]byte(`{"content":[]}`))
	}))
	defer srv.Close()
	defer close(release)
	client := NewClient(srv.URL, NewMemoryCookieProvider(nil), nil)
	go func() { _, _ = client.GetTerms(t.Context()) }()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("first request did not start")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	result := make(chan error, 1)
	go func() {
		_, err := client.GetTerms(ctx)
		result <- err
	}()
	select {
	case err := <-result:
		if !errors.Is(err, context.DeadlineExceeded) || calls.Load() != 1 {
			t.Fatalf("queued read: %v, %d requests reached server", err, calls.Load())
		}
	case <-time.After(time.Second):
		t.Fatal("queued read kept waiting for the session after expiry")
	}
}
