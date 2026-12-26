package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func newTestBox(t testing.TB) *CipherBox {
	t.Helper()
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
	return box
}

func TestCipherBoxRoundTripAndTamperDetection(t *testing.T) {
	box := newTestBox(t)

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

func TestCipherBoxAADBindingAndLegacyUpgrade(t *testing.T) {
	box := newTestBox(t)
	plaintext := []byte(`{"SESSION":"mock-aad-cookie"}`)

	enc, err := box.EncryptWithAAD(plaintext, []byte("session:row-a"))
	if err != nil {
		t.Fatalf("EncryptWithAAD: %v", err)
	}
	if !strings.HasPrefix(enc, cipherV2Prefix) {
		t.Fatalf("expected v2 prefix, got %q", enc)
	}

	got, err := box.DecryptWithAAD(enc, []byte("session:row-a"))
	if err != nil || string(got) != string(plaintext) {
		t.Fatalf("DecryptWithAAD matching AAD failed: got=%q err=%v", string(got), err)
	}

	// Cross-row / cross-column substitution must fail authentication.
	if _, err := box.DecryptWithAAD(enc, []byte("session:row-b")); err == nil {
		t.Fatal("expected wrong AAD to fail decryption")
	}
	// Stripping the "v2:" prefix must NOT allow downgrading to legacy nil-AAD decryption.
	stripped := strings.TrimPrefix(enc, cipherV2Prefix)
	if _, err := box.DecryptWithAAD(stripped, []byte("session:row-b")); err == nil {
		t.Fatal("expected stripped v2 ciphertext to fail decryption")
	}
	if _, err := box.Decrypt(stripped); err == nil {
		t.Fatal("expected stripped v2 ciphertext to fail legacy Decrypt")
	}

	// Empty AAD v2 ciphertext must also resist downgrade if prefix is stripped.
	emptyAADEnc, err := box.EncryptWithAAD(plaintext, nil)
	if err != nil {
		t.Fatalf("EncryptWithAAD(nil): %v", err)
	}
	if _, err := box.DecryptWithAAD(strings.TrimPrefix(emptyAADEnc, cipherV2Prefix), nil); err == nil {
		t.Fatal("expected stripped empty-AAD v2 ciphertext to fail legacy path")
	}

	// Legacy v1 ciphertext (from Encrypt with nil AAD) must still decrypt via DecryptWithAAD.
	legacyEnc, err := box.Encrypt(plaintext)
	if err != nil {
		t.Fatalf("legacy Encrypt: %v", err)
	}
	legacyPlain, err := box.DecryptWithAAD(legacyEnc, []byte("session:row-a"))
	if err != nil || string(legacyPlain) != string(plaintext) {
		t.Fatalf("legacy ciphertext fallback failed: got=%q err=%v", string(legacyPlain), err)
	}
}

func TestStoreSessionPersistenceSnapshotsAndExpiry(t *testing.T) {
	box := newTestBox(t)

	dbPath := filepath.Join(t.TempDir(), "state.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}

	if runtime.GOOS != "windows" {
		info, err := os.Stat(dbPath)
		if err != nil {
			t.Fatalf("Stat db: %v", err)
		}
		if perm := info.Mode().Perm(); perm != 0o600 {
			t.Fatalf("expected db permissions 0600, got %04o", perm)
		}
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

	if err := st.SaveSnapshot(ctx, hash, "grades", map[string]any{"count": 3, "course": "数据结构"}); err != nil {
		t.Fatalf("SaveSnapshot: %v", err)
	}
	if err := st.SetPreference(ctx, "theme", "dark"); err != nil {
		t.Fatalf("SetPreference: %v", err)
	}

	// Verify raw SQLite rows do not store plaintext PII or snapshot JSON.
	var colID, colName, rawPayload, rawSnap string
	if err := st.readDB.QueryRowContext(ctx, `SELECT student_id, student_name, payload_enc FROM sessions WHERE token_hash = ?`, hash).Scan(&colID, &colName, &rawPayload); err != nil {
		t.Fatalf("inspect sessions row: %v", err)
	}
	if colID != "" || colName != "" {
		t.Fatalf("expected plaintext student columns cleared, got id=%q name=%q", colID, colName)
	}
	if !strings.HasPrefix(rawPayload, cipherV2Prefix) || strings.Contains(rawPayload, "mock-sess-1") {
		t.Fatalf("expected encrypted v2 session payload, got %q", rawPayload)
	}
	if err := st.readDB.QueryRowContext(ctx, `SELECT payload_json FROM snapshots WHERE owner = ? AND cache_key = 'grades'`, hash).Scan(&rawSnap); err != nil {
		t.Fatalf("inspect snapshots row: %v", err)
	}
	if !strings.HasPrefix(rawSnap, cipherV2Prefix) || strings.Contains(rawSnap, "数据结构") {
		t.Fatalf("expected encrypted v2 snapshot payload, got %q", rawSnap)
	}

	// Verify WAL PRAGMA & user_version migration.
	var journalMode string
	var userVer int
	if err := st.writeDB.QueryRowContext(ctx, `PRAGMA journal_mode`).Scan(&journalMode); err != nil || !strings.EqualFold(journalMode, "wal") {
		t.Fatalf("expected WAL journal_mode, got %q err=%v", journalMode, err)
	}
	if err := st.writeDB.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&userVer); err != nil || userVer != currentSchemaVersion {
		t.Fatalf("expected user_version=%d, got %d err=%v", currentSchemaVersion, userVer, err)
	}

	if err := st.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}

	// Re-open database to verify persistence across restarts.
	st2, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("re-open: %v", err)
	}
	defer st2.Close()

	if err := st2.Ping(ctx); err != nil {
		t.Fatalf("Ping: %v", err)
	}

	loaded, err := st2.LoadSession(ctx, hash)
	if err != nil || loaded == nil {
		t.Fatalf("LoadSession after reopen: loaded=%v err=%v", loaded, err)
	}
	if loaded.StudentID != "U202500001" || loaded.StudentName != "测试同学" || loaded.ByytCookies["SESSION"] != "mock-sess-1" || loaded.WifiCookie != "mock-wifi-1" {
		t.Fatalf("unexpected restored session: %+v", loaded)
	}

	var snap map[string]any
	found, _, err := st2.LoadSnapshot(ctx, hash, "grades", &snap)
	if err != nil || !found || snap["count"] != float64(3) {
		t.Fatalf("unexpected snapshot: found=%v snap=%v err=%v", found, snap, err)
	}

	theme, err := st2.GetPreference(ctx, "theme", "system")
	if err != nil || theme != "dark" {
		t.Fatalf("unexpected theme preference: %q err=%v", theme, err)
	}

	// Verify expired session is pruned on load along with its snapshots.
	expiredHash := HashToken("expired-token")
	if err := st2.SaveSession(ctx, &StoredSession{
		TokenHash: expiredHash,
		StudentID: "U000",
		ExpiresAt: time.Now().Add(-time.Minute),
	}); err != nil {
		t.Fatalf("SaveSession expired: %v", err)
	}
	if err := st2.SaveSnapshot(ctx, expiredHash, "profile", map[string]string{"name": "expired"}); err != nil {
		t.Fatalf("SaveSnapshot expired: %v", err)
	}
	expired, err := st2.LoadSession(ctx, expiredHash)
	if err != nil || expired != nil {
		t.Fatalf("expected expired session to return nil, got %+v err=%v", expired, err)
	}
	var expiredSnap map[string]string
	found, _, err = st2.LoadSnapshot(ctx, expiredHash, "profile", &expiredSnap)
	if err != nil || found {
		t.Fatalf("expected expired session snapshot pruned on load, got found=%v err=%v", found, err)
	}
}

func TestStoreLegacyCompatibilityAndAADCrossRowRejection(t *testing.T) {
	box := newTestBox(t)
	dbPath := filepath.Join(t.TempDir(), "legacy.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	now := time.Now()

	// 1. Insert legacy no-AAD session row (plaintext student columns + v1 ciphertext) and legacy plaintext snapshot.
	legacyPayload, _ := json.Marshal(map[string]any{
		"byytCookies": map[string]string{"SESSION": "legacy-cookie"},
		"wifiCookie":  "legacy-wifi",
	})
	legacyEnc, err := box.Encrypt(legacyPayload)
	if err != nil {
		t.Fatalf("legacy Encrypt: %v", err)
	}
	if _, err := st.writeDB.ExecContext(ctx, `
INSERT INTO sessions (token_hash, student_id, student_name, payload_enc, created_at, last_seen_at, expires_at)
VALUES ('legacy-hash', 'U202400009', '旧版同学', ?, ?, ?, ?)
`, legacyEnc, now.Unix(), now.Unix(), now.Add(time.Hour).Unix()); err != nil {
		t.Fatalf("insert legacy session: %v", err)
	}
	if _, err := st.writeDB.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES ('legacy-hash', 'profile', '{"studentId":"U202400009","name":"旧版同学"}', ?)
`, now.Unix()); err != nil {
		t.Fatalf("insert legacy snapshot: %v", err)
	}

	sess, err := st.LoadSession(ctx, "legacy-hash")
	if err != nil || sess == nil {
		t.Fatalf("LoadSession legacy: sess=%+v err=%v", sess, err)
	}
	if sess.StudentID != "U202400009" || sess.StudentName != "旧版同学" || sess.ByytCookies["SESSION"] != "legacy-cookie" {
		t.Fatalf("unexpected legacy session: %+v", sess)
	}
	var legacyProf map[string]string
	found, _, err := st.LoadSnapshot(ctx, "legacy-hash", "profile", &legacyProf)
	if err != nil || !found || legacyProf["studentId"] != "U202400009" {
		t.Fatalf("LoadSnapshot legacy plaintext failed: found=%v prof=%v err=%v", found, legacyProf, err)
	}

	// Next write upgrades session and snapshot to v2 AAD-encrypted format.
	if err := st.SaveSession(ctx, sess); err != nil {
		t.Fatalf("upgrade SaveSession: %v", err)
	}
	if err := st.SaveSnapshot(ctx, "legacy-hash", "profile", legacyProf); err != nil {
		t.Fatalf("upgrade SaveSnapshot: %v", err)
	}

	// 2. Cross-row ciphertext swap on both sessions and snapshots must fail decryption!
	var sessEnc, snapEnc string
	_ = st.readDB.QueryRowContext(ctx, `SELECT payload_enc FROM sessions WHERE token_hash = 'legacy-hash'`).Scan(&sessEnc)
	_ = st.readDB.QueryRowContext(ctx, `SELECT payload_json FROM snapshots WHERE owner = 'legacy-hash' AND cache_key = 'profile'`).Scan(&snapEnc)

	if _, err := st.writeDB.ExecContext(ctx, `
INSERT INTO sessions (token_hash, student_id, student_name, payload_enc, created_at, last_seen_at, expires_at)
VALUES ('victim-hash', '', '', ?, ?, ?, ?)
`, sessEnc, now.Unix(), now.Unix(), now.Add(time.Hour).Unix()); err != nil {
		t.Fatalf("insert swapped session: %v", err)
	}
	if _, err := st.LoadSession(ctx, "victim-hash"); err == nil {
		t.Fatal("expected cross-row swapped session ciphertext to fail AAD verification")
	}

	if _, err := st.writeDB.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES ('victim-hash', 'profile', ?, ?)
`, snapEnc, now.Unix()); err != nil {
		t.Fatalf("insert swapped snapshot: %v", err)
	}
	var victimProf map[string]string
	if _, _, err := st.LoadSnapshot(ctx, "victim-hash", "profile", &victimProf); err == nil {
		t.Fatal("expected cross-row swapped snapshot ciphertext to fail AAD verification")
	}
}

func TestUpdateSessionAtomicityAndConcurrency(t *testing.T) {
	box := newTestBox(t)
	dbPath := filepath.Join(t.TempDir(), "atomic.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	const key = "atomic-session-key"

	// Concurrent BYYT and WiFi field updates must never lose each other's updates.
	var wg sync.WaitGroup
	const workers = 20
	wg.Add(workers * 2)
	for i := 0; i < workers; i++ {
		i := i
		go func() {
			defer wg.Done()
			err := st.UpdateSession(ctx, key, func(cur *StoredSession) (*StoredSession, error) {
				if cur == nil {
					cur = &StoredSession{ByytCookies: map[string]string{}}
				}
				if cur.ByytCookies == nil {
					cur.ByytCookies = map[string]string{}
				}
				cur.StudentID = "U202500001"
				cur.ByytCookies[fmt.Sprintf("B%d", i)] = fmt.Sprintf("v%d", i)
				return cur, nil
			})
			if err != nil {
				t.Errorf("BYYT UpdateSession %d: %v", i, err)
			}
		}()
		go func() {
			defer wg.Done()
			err := st.UpdateSession(ctx, key, func(cur *StoredSession) (*StoredSession, error) {
				if cur == nil {
					cur = &StoredSession{}
				}
				cur.WifiAccount = "U202500001"
				cur.WifiCookie = fmt.Sprintf("WIFI_%d", i)
				cur.WifiMode = "direct"
				return cur, nil
			})
			if err != nil {
				t.Errorf("WiFi UpdateSession %d: %v", i, err)
			}
		}()
	}
	wg.Wait()

	got, err := st.LoadSession(ctx, key)
	if err != nil || got == nil {
		t.Fatalf("LoadSession: got=%+v err=%v", got, err)
	}
	if len(got.ByytCookies) != workers {
		t.Fatalf("lost BYYT cookie updates: want %d keys, got %d (%v)", workers, len(got.ByytCookies), got.ByytCookies)
	}
	if got.WifiAccount != "U202500001" || !strings.HasPrefix(got.WifiCookie, "WIFI_") {
		t.Fatalf("lost WiFi fields: %+v", got)
	}

	// Returning an error from mutate rolls back cleanly.
	sentinelErr := errors.New("abort mutation")
	if err := st.UpdateSession(ctx, key, func(cur *StoredSession) (*StoredSession, error) {
		cur.StudentID = "SHOULD_NOT_PERSIST"
		return cur, sentinelErr
	}); !errors.Is(err, sentinelErr) {
		t.Fatalf("expected sentinelErr, got %v", err)
	}
	afterAbort, _ := st.LoadSession(ctx, key)
	if afterAbort.StudentID != "U202500001" {
		t.Fatalf("aborted UpdateSession leaked state: %+v", afterAbort)
	}

	// Returning (nil, nil) atomically deletes session and its snapshots.
	if err := st.SaveSnapshot(ctx, key, "profile", map[string]string{"id": "1"}); err != nil {
		t.Fatalf("SaveSnapshot: %v", err)
	}
	if err := st.UpdateSession(ctx, key, func(cur *StoredSession) (*StoredSession, error) {
		return nil, nil
	}); err != nil {
		t.Fatalf("UpdateSession delete: %v", err)
	}
	deleted, err := st.LoadSession(ctx, key)
	if err != nil || deleted != nil {
		t.Fatalf("expected deleted session, got %+v err=%v", deleted, err)
	}
	var snap map[string]string
	found, _, err := st.LoadSnapshot(ctx, key, "profile", &snap)
	if err != nil || found {
		t.Fatalf("expected snapshots removed when UpdateSession returned nil, got found=%v err=%v", found, err)
	}
}

func TestDeleteSessionWithSnapshotsAndPurgeCascade(t *testing.T) {
	box := newTestBox(t)
	dbPath := filepath.Join(t.TempDir(), "purge.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	now := time.Now()

	// Active web session + snapshot.
	_ = st.SaveSession(ctx, &StoredSession{TokenHash: "active-web", StudentID: "S1", ExpiresAt: now.Add(time.Hour)})
	_ = st.SaveSnapshot(ctx, "active-web", "profile", map[string]string{"id": "S1"})

	// Expired web session + snapshot.
	_ = st.SaveSession(ctx, &StoredSession{TokenHash: "expired-web", StudentID: "S2", ExpiresAt: now.Add(-time.Minute)})
	_ = st.SaveSnapshot(ctx, "expired-web", "profile", map[string]string{"id": "S2"})

	// Orphan web snapshot (no session row).
	_ = st.SaveSnapshot(ctx, "orphan-web", "grades", map[string]string{"k": "v"})

	// Local single-user snapshots ("local-default" and "default") without a session row must be preserved.
	_ = st.SaveSnapshot(ctx, DefaultLocalSessionID, "profile", map[string]string{"id": "local"})
	_ = st.SaveSnapshot(ctx, "default", "profile", map[string]string{"id": "default-alias"})

	// Explicit DeleteSessionWithSnapshots.
	_ = st.SaveSession(ctx, &StoredSession{TokenHash: "delete-me", StudentID: "S3", ExpiresAt: now.Add(time.Hour)})
	_ = st.SaveSnapshot(ctx, "delete-me", "profile", map[string]string{"id": "S3"})
	if err := st.DeleteSessionWithSnapshots(ctx, "delete-me"); err != nil {
		t.Fatalf("DeleteSessionWithSnapshots: %v", err)
	}
	var tmp map[string]string
	if found, _, err := st.LoadSnapshot(ctx, "delete-me", "profile", &tmp); err != nil || found {
		t.Fatalf("DeleteSessionWithSnapshots left snapshot: found=%v err=%v", found, err)
	}

	deleted, err := st.PurgeExpiredSessions(ctx)
	if err != nil || deleted != 1 {
		t.Fatalf("PurgeExpiredSessions: deleted=%d err=%v", deleted, err)
	}

	// Verify active & local preserved, expired & orphan removed.
	if s, err := st.LoadSession(ctx, "active-web"); err != nil || s == nil {
		t.Fatalf("active-web session lost: %+v %v", s, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, "active-web", "profile", &tmp); err != nil || !found {
		t.Fatalf("active-web snapshot lost: found=%v err=%v", found, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, "expired-web", "profile", &tmp); err != nil || found {
		t.Fatalf("expired-web snapshot survived purge: found=%v err=%v", found, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, "orphan-web", "grades", &tmp); err != nil || found {
		t.Fatalf("orphan-web snapshot survived purge: found=%v err=%v", found, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, DefaultLocalSessionID, "profile", &tmp); err != nil || !found {
		t.Fatalf("local-default snapshot should be preserved: found=%v err=%v", found, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, "default", "profile", &tmp); err != nil || !found {
		t.Fatalf("default snapshot should be preserved: found=%v err=%v", found, err)
	}
}

func TestRotateSessionKeyMigratesSessionAndSnapshotsWithNewAAD(t *testing.T) {
	box := newTestBox(t)
	dbPath := filepath.Join(t.TempDir(), "rotate.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	oldKey := HashToken("old-token")
	newKey := HashToken("new-token")

	if err := st.SaveSession(ctx, &StoredSession{
		TokenHash:   oldKey,
		StudentID:   "U202500088",
		StudentName: "轮换同学",
		ByytCookies: map[string]string{"SESSION": "sess-rotate"},
		WifiCookie:  "wifi-rotate",
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}
	if err := st.SaveSnapshot(ctx, oldKey, "profile", map[string]string{"name": "轮换同学"}); err != nil {
		t.Fatalf("SaveSnapshot encrypted: %v", err)
	}
	// Also seed a legacy plaintext snapshot under oldKey to verify rotation upgrades it.
	if _, err := st.writeDB.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES (?, 'terms', '["2025-2026-2"]', ?)
`, oldKey, time.Now().Unix()); err != nil {
		t.Fatalf("insert legacy snapshot: %v", err)
	}

	if err := st.RotateSessionKey(ctx, oldKey, newKey); err != nil {
		t.Fatalf("RotateSessionKey: %v", err)
	}

	// Old key must be completely gone.
	if oldSess, err := st.LoadSession(ctx, oldKey); err != nil || oldSess != nil {
		t.Fatalf("old session still exists: %+v err=%v", oldSess, err)
	}
	var snap map[string]string
	if found, _, err := st.LoadSnapshot(ctx, oldKey, "profile", &snap); err != nil || found {
		t.Fatalf("old snapshot still exists: found=%v err=%v", found, err)
	}

	// New key must have full session + re-encrypted snapshots.
	newSess, err := st.LoadSession(ctx, newKey)
	if err != nil || newSess == nil || newSess.StudentID != "U202500088" || newSess.ByytCookies["SESSION"] != "sess-rotate" {
		t.Fatalf("rotated session mismatch: %+v err=%v", newSess, err)
	}
	if found, _, err := st.LoadSnapshot(ctx, newKey, "profile", &snap); err != nil || !found || snap["name"] != "轮换同学" {
		t.Fatalf("rotated profile snapshot mismatch: found=%v snap=%v err=%v", found, snap, err)
	}
	var terms []string
	if found, _, err := st.LoadSnapshot(ctx, newKey, "terms", &terms); err != nil || !found || len(terms) != 1 || terms[0] != "2025-2026-2" {
		t.Fatalf("rotated legacy terms snapshot mismatch: found=%v terms=%v err=%v", found, terms, err)
	}
	var rawTerms string
	_ = st.readDB.QueryRowContext(ctx, `SELECT payload_json FROM snapshots WHERE owner = ? AND cache_key = 'terms'`, newKey).Scan(&rawTerms)
	if !strings.HasPrefix(rawTerms, cipherV2Prefix) {
		t.Fatalf("expected rotated legacy snapshot to be upgraded to v2 encryption, got %q", rawTerms)
	}
}

func TestSnapshotCapEvictsOldestNonCoreSnapshots(t *testing.T) {
	box := newTestBox(t)
	st, err := Open(":memory:", box)
	if err != nil {
		t.Fatalf("Open memory: %v", err)
	}
	defer st.Close()
	st.maxSnapshotsPerOwner = 10

	ctx := context.Background()
	owner := DefaultLocalSessionID
	baseTime := time.Unix(1700000000, 0)
	step := 0
	st.now = func() time.Time {
		step++
		return baseTime.Add(time.Duration(step) * time.Second)
	}

	// Save core snapshots first (oldest timestamps) — they must NOT be evicted.
	for _, coreKey := range []string{"profile", "terms", "academic_context", "grade_summary", "notices:page1", "wifi_dashboard"} {
		if err := st.SaveSnapshot(ctx, owner, coreKey, map[string]string{"k": coreKey}); err != nil {
			t.Fatalf("SaveSnapshot core %s: %v", coreKey, err)
		}
	}

	// Save 10 dynamic search snapshots (total 16 > cap 10 -> 6 oldest non-core evicted, keeping newest 4).
	for i := 0; i < 10; i++ {
		if err := st.SaveSnapshot(ctx, owner, fmt.Sprintf("grades:kw-%02d", i), map[string]int{"i": i}); err != nil {
			t.Fatalf("SaveSnapshot dynamic %d: %v", i, err)
		}
	}

	var count int
	if err := st.readDB.QueryRowContext(ctx, `SELECT COUNT(*) FROM snapshots WHERE owner = ?`, owner).Scan(&count); err != nil {
		t.Fatalf("count snapshots: %v", err)
	}
	if count != 10 {
		t.Fatalf("expected snapshot count capped at 10, got %d", count)
	}

	var m map[string]string
	for _, coreKey := range []string{"profile", "terms", "academic_context", "grade_summary", "notices:page1", "wifi_dashboard"} {
		if found, _, err := st.LoadSnapshot(ctx, owner, coreKey, &m); err != nil || !found {
			t.Fatalf("core snapshot %s was evicted: found=%v err=%v", coreKey, found, err)
		}
	}

	var dm map[string]int
	for i := 0; i < 6; i++ {
		if found, _, err := st.LoadSnapshot(ctx, owner, fmt.Sprintf("grades:kw-%02d", i), &dm); err != nil || found {
			t.Fatalf("expected old dynamic snapshot %d to be evicted", i)
		}
	}
	for i := 6; i < 10; i++ {
		if found, _, err := st.LoadSnapshot(ctx, owner, fmt.Sprintf("grades:kw-%02d", i), &dm); err != nil || !found || dm["i"] != i {
			t.Fatalf("expected recent dynamic snapshot %d to remain, got found=%v val=%v err=%v", i, found, dm, err)
		}
	}

	// Verify DeleteSnapshot removes a single entry cleanly.
	if err := st.DeleteSnapshot(ctx, owner, "wifi_dashboard"); err != nil {
		t.Fatalf("DeleteSnapshot: %v", err)
	}
	if found, _, err := st.LoadSnapshot(ctx, owner, "wifi_dashboard", &m); err != nil || found {
		t.Fatalf("expected wifi_dashboard deleted, found=%v err=%v", found, err)
	}
}

func TestWALConcurrentReadsAndWritesNoBusy(t *testing.T) {
	box := newTestBox(t)
	dbPath := filepath.Join(t.TempDir(), "wal_concurrent.db")
	st, err := Open(dbPath, box)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()

	// Confirm readDB enforces query_only=ON.
	if _, err := st.readDB.Exec(`INSERT INTO preferences (pref_key, pref_value, updated_at) VALUES ('ro', 'fail', 1)`); err == nil {
		t.Fatal("expected readDB to reject writes under query_only=ON")
	}

	ctx := context.Background()
	const key = "wal-owner"
	if err := st.SaveSession(ctx, &StoredSession{
		TokenHash:   key,
		StudentID:   "U202500001",
		ByytCookies: map[string]string{"SESSION": "s0"},
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatalf("seed session: %v", err)
	}
	if err := st.SaveSnapshot(ctx, key, "profile", map[string]int{"v": 0}); err != nil {
		t.Fatalf("seed snapshot: %v", err)
	}

	var errCount atomic.Int32
	var wg sync.WaitGroup
	// 8 concurrent readers + 4 concurrent writers hammering WAL pool simultaneously.
	for r := 0; r < 8; r++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 40; i++ {
				if sess, err := st.LoadSession(ctx, key); err != nil || sess == nil {
					errCount.Add(1)
					t.Errorf("concurrent LoadSession: sess=%v err=%v", sess, err)
					return
				}
				var snap map[string]int
				if found, _, err := st.LoadSnapshot(ctx, key, "profile", &snap); err != nil || !found {
					errCount.Add(1)
					t.Errorf("concurrent LoadSnapshot: found=%v err=%v", found, err)
					return
				}
			}
		}()
	}
	for w := 0; w < 4; w++ {
		w := w
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 20; i++ {
				if err := st.SaveSnapshot(ctx, key, "profile", map[string]int{"v": w*100 + i}); err != nil {
					errCount.Add(1)
					t.Errorf("concurrent SaveSnapshot: %v", err)
					return
				}
				if err := st.UpdateSession(ctx, key, func(cur *StoredSession) (*StoredSession, error) {
					if cur == nil {
						return nil, sql.ErrNoRows
					}
					cur.LastSeenAt = time.Now()
					return cur, nil
				}); err != nil {
					errCount.Add(1)
					t.Errorf("concurrent UpdateSession: %v", err)
					return
				}
			}
		}()
	}
	wg.Wait()
	if errCount.Load() != 0 {
		t.Fatalf("encountered %d errors during concurrent WAL stress", errCount.Load())
	}
}

func TestMemoryStoreCompatibility(t *testing.T) {
	box := newTestBox(t)
	st, err := Open(":memory:", box)
	if err != nil {
		t.Fatalf("Open :memory:: %v", err)
	}
	defer st.Close()

	if st.readDB != st.writeDB {
		t.Fatal("expected :memory: store to share single connection pool")
	}
	ctx := context.Background()
	if err := st.SaveSession(ctx, &StoredSession{
		TokenHash:   "mem-key",
		StudentID:   "U1",
		ByytCookies: map[string]string{"SESSION": "m"},
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatalf("SaveSession memory: %v", err)
	}
	if err := st.SaveSnapshot(ctx, "mem-key", "profile", map[string]string{"ok": "yes"}); err != nil {
		t.Fatalf("SaveSnapshot memory: %v", err)
	}
	if err := st.RotateSessionKey(ctx, "mem-key", "mem-key-2"); err != nil {
		t.Fatalf("RotateSessionKey memory: %v", err)
	}
	sess, err := st.LoadSession(ctx, "mem-key-2")
	if err != nil || sess == nil || sess.StudentID != "U1" {
		t.Fatalf("LoadSession after memory rotate: %+v err=%v", sess, err)
	}
	var out map[string]string
	found, _, err := st.LoadSnapshot(ctx, "mem-key-2", "profile", &out)
	if err != nil || !found || out["ok"] != "yes" {
		t.Fatalf("LoadSnapshot after memory rotate: found=%v out=%v err=%v", found, out, err)
	}
}

func BenchmarkCipherBox(b *testing.B) {
	box := newTestBox(b)
	plaintext := []byte(`{"studentId":"U202500001","byytCookies":{"SESSION":"bench-cookie-value","INCO":"bench-inco"},"wifiCookie":"bench-wifi"}`)
	aad := []byte("session:bench-token-hash")

	b.Run("EncryptWithAAD", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if _, err := box.EncryptWithAAD(plaintext, aad); err != nil {
				b.Fatal(err)
			}
		}
	})

	enc, err := box.EncryptWithAAD(plaintext, aad)
	if err != nil {
		b.Fatal(err)
	}
	b.Run("DecryptWithAAD", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if _, err := box.DecryptWithAAD(enc, aad); err != nil {
				b.Fatal(err)
			}
		}
	})
}

func BenchmarkStoreConcurrentReadWrite(b *testing.B) {
	box := newTestBox(b)
	dbPath := filepath.Join(b.TempDir(), "bench.db")
	st, err := Open(dbPath, box)
	if err != nil {
		b.Fatalf("Open: %v", err)
	}
	defer st.Close()

	ctx := context.Background()
	const key = "bench-owner"
	if err := st.SaveSession(ctx, &StoredSession{
		TokenHash:   key,
		StudentID:   "U202500001",
		ByytCookies: map[string]string{"SESSION": "bench-sess"},
		ExpiresAt:   time.Now().Add(time.Hour),
	}); err != nil {
		b.Fatal(err)
	}
	if err := st.SaveSnapshot(ctx, key, "profile", map[string]string{"id": "U202500001", "college": "计算机学院"}); err != nil {
		b.Fatal(err)
	}

	b.ResetTimer()
	b.ReportAllocs()
	var counter atomic.Int64
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			n := counter.Add(1)
			if n%10 == 0 {
				if err := st.SaveSnapshot(ctx, key, "profile", map[string]any{"id": "U202500001", "n": n}); err != nil {
					b.Errorf("SaveSnapshot: %v", err)
				}
			} else {
				var out map[string]any
				if found, _, err := st.LoadSnapshot(ctx, key, "profile", &out); err != nil || !found {
					b.Errorf("LoadSnapshot: found=%v err=%v", found, err)
				}
			}
		}
	})
}
