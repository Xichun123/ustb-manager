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

// CipherBox provides authenticated AES-256-GCM encryption for stored school cookies and credentials.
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

// Encrypt encrypts plaintext into base64(nonce || ciphertext || tag).
func (c *CipherBox) Encrypt(plaintext []byte) (string, error) {
	nonce := make([]byte, c.aead.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := c.aead.Seal(nonce, nonce, plaintext, nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

// Decrypt decodes base64 and decrypts AES-256-GCM ciphertext.
func (c *CipherBox) Decrypt(encoded string) ([]byte, error) {
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("decode ciphertext: %w", err)
	}
	ns := c.aead.NonceSize()
	if len(raw) < ns+c.aead.Overhead() {
		return nil, errors.New("ciphertext too short")
	}
	nonce, body := raw[:ns], raw[ns:]
	plaintext, err := c.aead.Open(nil, nonce, body, nil)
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
