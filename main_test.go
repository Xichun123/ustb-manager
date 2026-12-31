package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

type fakeSecretStore struct {
	getVal []byte
	getErr error
	setErr error
	setHit int
}

func (f *fakeSecretStore) Get(string) ([]byte, error) {
	return f.getVal, f.getErr
}

func (f *fakeSecretStore) Set(_ string, v []byte) error {
	f.setHit++
	if f.setErr != nil {
		return f.setErr
	}
	f.getVal = append([]byte(nil), v...)
	f.getErr = nil
	return nil
}

func TestLoadOrCreateLocalMasterKeyRejectsRotationWhenDBExists(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "ustb.db")
	if err := os.WriteFile(dbPath, []byte("existing-sqlite-bytes"), 0o600); err != nil {
		t.Fatal(err)
	}

	// Case 1: Keychain temporarily locked/unavailable while DB already exists.
	lockedStore := &fakeSecretStore{getErr: errors.New("keychain locked")}
	if _, err := loadOrCreateLocalMasterKeyWithStore(dir, false, lockedStore); err == nil || !strings.Contains(err.Error(), "已中止启动") {
		t.Fatalf("expected startup abort when keychain locked with existing DB, got %v", err)
	}
	if lockedStore.setHit != 0 {
		t.Fatalf("must not write replacement key to keychain when DB exists")
	}
	if _, statErr := os.Stat(filepath.Join(dir, ".master.key")); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("must not create fallback .master.key when DB already exists")
	}

	// Case 2: Secret missing while DB already exists (isolated mode).
	if _, err := loadOrCreateLocalMasterKeyWithStore(dir, true, nil); err == nil || !strings.Contains(err.Error(), "未找到对应加密密钥") {
		t.Fatalf("expected startup abort when key missing with existing DB, got %v", err)
	}
}

func TestLoadOrCreateLocalMasterKeyAtomicWriteAndCorruptReject(t *testing.T) {
	dir := t.TempDir()

	// First run in isolated mode writes .master.key atomically with 0600 permissions.
	key1, err := loadOrCreateLocalMasterKeyWithStore(dir, true, &fakeSecretStore{getErr: mygo.ErrSecretNotFound})
	if err != nil || len(key1) != 32 {
		t.Fatalf("first run key creation failed: len=%d err=%v", len(key1), err)
	}
	keyPath := filepath.Join(dir, ".master.key")
	info, err := os.Stat(keyPath)
	if err != nil {
		t.Fatalf("stat .master.key: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("expected .master.key permissions 0600, got %o", perm)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, ent := range entries {
		if strings.Contains(ent.Name(), ".tmp-") {
			t.Fatalf("leftover temp file after atomic write: %s", ent.Name())
		}
	}

	// Reloading returns the exact same key.
	key2, err := loadOrCreateLocalMasterKeyWithStore(dir, true, nil)
	if err != nil || !bytes.Equal(key1, key2) {
		t.Fatalf("reloaded key mismatch: err=%v", err)
	}

	// Corrupt .master.key must be rejected instead of silently overwritten.
	if err := os.WriteFile(keyPath, []byte("not-valid-base64-key"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadOrCreateLocalMasterKeyWithStore(dir, true, nil); err == nil || !strings.Contains(err.Error(), "已损坏") {
		t.Fatalf("expected corrupt key file error, got %v", err)
	}
}

func TestLoadOrCreateLocalMasterKeyStrictSecretsFallback(t *testing.T) {
	// 1. Keychain write error on a supported platform must fail instead of falling back to plaintext disk key.
	dirFail := t.TempDir()
	failStore := &fakeSecretStore{getErr: mygo.ErrSecretNotFound, setErr: errors.New("keychain denied")}
	if _, err := loadOrCreateLocalMasterKeyWithStore(dirFail, false, failStore); err == nil || !strings.Contains(err.Error(), "已中止启动") {
		t.Fatalf("expected abort on keychain write failure, got %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(dirFail, ".master.key")); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("must not write .master.key when keychain is supported but failed")
	}

	// 2. ErrUnsupported (e.g. headless Linux without libsecret) falls back cleanly to 0600 .master.key.
	dirUnsupported := t.TempDir()
	unsupportedStore := &fakeSecretStore{getErr: errors.ErrUnsupported, setErr: errors.ErrUnsupported}
	key1, err := loadOrCreateLocalMasterKeyWithStore(dirUnsupported, false, unsupportedStore)
	if err != nil || len(key1) != 32 {
		t.Fatalf("expected .master.key fallback on ErrUnsupported, got len=%d err=%v", len(key1), err)
	}
	key2, err := loadOrCreateLocalMasterKeyWithStore(dirUnsupported, false, unsupportedStore)
	if err != nil || !bytes.Equal(key1, key2) {
		t.Fatalf("expected stable reloaded key on ErrUnsupported, got err=%v", err)
	}

	// 3. Native Secrets store happy path writes directly to keychain without creating .master.key.
	dirNative := t.TempDir()
	nativeStore := &fakeSecretStore{getErr: mygo.ErrSecretNotFound}
	keyN1, err := loadOrCreateLocalMasterKeyWithStore(dirNative, false, nativeStore)
	if err != nil || len(keyN1) != 32 || nativeStore.setHit != 1 {
		t.Fatalf("native secrets create failed: len=%d setHit=%d err=%v", len(keyN1), nativeStore.setHit, err)
	}
	if _, statErr := os.Stat(filepath.Join(dirNative, ".master.key")); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("must not create .master.key when native secrets succeeded")
	}
	keyN2, err := loadOrCreateLocalMasterKeyWithStore(dirNative, false, nativeStore)
	if err != nil || !bytes.Equal(keyN1, keyN2) {
		t.Fatalf("native secrets reload mismatch: err=%v", err)
	}
}

func TestParseLaunchOverridesAndNativePathIsolation(t *testing.T) {
	t.Setenv("USTB_WIFI_WEBVPN_URL", "https://env-webvpn.local")
	ovEnv := parseLaunchOverrides(nil)
	if ovEnv.wifiWebVPNURL != "https://env-webvpn.local" {
		t.Fatalf("expected env USTB_WIFI_WEBVPN_URL, got %q", ovEnv.wifiWebVPNURL)
	}

	ovFlag := parseLaunchOverrides([]string{
		"--data-dir=/tmp/custom-ustb",
		"--byyt-url=http://127.0.0.1:1001",
		"--sso-url=http://127.0.0.1:1002",
		"--sis-url=http://127.0.0.1:1003",
		"--wifi-direct-url=http://127.0.0.1:1004",
		"--wifi-webvpn-url=http://127.0.0.1:1005",
		"--wifi-portal-url=http://127.0.0.1:1006",
	})
	if ovFlag.dataDir != "/tmp/custom-ustb" || ovFlag.wifiWebVPNURL != "http://127.0.0.1:1005" || ovFlag.wifiPortalURL != "http://127.0.0.1:1006" {
		t.Fatalf("unexpected parsed overrides: %+v", ovFlag)
	}

	isolatedDir := t.TempDir()
	mygo.App.SetPath(mygo.PathUserData, isolatedDir)
	t.Cleanup(func() { mygo.App.SetPath(mygo.PathUserData, "") })

	gotDir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil || gotDir != isolatedDir {
		t.Fatalf("native App.Path(PathUserData) override mismatch: dir=%q err=%v", gotDir, err)
	}
}
