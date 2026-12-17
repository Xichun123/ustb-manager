package wifi

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"strings"
)

const (
	WebVPNHost       = "elib.ustb.edu.cn"
	WebVPNCookieName = "wengine_vpn_ticketelib_ustb_edu_cn"
	DirectSelfHost   = "zifuwu.ustb.edu.cn"
)

var (
	webVPNKey = []byte("wrdvpnisthebest!")
	webVPNIV  = []byte("wrdvpnisthebest!")
)

// EncryptHost encrypts a target hostname using USTB's AES-128-CFB WebVPN scheme.
func EncryptHost(host string) string {
	padded := padRightZeroASCII(host, 16)
	block, err := aes.NewCipher(webVPNKey)
	if err != nil {
		return ""
	}
	raw := []byte(padded)
	out := make([]byte, len(raw))
	cipher.NewCFBEncrypter(block, webVPNIV).XORKeyStream(out, raw)
	return hex.EncodeToString(webVPNIV) + hex.EncodeToString(out)[:len(host)*2]
}

// ConvertToWebVPN converts a campus URL into its off-campus HTTPS WebVPN equivalent.
func ConvertToWebVPN(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	proto := "http"
	for _, candidate := range []string{"https", "http", "ftp"} {
		prefix := candidate + "://"
		if strings.HasPrefix(strings.ToLower(trimmed), prefix) {
			proto = candidate
			trimmed = trimmed[len(prefix):]
			break
		}
	}

	var hostPort, path string
	if idx := strings.Index(trimmed, "/"); idx >= 0 {
		hostPort = trimmed[:idx]
		path = trimmed[idx:]
	} else {
		hostPort = trimmed
	}

	host := hostPort
	port := ""
	if idx := strings.Index(hostPort, ":"); idx >= 0 {
		host = hostPort[:idx]
		port = hostPort[idx+1:]
	}

	encHost := EncryptHost(host)
	if port != "" {
		return "https://" + WebVPNHost + "/" + proto + "-" + port + "/" + encHost + path
	}
	return "https://" + WebVPNHost + "/" + proto + "/" + encHost + path
}

func padRightZeroASCII(s string, block int) string {
	rem := len(s) % block
	if rem == 0 {
		return s
	}
	return s + strings.Repeat("0", block-rem)
}
