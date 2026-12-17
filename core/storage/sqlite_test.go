package storage

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestCipherBoxRoundTripAndTamperDetection(t *testing.T) {
	encodedKey, err := GenerateKey()
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	rawKey, err := ParseKey(encodedKey)
	if err != nil {
		t.Fatalf("ParseKey: %v", err)
	}
	box, err := NewCipherBox(rawKey)
	if err != nil {
		t.Fatalf("NewCipherBox: %v", err)
	}

	enc, err := box.Encrypt([]byte(`{"SESSION":"redacted-cookie"}`))
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	plain, err := box.Decrypt(enc)
	if err != nil {
		t.Fatalf("Decrypt: %v", err)
	}
	if string(plain) != `{"SESSION":"redacted-cookie"}` {
		t.Fatalf("unexpected plaintext: %s", string(plain))
	}

	if _, err := box.Decrypt(enc[:len(enc)-4] + "AAAA"); err == nil {
		t.Fatalf("expected tampered ciphertext to fail authentication")
	}
}

func TestStoreSessionPersistenceSnapshotsAndExpiry(t *testing.T) {
	encodedKey, err := GenerateKey()
	if err != nil {
		t.Fatalf("GenerateKey: %v", err)
	}
	rawKey, _ := ParseKey(encodedKey)
	box, _ := NewCipherBox(rawKey)

	dbPath := filepath.Join(t.TempDir(), "state.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}

	ctx := context.Background()
	tok, _ := RandomToken()
	hash := HashToken(tok)
	if err := st.SaveSession(ctx, &StoredSession{
		TokenHash:   hash,
		StudentID:   "U202500001",
		StudentName: "测试同学",
		ByytCookies: map[string]string{"SESSION": "mock-sess-1"},
		WifiCookie:  "mock-wifi-1",
		WifiMode:    "webvpn",
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}

	if err := st.SaveSnapshot(ctx, "U202500001", "grades", map[string]any{"count": 3}); err != nil {
		t.Fatalf("SaveSnapshot: %v", err)
	}
	if err := st.SetPreference(ctx, "theme", "dark"); err != nil {
		t.Fatalf("SetPreference: %v", err)
	}
	_ = st.Close()

	// Re-open database to verify persistence across restarts.
	st2, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("re-open: %v", err)
	}
	defer st2.Close()

	loaded, err := st2.LoadSession(ctx, hash)
	if err != nil || loaded == nil {
		t.Fatalf("LoadSession after reopen: loaded=%v err=%v", loaded, err)
	}
	if loaded.StudentID != "U202500001" || loaded.ByytCookies["SESSION"] != "mock-sess-1" || loaded.WifiCookie != "mock-wifi-1" {
		t.Fatalf("unexpected restored session: %+v", loaded)
	}

	var snap map[string]int
	found, _, err := st2.LoadSnapshot(ctx, "U202500001", "grades", &snap)
	if err != nil || !found || snap["count"] != 3 {
		t.Fatalf("unexpected snapshot: found=%v snap=%v err=%v", found, snap, err)
	}

	theme, err := st2.GetPreference(ctx, "theme", "system")
	if err != nil || theme != "dark" {
		t.Fatalf("unexpected theme preference: %q err=%v", theme, err)
	}

	// Verify expired session is pruned on load.
	expiredHash := HashToken("expired-token")
	_ = st2.SaveSession(ctx, &StoredSession{
		TokenHash: expiredHash,
		StudentID: "U000",
		ExpiresAt: time.Now().Add(-time.Minute),
	})
	expired, err := st2.LoadSession(ctx, expiredHash)
	if err != nil || expired != nil {
		t.Fatalf("expected expired session to return nil, got %+v err=%v", expired, err)
	}
}
