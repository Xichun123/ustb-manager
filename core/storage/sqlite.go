package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

const (
	DefaultLocalSessionID = "local-default"
)

// StoredSession holds decrypted school session credentials in memory.
type StoredSession struct {
	TokenHash       string            `json:"-"`
	StudentID       string            `json:"studentId"`
	StudentName     string            `json:"studentName"`
	ByytCookies     map[string]string `json:"byytCookies,omitempty"`
	WifiCookie      string            `json:"wifiCookie,omitempty"`
	WifiMode        string            `json:"wifiMode,omitempty"`
	WifiAccount     string            `json:"wifiAccount,omitempty"`
	WifiPasswordMD5 string            `json:"wifiPasswordMd5,omitempty"`
	CreatedAt       time.Time         `json:"createdAt"`
	LastSeenAt      time.Time         `json:"lastSeenAt"`
	ExpiresAt       time.Time         `json:"expiresAt"`
}

// Store is the unified pure-Go SQLite persistence layer shared by desktop, Android, and web server.
type Store struct {
	db     *sql.DB
	cipher *CipherBox
	now    func() time.Time
}

// Open opens or creates a SQLite database at dbPath and initializes the schema.
func Open(dbPath string, cipher *CipherBox) (*Store, error) {
	if cipher == nil {
		return nil, errors.New("cipher box is required")
	}
	if dbPath != ":memory:" && dbPath != "" {
		if err := os.MkdirAll(filepath.Dir(dbPath), 0o700); err != nil {
			return nil, fmt.Errorf("create db directory: %w", err)
		}
	}
	if dbPath == "" {
		dbPath = ":memory:"
	}

	dsn := dbPath
	if dbPath != ":memory:" {
		dsn = dbPath + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)"
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)

	s := &Store{
		db:     db,
		cipher: cipher,
		now:    time.Now,
	}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	return s.db.Close()
}

func (s *Store) Ping(ctx context.Context) error {
	return s.db.PingContext(ctx)
}

func (s *Store) migrate() error {
	const schema = `
CREATE TABLE IF NOT EXISTS sessions (
	token_hash TEXT PRIMARY KEY,
	student_id TEXT NOT NULL DEFAULT '',
	student_name TEXT NOT NULL DEFAULT '',
	payload_enc TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	last_seen_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS snapshots (
	owner TEXT NOT NULL,
	cache_key TEXT NOT NULL,
	payload_json TEXT NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (owner, cache_key)
);

CREATE TABLE IF NOT EXISTS preferences (
	pref_key TEXT PRIMARY KEY,
	pref_value TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
`
	_, err := s.db.Exec(schema)
	return err
}

// SaveSession encrypts and upserts a session keyed by tokenHash.
func (s *Store) SaveSession(ctx context.Context, sess *StoredSession) error {
	if sess == nil || sess.TokenHash == "" {
		return errors.New("session token hash is required")
	}
	now := s.now()
	if sess.CreatedAt.IsZero() {
		sess.CreatedAt = now
	}
	if sess.LastSeenAt.IsZero() {
		sess.LastSeenAt = now
	}
	if sess.ExpiresAt.IsZero() {
		sess.ExpiresAt = now.Add(365 * 24 * time.Hour)
	}

	payload := struct {
		ByytCookies     map[string]string `json:"byytCookies,omitempty"`
		WifiCookie      string            `json:"wifiCookie,omitempty"`
		WifiMode        string            `json:"wifiMode,omitempty"`
		WifiAccount     string            `json:"wifiAccount,omitempty"`
		WifiPasswordMD5 string            `json:"wifiPasswordMd5,omitempty"`
	}{
		ByytCookies:     sess.ByytCookies,
		WifiCookie:      sess.WifiCookie,
		WifiMode:        sess.WifiMode,
		WifiAccount:     sess.WifiAccount,
		WifiPasswordMD5: sess.WifiPasswordMD5,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	enc, err := s.cipher.Encrypt(raw)
	if err != nil {
		return err
	}

	_, err = s.db.ExecContext(ctx, `
INSERT INTO sessions (token_hash, student_id, student_name, payload_enc, created_at, last_seen_at, expires_at)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(token_hash) DO UPDATE SET
	student_id = excluded.student_id,
	student_name = excluded.student_name,
	payload_enc = excluded.payload_enc,
	last_seen_at = excluded.last_seen_at,
	expires_at = excluded.expires_at
`,
		sess.TokenHash,
		sess.StudentID,
		sess.StudentName,
		enc,
		sess.CreatedAt.Unix(),
		sess.LastSeenAt.Unix(),
		sess.ExpiresAt.Unix(),
	)
	return err
}

// LoadSession decrypts and returns a non-expired session by tokenHash.
func (s *Store) LoadSession(ctx context.Context, tokenHash string) (*StoredSession, error) {
	if tokenHash == "" {
		return nil, nil
	}
	row := s.db.QueryRowContext(ctx, `
SELECT student_id, student_name, payload_enc, created_at, last_seen_at, expires_at
FROM sessions
WHERE token_hash = ?
`, tokenHash)

	var (
		studentID   string
		studentName string
		payloadEnc  string
		createdAt   int64
		lastSeenAt  int64
		expiresAt   int64
	)
	err := row.Scan(&studentID, &studentName, &payloadEnc, &createdAt, &lastSeenAt, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if s.now().Unix() > expiresAt {
		_ = s.DeleteSession(ctx, tokenHash)
		return nil, nil
	}

	raw, err := s.cipher.Decrypt(payloadEnc)
	if err != nil {
		return nil, fmt.Errorf("decrypt session: %w", err)
	}
	var payload struct {
		ByytCookies     map[string]string `json:"byytCookies,omitempty"`
		WifiCookie      string            `json:"wifiCookie,omitempty"`
		WifiMode        string            `json:"wifiMode,omitempty"`
		WifiAccount     string            `json:"wifiAccount,omitempty"`
		WifiPasswordMD5 string            `json:"wifiPasswordMd5,omitempty"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}

	return &StoredSession{
		TokenHash:       tokenHash,
		StudentID:       studentID,
		StudentName:     studentName,
		ByytCookies:     payload.ByytCookies,
		WifiCookie:      payload.WifiCookie,
		WifiMode:        payload.WifiMode,
		WifiAccount:     payload.WifiAccount,
		WifiPasswordMD5: payload.WifiPasswordMD5,
		CreatedAt:       time.Unix(createdAt, 0),
		LastSeenAt:      time.Unix(lastSeenAt, 0),
		ExpiresAt:       time.Unix(expiresAt, 0),
	}, nil
}

// DeleteSession removes one session by tokenHash.
func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

// PurgeExpiredSessions removes all expired sessions.
func (s *Store) PurgeExpiredSessions(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at < ?`, s.now().Unix())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// SaveSnapshot stores a JSON-encoded offline cache snapshot for owner+key.
func (s *Store) SaveSnapshot(ctx context.Context, owner, key string, value any) error {
	if owner == "" {
		owner = DefaultLocalSessionID
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(owner, cache_key) DO UPDATE SET
	payload_json = excluded.payload_json,
	updated_at = excluded.updated_at
`, owner, key, string(raw), s.now().Unix())
	return err
}

// LoadSnapshot decodes a cached offline snapshot into dest. Returns found=false when absent.
func (s *Store) LoadSnapshot(ctx context.Context, owner, key string, dest any) (bool, time.Time, error) {
	if owner == "" {
		owner = DefaultLocalSessionID
	}
	var raw string
	var updatedAt int64
	err := s.db.QueryRowContext(ctx, `
SELECT payload_json, updated_at FROM snapshots WHERE owner = ? AND cache_key = ?
`, owner, key).Scan(&raw, &updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, time.Time{}, nil
	}
	if err != nil {
		return false, time.Time{}, err
	}
	if err := json.Unmarshal([]byte(raw), dest); err != nil {
		return false, time.Time{}, err
	}
	return true, time.Unix(updatedAt, 0), nil
}

// ClearSnapshots removes cached offline snapshots for one owner.
func (s *Store) ClearSnapshots(ctx context.Context, owner string) error {
	if owner == "" {
		owner = DefaultLocalSessionID
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, owner)
	return err
}

// ClearAcademicSnapshots leaves the independently signed-in campus network intact.
func (s *Store) ClearAcademicSnapshots(ctx context.Context, owner string) error {
	if owner == "" {
		owner = DefaultLocalSessionID
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ? AND cache_key <> 'wifi_dashboard'`, owner)
	return err
}

// SetPreference persists a lightweight UI preference (e.g. theme).
func (s *Store) SetPreference(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `
INSERT INTO preferences (pref_key, pref_value, updated_at)
VALUES (?, ?, ?)
ON CONFLICT(pref_key) DO UPDATE SET
	pref_value = excluded.pref_value,
	updated_at = excluded.updated_at
`, key, value, s.now().Unix())
	return err
}

// GetPreference reads a UI preference or returns defaultValue when unset.
func (s *Store) GetPreference(ctx context.Context, key, defaultValue string) (string, error) {
	var val string
	err := s.db.QueryRowContext(ctx, `SELECT pref_value FROM preferences WHERE pref_key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) {
		return defaultValue, nil
	}
	if err != nil {
		return defaultValue, err
	}
	return val, nil
}
