package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strings"
)

const (
	cipherV2Prefix = "v2:"
)

// CipherBox provides authenticated AES-256-GCM encryption for stored school cookies, credentials, and snapshots.
type CipherBox struct {
	aead cipher.AEAD
}

// ParseKey decodes a 32-byte encryption key from standard or URL-safe base64 (with or without padding).
func ParseKey(encoded string) ([]byte, error) {
	trimmed := strings.TrimSpace(encoded)
	if trimmed == "" {
		return nil, errors.New("encryption key is required")
	}
	decoders := []*base64.Encoding{
		base64.URLEncoding,
		base64.RawURLEncoding,
		base64.StdEncoding,
		base64.RawStdEncoding,
	}
	for _, dec := range decoders {
		if raw, err := dec.DecodeString(trimmed); err == nil && len(raw) == 32 {
			return raw, nil
		}
	}
	return nil, errors.New("encryption key must be 32 bytes encoded as base64")
}

// GenerateKey returns a cryptographically random 32-byte key encoded as URL-safe base64.
func GenerateKey() (string, error) {
	buf := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, buf); err != nil {
		return "", err
	}
	return base64.URLEncoding.EncodeToString(buf), nil
}

// NewCipherBox constructs a CipherBox from a raw 32-byte AES-256 key.
func NewCipherBox(key []byte) (*CipherBox, error) {
	if len(key) != 32 {
		return nil, fmt.Errorf("aes-256 key must be 32 bytes, got %d", len(key))
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &CipherBox{aead: aead}, nil
}

// Encrypt encrypts plaintext into legacy base64(nonce || ciphertext || tag) without AAD.
// Prefer EncryptWithAAD for row/column-bound storage.
func (c *CipherBox) Encrypt(plaintext []byte) (string, error) {
	return c.sealRaw(plaintext, nil)
}

// Decrypt decodes legacy base64 and decrypts AES-256-GCM ciphertext created by Encrypt.
func (c *CipherBox) Decrypt(encoded string) ([]byte, error) {
	if strings.HasPrefix(encoded, cipherV2Prefix) {
		return c.DecryptWithAAD(encoded, nil)
	}
	return c.openRaw(encoded, nil)
}

// EncryptWithAAD encrypts plaintext into "v2:" + base64(nonce || ciphertext || tag)
// authenticated with domain-separated additional data to prevent cross-row/cross-column substitution.
func (c *CipherBox) EncryptWithAAD(plaintext, aad []byte) (string, error) {
	sealed, err := c.sealRaw(plaintext, domainSeparateAAD(aad))
	if err != nil {
		return "", err
	}
	return cipherV2Prefix + sealed, nil
}

// DecryptWithAAD decrypts a v2 AAD-bound ciphertext strictly verifying aad.
// For smooth upgrades, legacy ciphertexts without the "v2:" prefix fall back to nil-AAD decryption;
// stripping "v2:" from a v2 ciphertext can never succeed because v2 AAD is domain-separated ("v2\x00" + aad).
func (c *CipherBox) DecryptWithAAD(encoded string, aad []byte) ([]byte, error) {
	if strings.HasPrefix(encoded, cipherV2Prefix) {
		return c.openRaw(strings.TrimPrefix(encoded, cipherV2Prefix), domainSeparateAAD(aad))
	}
	return c.openRaw(encoded, nil)
}

func domainSeparateAAD(aad []byte) []byte {
	out := make([]byte, 3+len(aad))
	out[0], out[1], out[2] = 'v', '2', 0
	copy(out[3:], aad)
	return out
}

func (c *CipherBox) sealRaw(plaintext, aad []byte) (string, error) {
	nonce := make([]byte, c.aead.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := c.aead.Seal(nonce, nonce, plaintext, aad)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func (c *CipherBox) openRaw(encoded string, aad []byte) ([]byte, error) {
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("decode ciphertext: %w", err)
	}
	ns := c.aead.NonceSize()
	if len(raw) < ns+c.aead.Overhead() {
		return nil, errors.New("ciphertext too short")
	}
	nonce, body := raw[:ns], raw[ns:]
	plaintext, err := c.aead.Open(nil, nonce, body, aad)
	if err != nil {
		return nil, fmt.Errorf("decrypt ciphertext: %w", err)
	}
	return plaintext, nil
}

// HashToken hashes a session token using SHA-256 so raw tokens are never persisted in SQLite.
func HashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// RandomToken generates a 32-byte URL-safe random token.
func RandomToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
