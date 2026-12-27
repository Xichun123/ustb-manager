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
	// DefaultLocalSessionID is the single owner key used by the local direct-connect clients.
	DefaultLocalSessionID       = "local-default"
	schemaVersion               = 2
	defaultMaxSnapshotsPerOwner = 64
	defaultReadPoolMaxConns     = 4
)

// The local database only holds re-loginable sessions and rebuildable offline caches,
// so an outdated or unknown layout is recreated instead of migrated.
const schemaDDL = `
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS snapshots;
DROP TABLE IF EXISTS preferences;

CREATE TABLE sessions (
	token_hash TEXT PRIMARY KEY,
	payload_enc TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	last_seen_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE snapshots (
	owner TEXT NOT NULL,
	cache_key TEXT NOT NULL,
	payload_enc TEXT NOT NULL,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (owner, cache_key)
);
CREATE INDEX idx_snapshots_owner_updated ON snapshots(owner, updated_at);

CREATE TABLE preferences (
	pref_key TEXT PRIMARY KEY,
	pref_value TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
`

// StoredSession holds decrypted school session credentials in memory.
type StoredSession struct {
	TokenHash       string            `json:"-"`
	StudentID       string            `json:"studentId,omitempty"`
	StudentName     string            `json:"studentName,omitempty"`
	ByytCookies     map[string]string `json:"byytCookies,omitempty"`
	WifiCookie      string            `json:"wifiCookie,omitempty"`
	WifiMode        string            `json:"wifiMode,omitempty"`
	WifiAccount     string            `json:"wifiAccount,omitempty"`
	WifiPasswordMD5 string            `json:"wifiPasswordMd5,omitempty"`
	WifiPassword    string            `json:"wifiPassword,omitempty"`
	CreatedAt       time.Time         `json:"-"`
	LastSeenAt      time.Time         `json:"-"`
	ExpiresAt       time.Time         `json:"-"`
}

// Store is the unified pure-Go SQLite persistence layer shared by desktop, Android, and web server.
type Store struct {
	writeDB              *sql.DB
	readDB               *sql.DB
	cipher               *CipherBox
	now                  func() time.Time
	maxSnapshotsPerOwner int
	pinnedSnapshotKeys   []string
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
	if err := s.ensureSchema(); err != nil {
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

// PinSnapshotKeys marks cache keys that per-owner eviction must never remove.
// Call it once during startup before the store is shared.
func (s *Store) PinSnapshotKeys(keys ...string) {
	s.pinnedSnapshotKeys = append([]string(nil), keys...)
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

func (s *Store) ensureSchema() error {
	ctx := context.Background()
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var version int
		if err := conn.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
			return fmt.Errorf("read schema version: %w", err)
		}
		if version == schemaVersion {
			return nil
		}
		if _, err := conn.ExecContext(ctx, schemaDDL); err != nil {
			return fmt.Errorf("create schema: %w", err)
		}
		if _, err := conn.ExecContext(ctx, fmt.Sprintf("PRAGMA user_version = %d", schemaVersion)); err != nil {
			return fmt.Errorf("set schema version: %w", err)
		}
		return nil
	})
}

type rowScanner interface {
	Scan(dest ...any) error
}

const selectSessionSQL = `SELECT payload_enc, created_at, last_seen_at, expires_at FROM sessions WHERE token_hash = ?`

// scanSession decodes one sessions row. It returns (nil, false, nil) when the row is absent
// and (nil, true, nil) when the row exists but has expired.
func (s *Store) scanSession(row rowScanner, tokenHash string) (sess *StoredSession, expired bool, err error) {
	var (
		payloadEnc                      string
		createdAt, lastSeenAt, expireAt int64
	)
	if err := row.Scan(&payloadEnc, &createdAt, &lastSeenAt, &expireAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, false, nil
		}
		return nil, false, err
	}
	if s.now().Unix() > expireAt {
		return nil, true, nil
	}
	raw, err := s.cipher.Decrypt(payloadEnc, sessionAAD(tokenHash))
	if err != nil {
		return nil, false, fmt.Errorf("decrypt session: %w", err)
	}
	out := &StoredSession{}
	if err := json.Unmarshal(raw, out); err != nil {
		return nil, false, fmt.Errorf("decode session: %w", err)
	}
	out.TokenHash = tokenHash
	out.CreatedAt = time.Unix(createdAt, 0)
	out.LastSeenAt = time.Unix(lastSeenAt, 0)
	out.ExpiresAt = time.Unix(expireAt, 0)
	return out, false, nil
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
	raw, err := json.Marshal(sess)
	if err != nil {
		return err
	}
	enc, err := s.cipher.Encrypt(raw, sessionAAD(sess.TokenHash))
	if err != nil {
		return err
	}
	_, err = conn.ExecContext(ctx, `
INSERT INTO sessions (token_hash, payload_enc, created_at, last_seen_at, expires_at)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(token_hash) DO UPDATE SET
	payload_enc = excluded.payload_enc,
	last_seen_at = excluded.last_seen_at,
	expires_at = excluded.expires_at
`, sess.TokenHash, enc, sess.CreatedAt.Unix(), sess.LastSeenAt.Unix(), sess.ExpiresAt.Unix())
	return err
}

func deleteOwnerConn(ctx context.Context, conn *sql.Conn, key string) error {
	if _, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, key); err != nil {
		return err
	}
	_, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, key)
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
// Expired sessions are removed together with their snapshots.
func (s *Store) LoadSession(ctx context.Context, tokenHash string) (*StoredSession, error) {
	if tokenHash == "" {
		return nil, nil
	}
	sess, expired, err := s.scanSession(s.readDB.QueryRowContext(ctx, selectSessionSQL, tokenHash), tokenHash)
	if expired {
		_ = s.DeleteSessionWithSnapshots(ctx, tokenHash)
	}
	return sess, err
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
		cur, expired, err := s.scanSession(conn.QueryRowContext(ctx, selectSessionSQL, key), key)
		if err != nil {
			return err
		}
		if expired {
			if err := deleteOwnerConn(ctx, conn, key); err != nil {
				return err
			}
		}
		next, err := mutate(cur)
		if err != nil {
			return err
		}
		if next == nil {
			return deleteOwnerConn(ctx, conn, key)
		}
		next.TokenHash = key
		if next.CreatedAt.IsZero() && cur != nil {
			next.CreatedAt = cur.CreatedAt
		}
		return s.saveSessionConn(ctx, conn, next)
	})
}

// DeleteSessionWithSnapshots atomically removes a session and all of its cached snapshots.
func (s *Store) DeleteSessionWithSnapshots(ctx context.Context, key string) error {
	if key == "" {
		return nil
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		return deleteOwnerConn(ctx, conn, key)
	})
}

// RotateSessionKey atomically moves a session and all of its snapshots from oldKey to newKey,
// re-encrypting both the session payload and every snapshot with AAD bound to newKey.
func (s *Store) RotateSessionKey(ctx context.Context, oldKey, newKey string) error {
	if oldKey == "" || newKey == "" {
		return errors.New("oldKey and newKey are required")
	}
	if oldKey == newKey {
		return nil
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		sess, expired, err := s.scanSession(conn.QueryRowContext(ctx, selectSessionSQL, oldKey), oldKey)
		if err != nil {
			return err
		}
		if expired {
			return deleteOwnerConn(ctx, conn, oldKey)
		}
		if sess != nil {
			sess.TokenHash = newKey
			sess.LastSeenAt = s.now()
			if err := s.saveSessionConn(ctx, conn, sess); err != nil {
				return err
			}
		}

		type snapRow struct {
			key       string
			payload   string
			updatedAt int64
		}
		rows, err := conn.QueryContext(ctx, `SELECT cache_key, payload_enc, updated_at FROM snapshots WHERE owner = ?`, oldKey)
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
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}

		if err := deleteOwnerConn(ctx, conn, oldKey); err != nil {
			return err
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ?`, newKey); err != nil {
			return err
		}
		for _, sr := range snaps {
			plain, err := s.cipher.Decrypt(sr.payload, snapshotAAD(oldKey, sr.key))
			if err != nil {
				return fmt.Errorf("decrypt snapshot: %w", err)
			}
			reEnc, err := s.cipher.Encrypt(plain, snapshotAAD(newKey, sr.key))
			if err != nil {
				return err
			}
			if _, err := conn.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_enc, updated_at) VALUES (?, ?, ?, ?)
`, newKey, sr.key, reEnc, sr.updatedAt); err != nil {
				return err
			}
		}
		return nil
	})
}

// PurgeExpiredSessions atomically deletes all expired sessions, their snapshots,
// and any orphaned snapshots lacking an active session (while preserving the local single-user owner).
func (s *Store) PurgeExpiredSessions(ctx context.Context) (int64, error) {
	var deleted int64
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at < ?`, s.now().Unix())
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err == nil {
			deleted = n
		}
		_, err = conn.ExecContext(ctx, `
DELETE FROM snapshots
WHERE owner <> ? AND owner NOT IN (SELECT token_hash FROM sessions)
`, DefaultLocalSessionID)
		return err
	})
	return deleted, err
}

// SaveSnapshot encrypts (with owner+key AAD) and stores an offline cache snapshot,
// enforcing a per-owner cap by evicting the oldest non-pinned snapshots.
func (s *Store) SaveSnapshot(ctx context.Context, owner, key string, value any) error {
	owner = normalizeOwner(owner)
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	enc, err := s.cipher.Encrypt(raw, snapshotAAD(owner, key))
	if err != nil {
		return err
	}

	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx, `
INSERT INTO snapshots (owner, cache_key, payload_enc, updated_at)
VALUES (?, ?, ?, ?)
ON CONFLICT(owner, cache_key) DO UPDATE SET
	payload_enc = excluded.payload_enc,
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
		protected := append([]string{key}, s.pinnedSnapshotKeys...)
		args := []any{owner, owner}
		for _, k := range protected {
			args = append(args, k)
		}
		args = append(args, count-limit)
		_, err := conn.ExecContext(ctx, `
DELETE FROM snapshots
WHERE owner = ? AND cache_key IN (
	SELECT cache_key FROM snapshots
	WHERE owner = ? AND cache_key NOT IN (`+placeholders(len(protected))+`)
	ORDER BY updated_at ASC, rowid ASC
	LIMIT ?
)
`, args...)
		return err
	})
}

func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

// LoadSnapshot decodes a cached offline snapshot into dest. Returns found=false when absent.
func (s *Store) LoadSnapshot(ctx context.Context, owner, key string, dest any) (bool, time.Time, error) {
	owner = normalizeOwner(owner)
	var raw string
	var updatedAt int64
	err := s.readDB.QueryRowContext(ctx, `
SELECT payload_enc, updated_at FROM snapshots WHERE owner = ? AND cache_key = ?
`, owner, key).Scan(&raw, &updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, time.Time{}, nil
	}
	if err != nil {
		return false, time.Time{}, err
	}
	plain, err := s.cipher.Decrypt(raw, snapshotAAD(owner, key))
	if err != nil {
		return false, time.Time{}, fmt.Errorf("decrypt snapshot: %w", err)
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

// ClearAcademicSnapshots removes every snapshot of owner except keepKey
// (the independently signed-in campus network cache).
func (s *Store) ClearAcademicSnapshots(ctx context.Context, owner, keepKey string) error {
	owner = normalizeOwner(owner)
	_, err := s.writeDB.ExecContext(ctx, `DELETE FROM snapshots WHERE owner = ? AND cache_key <> ?`, owner, keepKey)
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
