package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"ustb-manager/core/domain"
	"ustb-manager/core/storage"
	"ustb-manager/internal/app"
)

func TestServiceOfflineSnapshotFallbackAndCookieImport(t *testing.T) {
	var down atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "school maintenance", http.StatusServiceUnavailable)
			return
		}
		switch r.URL.Path {
		case "/UserManager/queryxsxx":
			http.SetCookie(w, &http.Cookie{Name: "SESSION", Value: "mock-cookie-rotated", Path: "/"})
			_ = json.NewEncoder(w).Encode(map[string]any{"XH": "U202500001", "XM": "测试同学", "YXMC": "计算机学院"})
		case "/Xskbcx/queryXskbcxList", "/Xskbcx/queryBjkbcxList", "/Xskbcx/queryGwckbcxList":
			_ = json.NewEncoder(w).Encode([]any{map[string]any{"key": "xq1_jc1", "ksjc": 1, "jsjc": 2, "kcmc": r.URL.Path}})
		case "/component/queryKbjg":
			_ = json.NewEncoder(w).Encode([]any{})
		case "/user/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"role": []any{}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	keyStr, _ := storage.GenerateKey()
	rawKey, _ := storage.ParseKey(keyStr)
	box, _ := storage.NewCipherBox(rawKey)
	st, err := storage.Open(":memory:", box)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	defer st.Close()

	svc := app.NewService(st, app.Options{
		Mode:        "client-direct",
		BYYTBaseURL: srv.URL,
	})
	ctx := context.Background()

	status, err := svc.ImportByytCookies(ctx, storage.DefaultLocalSessionID, "SESSION=mock-cookie-1")
	if err != nil || !status.Authenticated || status.StudentID != "U202500001" {
		t.Fatalf("ImportByytCookies: status=%+v err=%v", status, err)
	}
	if sess, err := st.LoadSession(ctx, storage.DefaultLocalSessionID); err != nil || sess == nil || sess.ByytCookies["SESSION"] != "mock-cookie-rotated" {
		t.Fatalf("expected rotated Set-Cookie persisted on login, got %+v err=%v", sess, err)
	}

	prof, err := svc.GetProfile(ctx, storage.DefaultLocalSessionID)
	if err != nil || prof.College != "计算机学院" {
		t.Fatalf("GetProfile online: prof=%+v err=%v", prof, err)
	}

	checkSchedule := func(kind domain.ScheduleKind, want string, offline bool) {
		t.Helper()
		res, err := svc.GetSchedule(ctx, storage.DefaultLocalSessionID, "2026-2027", "1", 0, kind)
		if err != nil || res.Offline != offline || len(res.Items) != 1 || res.Items[0].CourseName != "/Xskbcx/"+want {
			t.Fatalf("schedule %s, offline=%v: %+v %v", kind, offline, res, err)
		}
	}
	checkSchedule("", "queryXskbcxList", false)
	checkSchedule(domain.ScheduleRecommended, "queryBjkbcxList", false)
	checkSchedule(domain.ScheduleCart, "queryGwckbcxList", false)

	// Simulate school network outage: GetProfile must fall back to SQLite offline snapshot.
	down.Store(true)
	checkSchedule(domain.SchedulePersonal, "queryXskbcxList", true)
	checkSchedule(domain.ScheduleRecommended, "queryBjkbcxList", true)
	checkSchedule(domain.ScheduleCart, "queryGwckbcxList", true)
	cachedProf, err := svc.GetProfile(ctx, storage.DefaultLocalSessionID)
	if err != nil || cachedProf.StudentID != "U202500001" || cachedProf.College != "计算机学院" {
		t.Fatalf("expected offline snapshot fallback, got prof=%+v err=%v", cachedProf, err)
	}
}
