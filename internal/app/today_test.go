package app

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
)

func todayService(t *testing.T, handler http.HandlerFunc) *Service {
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
	if err := st.SaveSession(t.Context(), &storage.StoredSession{
		TokenHash: "local", StudentID: "demo", ByytCookies: map[string]string{"SESSION": "mock"},
	}); err != nil {
		t.Fatal(err)
	}
	return NewService(st, Options{BYYTBaseURL: srv.URL})
}

func TestTodaySnapshotIsLocalAndScoped(t *testing.T) {
	var calls atomic.Int32
	s := todayService(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path == "/UserManager/queryxsxx" {
			_, _ = w.Write([]byte(`{"XH":"other"}`))
			return
		}
		_, _ = w.Write([]byte(`{}`))
	})
	ctx := t.Context()
	save := func(key string, v any) {
		t.Helper()
		if err := s.store.SaveSnapshot(ctx, "local", key, v); err != nil {
			t.Fatal(err)
		}
	}
	read := func() *domain.TodaySnapshot {
		t.Helper()
		v, err := s.GetTodaySnapshot(ctx, "local")
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	week := 14
	ac := domain.AcademicContext{
		Date: domain.BeijingNow().Format(time.DateOnly), IsInTeachingWeek: true, Week: &week,
		TeachingTerm: domain.Term{Year: "2026-2027", Semester: "1"},
	}
	save("academic_context", ac)
	// Simulate an existing cache written before the grade summary was simplified.
	save("grade_summary", map[string]any{
		"officialGpa": 3.2, "officialRank": 12, "rankTotal": 120,
		"earnedCredits": 42.5, "passedCourses": 18, "failedCourses": 1,
	})
	save("wifi_dashboard", domain.WifiDashboard{})
	save("notices:page1", domain.NoticePage{Items: make([]domain.NoticeItem, 5)})
	sched := domain.ScheduleResult{Term: "2026-2027-1", Week: &week}
	for _, key := range []string{"cart:schedule:2026-2027-1:14", "recommended-grid:schedule:2026-2027-1:14", "schedule:2026-2027-1:all"} {
		save(key, sched)
	}
	if read().Schedule != nil {
		t.Fatal("non-personal or whole-term timetable used for today")
	}
	save("schedule:2026-2027-1:14", sched)
	v := read()
	if v.Academic == nil || !v.Academic.Offline || v.Academic.CachedAt <= 0 ||
		v.Schedule == nil || !v.Schedule.Offline || v.Schedule.CachedAt <= 0 ||
		v.Summary == nil || !v.Summary.Offline || v.Summary.CachedAt <= 0 ||
		v.Notices == nil || !v.Notices.Offline || v.Notices.CachedAt <= 0 ||
		v.CachedAt <= 0 || len(v.Notices.Items) != 3 {
		t.Fatalf("missing or unlabelled offline panels: %+v", v)
	}
	wantSummary := domain.GradeSummary{Offline: true, CachedAt: v.Summary.CachedAt, EarnedCredits: 42.5, PassedCourses: 18, FailedCourses: 1}
	if *v.Summary != wantSummary {
		t.Fatal("cached preview should retain only credits and course counts")
	}
	ac.Date = domain.BeijingNow().AddDate(0, 0, -1).Format(time.DateOnly)
	save("academic_context", ac)
	if stale := read(); stale.Academic != nil || stale.Schedule != nil || stale.Summary == nil {
		t.Fatal("yesterday's timetable leaked into today or independent panel was lost")
	}
	if _, err := s.GetTodaySnapshot(ctx, "unknown"); !domain.IsSessionExpired(err) {
		t.Fatal("preview requires a signed-in session")
	}
	if calls.Load() != 0 {
		t.Fatal("local preview contacted the school")
	}
	if _, err := s.ImportByytCookies(ctx, "local", "SESSION=mock-next"); err != nil {
		t.Fatal(err)
	}
	var wifi domain.WifiDashboard
	if found, _, err := s.store.LoadSnapshot(ctx, "local", "wifi_dashboard", &wifi); err != nil || !found {
		t.Fatal("academic switch cleared independent WiFi snapshot")
	}
	if changed := read(); *changed != (domain.TodaySnapshot{}) {
		t.Fatal("previous account's snapshots survived a switch")
	}
}

func TestTodayTimeoutPreservesSessionAndMatchesDate(t *testing.T) {
	s := todayService(t, func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	})
	s.opts.HTTPClient.Timeout = 50 * time.Millisecond
	ctx := t.Context()
	ac := domain.AcademicContext{Date: "2026-12-19"}
	if err := s.store.SaveSnapshot(ctx, "local", "academic_context", ac); err != nil {
		t.Fatal(err)
	}
	if got, err := s.GetAcademicContext(ctx, "local", ac.Date); err != nil || got == nil || !got.Offline {
		t.Fatalf("timeout should use matching snapshot: %v", err)
	}
	if got, err := s.GetAcademicContext(ctx, "local", "2026-12-20"); got != nil || !domain.IsUnavailable(err) {
		t.Fatalf("out-of-date snapshot should be skipped: %v", err)
	}
	if auth, err := s.AuthStatus(ctx, "local"); err != nil || !auth.Authenticated {
		t.Fatal("temporary outage should preserve session")
	}
}

func TestLateTodayResponseCannotRestorePreviousSession(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	s := todayService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/component/querydangqianxnxq":
			close(started)
			<-release
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "mock-old"})
			_, _ = w.Write([]byte(`{"XN":"2026-2027","XQ":"1"}`))
		case "/component/getXnxqByRq":
			_, _ = w.Write([]byte(`{"content":{"xn":"2026-2027","xq":"1","zc":14}}`))
		case "/UserManager/queryxsxx":
			_, _ = w.Write([]byte(`{"XH":"next"}`))
		default:
			_, _ = w.Write([]byte(`{}`))
		}
	})
	ctx := t.Context()
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = s.GetAcademicContext(ctx, "local", "")
	}()
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		close(release)
		t.Fatal("missing first query")
	}
	_, err := s.ImportByytCookies(ctx, "local", "SESSION=mock-next")
	close(release)
	if err != nil {
		t.Fatal(err)
	}
	<-done
	sess, err := s.store.LoadSession(ctx, "local")
	if err != nil || sess == nil || sess.ByytCookies["SESSION"] != "mock-next" {
		t.Fatal("late cookie rotation overwrote the new session")
	}
	preview, err := s.GetTodaySnapshot(ctx, "local")
	if err != nil || preview.Academic != nil {
		t.Fatal("late response overwrote the new account's cache")
	}
}

func TestBoundedReadRespectsCallerCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	_, err := boundedRead(ctx, func(query context.Context) (int, error) {
		if end, ok := query.Deadline(); !ok || time.Until(end) > 6*time.Second {
			t.Fatal("missing read deadline")
		}
		cancel()
		return 0, query.Err()
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("caller cancellation incorrectly treated as an outage: %v", err)
	}
}
