package byyt

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
)

var (
	secretKey = []byte("1234567890123456")
	secretIV  = []byte("1234567890123456")
)

// Encrypt encrypts plaintext using AES-128-CBC with zero padding and returns Base64.
func Encrypt(plaintext string) (string, error) {
	if plaintext == "" {
		plaintext = "{}"
	}
	raw := []byte(plaintext)
	if rem := len(raw) % aes.BlockSize; rem != 0 {
		raw = append(raw, make([]byte, aes.BlockSize-rem)...)
	}
	block, err := aes.NewCipher(secretKey)
	if err != nil {
		return "", err
	}
	ciphertext := make([]byte, len(raw))
	cipher.NewCBCEncrypter(block, secretIV).CryptBlocks(ciphertext, raw)
	return base64.StdEncoding.EncodeToString(ciphertext), nil
}
