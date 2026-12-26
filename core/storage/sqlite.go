package storage

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const (
	DefaultLocalSessionID       = "local-default"
	legacyLocalSessionAlias     = "default"
	currentSchemaVersion        = 1
	defaultMaxSnapshotsPerOwner = 64
	defaultReadPoolMaxConns     = 4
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

type sessionPayload struct {
	StudentID       string            `json:"studentId,omitempty"`
	StudentName     string            `json:"studentName,omitempty"`
	ByytCookies     map[string]string `json:"byytCookies,omitempty"`
	WifiCookie      string            `json:"wifiCookie,omitempty"`
	WifiMode        string            `json:"wifiMode,omitempty"`
	WifiAccount     string            `json:"wifiAccount,omitempty"`
	WifiPasswordMD5 string            `json:"wifiPasswordMd5,omitempty"`
}

// Store is the unified pure-Go SQLite persistence layer shared by desktop, Android, and web server.
type Store struct {
	writeDB              *sql.DB
	readDB               *sql.DB
	cipher               *CipherBox
	now                  func() time.Time
	maxSnapshotsPerOwner int
}

// Open opens or creates a SQLite database at dbPath and initializes the schema.
// For file-backed databases it configures WAL mode with a concurrent read-only pool
// and an isolated single writer connection, and tightens DB file permissions to 0600.
func Open(dbPath string, cipher *CipherBox) (*Store, error) {
	if cipher == nil {
		return nil, errors.New("cipher box is required")
	}
	if dbPath == "" {
		dbPath = ":memory:"
	}

	memory := isMemoryDB(dbPath)
	if !memory {
		dbPath = filepath.Clean(dbPath)
		if err := os.MkdirAll(filepath.Dir(dbPath), 0o700); err != nil {
			return nil, fmt.Errorf("create db directory: %w", err)
		}
	}

	writeDSN := dbPath
	if !memory {
		writeDSN = appendSQLitePragmas(dbPath,
			"busy_timeout(5000)",
			"journal_mode(WAL)",
			"synchronous(NORMAL)",
			"foreign_keys(ON)",
			"temp_store(MEMORY)",
			"cache_size(-8000)",
			"journal_size_limit(67108864)",
		)
	}

	writeDB, err := sql.Open("sqlite", writeDSN)
	if err != nil {
		return nil, fmt.Errorf("open sqlite writer: %w", err)
	}
	writeDB.SetMaxOpenConns(1)
	writeDB.SetMaxIdleConns(1)
	writeDB.SetConnMaxLifetime(0)

	if memory {
		if _, err := writeDB.Exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY;`); err != nil {
			_ = writeDB.Close()
			return nil, fmt.Errorf("configure memory sqlite: %w", err)
		}
	}

	s := &Store{
		writeDB:              writeDB,
		readDB:               writeDB,
		cipher:               cipher,
		now:                  time.Now,
		maxSnapshotsPerOwner: defaultMaxSnapshotsPerOwner,
	}
	if err := s.migrate(); err != nil {
		_ = writeDB.Close()
		return nil, err
	}

	if !memory {
		tightenDBPermissions(dbPath)
		readDSN := appendSQLitePragmas(dbPath,
			"busy_timeout(5000)",
			"query_only(ON)",
			"foreign_keys(ON)",
			"temp_store(MEMORY)",
			"cache_size(-8000)",
		)
		readDB, err := sql.Open("sqlite", readDSN)
		if err != nil {
			_ = writeDB.Close()
			return nil, fmt.Errorf("open sqlite reader: %w", err)
		}
		readDB.SetMaxOpenConns(defaultReadPoolMaxConns)
		readDB.SetMaxIdleConns(defaultReadPoolMaxConns)
		readDB.SetConnMaxLifetime(0)
		if err := readDB.Ping(); err != nil {
			_ = readDB.Close()
			_ = writeDB.Close()
			return nil, fmt.Errorf("ping sqlite reader: %w", err)
		}
		s.readDB = readDB
	}

	return s, nil
}

func isMemoryDB(dbPath string) bool {
	return dbPath == "" ||
		dbPath == ":memory:" ||
		strings.HasPrefix(dbPath, "file::memory:") ||
		strings.Contains(dbPath, "mode=memory")
}

func appendSQLitePragmas(base string, pragmas ...string) string {
	sep := "?"
	if strings.Contains(base, "?") {
		sep = "&"
	}
	var b strings.Builder
	b.WriteString(base)
	for i, p := range pragmas {
		if i == 0 {
			b.WriteString(sep)
		} else {
			b.WriteByte('&')
		}
		b.WriteString("_pragma=")
		b.WriteString(p)
	}
	return b.String()
}

func tightenDBPermissions(dbPath string) {
	for _, p := range []string{dbPath, dbPath + "-wal", dbPath + "-shm"} {
		_ = os.Chmod(p, 0o600)
	}
}

func sessionAAD(tokenHash string) []byte {
	return []byte("session:" + tokenHash)
}

func snapshotAAD(owner, key string) []byte {
	return []byte("snapshot:" + owner + "\x00" + key)
}

func normalizeOwner(owner string) string {
	if owner == "" {
		return DefaultLocalSessionID
	}
	return owner
}

func (s *Store) Close() error {
	var readErr error
	if s.readDB != nil && s.readDB != s.writeDB {
		readErr = s.readDB.Close()
	}
	var writeErr error
	if s.writeDB != nil {
		writeErr = s.writeDB.Close()
	}
	return errors.Join(readErr, writeErr)
}

func (s *Store) Ping(ctx context.Context) error {
	if err := s.writeDB.PingContext(ctx); err != nil {
		return err
	}
	if s.readDB != nil && s.readDB != s.writeDB {
		return s.readDB.PingContext(ctx)
	}
	return nil
}

// withWriteTx executes fn inside a SQLite BEGIN IMMEDIATE transaction on the dedicated writer connection.
func (s *Store) withWriteTx(ctx context.Context, fn func(conn *sql.Conn) error) error {
	conn, err := s.writeDB.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			defer cancel()
			_, _ = conn.ExecContext(rbCtx, "ROLLBACK")
		}
	}()

	if err := fn(conn); err != nil {
		return err
	}
	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return err
	}
	committed = true
	return nil
}

func (s *Store) migrate() error {
	return s.withWriteTx(context.Background(), func(conn *sql.Conn) error {
		var version int
		if err := conn.QueryRowContext(context.Background(), "PRAGMA user_version").Scan(&version); err != nil {
			return fmt.Errorf("read schema version: %w", err)
		}
		if version < 1 {
			const schemaV1 = `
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
CREATE INDEX IF NOT EXISTS idx_snapshots_owner_updated ON snapshots(owner, updated_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_updated ON snapshots(updated_at);

CREATE TABLE IF NOT EXISTS preferences (
	pref_key TEXT PRIMARY KEY,
	pref_value TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
`
			if _, err := conn.ExecContext(context.Background(), schemaV1); err != nil {
				return fmt.Errorf("apply schema v1: %w", err)
			}
			if _, err := conn.ExecContext(context.Background(), fmt.Sprintf("PRAGMA user_version = %d", currentSchemaVersion)); err != nil {
				return fmt.Errorf("set schema version: %w", err)
			}
		}
		return nil
	})
}

func (s *Store) decodeSessionRow(tokenHash, colStudentID, colStudentName, payloadEnc string, createdAt, lastSeenAt, expiresAt int64) (*StoredSession, error) {
	raw, err := s.cipher.DecryptWithAAD(payloadEnc, sessionAAD(tokenHash))
	if err != nil {
		return nil, fmt.Errorf("decrypt session: %w", err)
	}
	var payload sessionPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}
	studentID := payload.StudentID
	if studentID == "" {
		studentID = colStudentID
	}
	studentName := payload.StudentName
	if studentName == "" {
		studentName = colStudentName
	}
	var cookies map[string]string
	if len(payload.ByytCookies) > 0 {
		cookies = make(map[string]string, len(payload.ByytCookies))
		for k, v := range payload.ByytCookies {
			cookies[k] = v
		}
	}
	return &StoredSession{
		TokenHash:       tokenHash,
		StudentID:       studentID,
		StudentName:     studentName,
		ByytCookies:     cookies,
		WifiCookie:      payload.WifiCookie,
		WifiMode:        payload.WifiMode,
		WifiAccount:     payload.WifiAccount,
		WifiPasswordMD5: payload.WifiPasswordMD5,
		CreatedAt:       time.Unix(createdAt, 0),
		LastSeenAt:      time.Unix(lastSeenAt, 0),
		ExpiresAt:       time.Unix(expiresAt, 0),
	}, nil
}

func (s *Store) saveSessionConn(ctx context.Context, conn *sql.Conn, sess *StoredSession) error {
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

	payload := sessionPayload{
		StudentID:       sess.StudentID,
		StudentName:     sess.StudentName,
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
	enc, err := s.cipher.EncryptWithAAD(raw, sessionAAD(sess.TokenHash))
	if err != nil {
		return err
	}

	// Keep plaintext student_id/student_name columns empty on new writes; real values live in payload_enc.
	_, err = conn.ExecContext(ctx, `
INSERT INTO sessions (token_hash, student_id, student_name, payload_enc, created_at, last_seen_at, expires_at)
VALUES (?, '', '', ?, ?, ?, ?)
ON CONFLICT(token_hash) DO UPDATE SET
	student_id = '',
	student_name = '',
	payload_enc = excluded.payload_enc,
	last_seen_at = excluded.last_seen_at,
	expires_at = excluded.expires_at
`,
		sess.TokenHash,
		enc,
		sess.CreatedAt.Unix(),
		sess.LastSeenAt.Unix(),
		sess.ExpiresAt.Unix(),
	)
	return err
}

// SaveSession encrypts (with token_hash AAD) and upserts a session keyed by tokenHash.
func (s *Store) SaveSession(ctx context.Context, sess *StoredSession) error {
	if sess == nil || sess.TokenHash == "" {
		return errors.New("session token hash is required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		return s.saveSessionConn(ctx, conn, sess)
	})
}

// LoadSession decrypts and returns a non-expired session by tokenHash using the concurrent reader pool.
func (s *Store) LoadSession(ctx context.Context, tokenHash string) (*StoredSession, error) {
	if tokenHash == "" {
		return nil, nil
	}
	row := s.readDB.QueryRowContext(ctx, `
SELECT student_id, student_name, payload_enc, created_at, last_seen_at, expires_at
FROM sessions
WHERE token_hash = ?
`, tokenHash)

	var (
		colStudentID   string
		colStudentName string
		payloadEnc     string
		createdAt      int64
		lastSeenAt     int64
		expiresAt      int64
	)
	err := row.Scan(&colStudentID, &colStudentName, &payloadEnc, &createdAt, &lastSeenAt, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if s.now().Unix() > expiresAt {
		_ = s.DeleteSessionWithSnapshots(ctx, tokenHash)
		return nil, nil
	}
	return s.decodeSessionRow(tokenHash, colStudentID, colStudentName, payloadEnc, createdAt, lastSeenAt, expiresAt)
}

// UpdateSession atomically reads, mutates, and persists a session inside a BEGIN IMMEDIATE transaction.
// If mutate returns (nil, nil), the session and its associated snapshots are deleted atomically.
func (s *Store) UpdateSession(ctx context.Context, key string, mutate func(cur *StoredSession) (*StoredSession, error)) error {
	if key == "" {
		return errors.New("session token hash is required")
	}
	if mutate == nil {
		return errors.New("mutate callback is required")
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var cur *StoredSession
		var (
			colStudentID   string
			colStudentName string
			payloadEnc     string
			createdAt      int64
			lastSeenAt     int64
			expiresAt      int64
		)
		err := conn.QueryRowContext(ctx, `
SELECT student_id, student_name, payload_enc, created_at, last_seen_at, expires_at
FROM sessions
WHERE token_hash = ?
`, key).Scan(&colStudentID, &colStudentName, &payloadEnc, &createdAt, &lastSeenAt, &expiresAt)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			cur = nil
		case err != nil:
			return err
		case s.now().Unix() > expiresAt:
			if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, key); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, key); err != nil {
				return err
			}
			cur = nil
		default:
			decoded, dErr := s.decodeSessionRow(key, colStudentID, colStudentName, payloadEnc, createdAt, lastSeenAt, expiresAt)
			if dErr != nil {
				return dErr
			}
			cur = decoded
		}

		next, err := mutate(cur)
		if err != nil {
			return err
		}
		if next == nil {
			if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, key); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, key); err != nil {
				return err
			}
			return nil
		}
		next.TokenHash = key
		if next.CreatedAt.IsZero() && cur != nil {
			next.CreatedAt = cur.CreatedAt
		}
		return s.saveSessionConn(ctx, conn, next)
	})
}

// DeleteSession removes one session row by tokenHash.
func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.writeDB.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

// DeleteSessionWithSnapshots atomically removes a session and all of its cached snapshots.
func (s *Store) DeleteSessionWithSnapshots(ctx context.Context, key string) error {
	if key == "" {
		return nil
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, key); err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, key); err != nil {
			return err
		}
		return nil
	})
}

// RotateSessionKey atomically migrates a session and all of its snapshots from oldKey to newKey,
// re-encrypting both the session payload and every snapshot with AAD bound to newKey.
func (s *Store) RotateSessionKey(ctx context.Context, oldKey, newKey string) error {
	if oldKey == "" || newKey == "" {
		return errors.New("oldKey and newKey are required")
	}
	if oldKey == newKey {
		return nil
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var (
			colStudentID   string
			colStudentName string
			payloadEnc     string
			createdAt      int64
			lastSeenAt     int64
			expiresAt      int64
		)
		err := conn.QueryRowContext(ctx, `
SELECT student_id, student_name, payload_enc, created_at, last_seen_at, expires_at
FROM sessions
WHERE token_hash = ?
`, oldKey).Scan(&colStudentID, &colStudentName, &payloadEnc, &createdAt, &lastSeenAt, &expiresAt)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			// Still migrate any existing snapshots if present.
		case err != nil:
			return err
		case s.now().Unix() > expiresAt:
			if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, oldKey); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, oldKey); err != nil {
				return err
			}
			return nil
		default:
			sess, dErr := s.decodeSessionRow(oldKey, colStudentID, colStudentName, payloadEnc, createdAt, lastSeenAt, expiresAt)
			if dErr != nil {
				return dErr
			}
			sess.TokenHash = newKey
			sess.LastSeenAt = s.now()
			if err := s.saveSessionConn(ctx, conn, sess); err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, oldKey); err != nil {
				return err
			}
		}

		type snapRow struct {
			key       string
			payload   string
			updatedAt int64
		}
		rows, err := conn.QueryContext(ctx, `SELECT cache_key, payload_json, updated_at FROM snapshots WHERE owner = ?`, oldKey)
		if err != nil {
			return err
		}
		var snaps []snapRow
		for rows.Next() {
			var sr snapRow
			if err := rows.Scan(&sr.key, &sr.payload, &sr.updatedAt); err != nil {
				_ = rows.Close()
				return err
			}
			snaps = append(snaps, sr)
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}

		if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, newKey); err != nil {
			return err
		}
		for _, sr := range snaps {
			plain, err := s.decodeSnapshotPayload(oldKey, sr.key, sr.payload)
			if err != nil {
				return err
			}
			reEnc, err := s.cipher.EncryptWithAAD(plain, snapshotAAD(newKey, sr.key))
			if err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(owner, cache_key) DO UPDATE SET
	payload_json = excluded.payload_json,
	updated_at = excluded.updated_at
`, newKey, sr.key, reEnc, sr.updatedAt); err != nil {
				return err
			}
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, oldKey); err != nil {
			return err
		}
		return nil
	})
}

// PurgeExpiredSessions atomically deletes all expired sessions, their snapshots,
// and any orphaned snapshots lacking an active session (while preserving local single-user keys).
func (s *Store) PurgeExpiredSessions(ctx context.Context) (int64, error) {
	var deleted int64
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		nowUnix := s.now().Unix()
		if _, err := conn.ExecContext(ctx, `
DELETE FROM snapshots
WHERE owner IN (SELECT token_hash FROM sessions WHERE expires_at < ?)
`, nowUnix); err != nil {
			return err
		}
		res, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at < ?`, nowUnix)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err == nil {
			deleted = n
		}
		if _, err := conn.ExecContext(ctx, `
DELETE FROM snapshots
WHERE owner NOT IN (SELECT token_hash FROM sessions)
  AND owner NOT IN (?, ?)
`, DefaultLocalSessionID, legacyLocalSessionAlias); err != nil {
			return err
		}
		return nil
	})
	return deleted, err
}

func (s *Store) decodeSnapshotPayload(owner, key, raw string) ([]byte, error) {
	if strings.HasPrefix(raw, cipherV2Prefix) {
		plain, err := s.cipher.DecryptWithAAD(raw, snapshotAAD(owner, key))
		if err != nil {
			return nil, fmt.Errorf("decrypt snapshot: %w", err)
		}
		return plain, nil
	}
	// Smooth backward compatibility for legacy plaintext JSON snapshots.
	return []byte(raw), nil
}

// SaveSnapshot encrypts (with owner+key AAD) and stores an offline cache snapshot,
// enforcing a per-owner cap by evicting the oldest non-core snapshots.
func (s *Store) SaveSnapshot(ctx context.Context, owner, key string, value any) error {
	owner = normalizeOwner(owner)
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	enc, err := s.cipher.EncryptWithAAD(raw, snapshotAAD(owner, key))
	if err != nil {
		return err
	}

	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_json, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(owner, cache_key) DO UPDATE SET
	payload_json = excluded.payload_json,
	updated_at = excluded.updated_at
`, owner, key, enc, s.now().Unix()); err != nil {
			return err
		}

		limit := s.maxSnapshotsPerOwner
		if limit <= 0 {
			return nil
		}
		var count int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM snapshots WHERE owner = ?`, owner).Scan(&count); err != nil {
			return err
		}
		if count <= limit {
			return nil
		}
		excess := count - limit
		_, err := conn.ExecContext(ctx, `
DELETE FROM snapshots
WHERE owner = ? AND cache_key IN (
	SELECT cache_key FROM snapshots
	WHERE owner = ?
	  AND cache_key NOT IN ('profile', 'terms', 'academic_context', 'grade_summary', 'notices:page1', 'wifi_dashboard')
	  AND cache_key <> ?
	ORDER BY updated_at ASC, rowid ASC
	LIMIT ?
)
`, owner, owner, key, excess)
		return err
	})
}

// LoadSnapshot decodes a cached offline snapshot into dest. Returns found=false when absent.
// Transparently reads both encrypted v2 snapshots and legacy plaintext JSON snapshots.
func (s *Store) LoadSnapshot(ctx context.Context, owner, key string, dest any) (bool, time.Time, error) {
	owner = normalizeOwner(owner)
	var raw string
	var updatedAt int64
	err := s.readDB.QueryRowContext(ctx, `
SELECT payload_json, updated_at FROM snapshots WHERE owner = ? AND cache_key = ?
`, owner, key).Scan(&raw, &updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, time.Time{}, nil
	}
	if err != nil {
		return false, time.Time{}, err
	}
	plain, err := s.decodeSnapshotPayload(owner, key, raw)
	if err != nil {
		return false, time.Time{}, err
	}
	if err := json.Unmarshal(plain, dest); err != nil {
		return false, time.Time{}, err
	}
	return true, time.Unix(updatedAt, 0), nil
}

// DeleteSnapshot removes a single cached snapshot entry for owner+key.
func (s *Store) DeleteSnapshot(ctx context.Context, owner, key string) error {
	owner = normalizeOwner(owner)
	_, err := s.writeDB.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ? AND cache_key = ?`, owner, key)
	return err
}

// ClearSnapshots removes cached offline snapshots for one owner.
func (s *Store) ClearSnapshots(ctx context.Context, owner string) error {
	owner = normalizeOwner(owner)
	_, err := s.writeDB.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, owner)
	return err
}

// ClearAcademicSnapshots leaves the independently signed-in campus network intact.
func (s *Store) ClearAcademicSnapshots(ctx context.Context, owner string) error {
	owner = normalizeOwner(owner)
	_, err := s.writeDB.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ? AND cache_key <> 'wifi_dashboard'`, owner)
	return err
}

// SetPreference persists a lightweight UI preference (e.g. theme).
func (s *Store) SetPreference(ctx context.Context, key, value string) error {
	_, err := s.writeDB.ExecContext(ctx, `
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
	err := s.readDB.QueryRowContext(ctx, `SELECT pref_value FROM preferences WHERE pref_key = ?`, key).Scan(&val)
	if errors.Is(err, sql.ErrNoRows) {
		return defaultValue, nil
	}
	if err != nil {
		return defaultValue, err
	}
	return val, nil
}
