package wifi

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"net/url"
	"strconv"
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
	if host == "" {
		return ""
	}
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
// Returns an empty string when rawURL has an unsupported scheme, userinfo, invalid port, or missing host.
func ConvertToWebVPN(rawURL string) string {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return ""
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return ""
	}
	proto := strings.ToLower(u.Scheme)
	switch proto {
	case "http", "https", "ftp":
	default:
		return ""
	}
	if u.User != nil || u.Host == "" {
		return ""
	}
	host := u.Hostname()
	if host == "" {
		return ""
	}
	port := u.Port()
	if port != "" {
		p, err := strconv.Atoi(port)
		if err != nil || p < 1 || p > 65535 {
			return ""
		}
	}

	encHost := EncryptHost(host)
	if encHost == "" {
		return ""
	}

	var b strings.Builder
	b.WriteString("https://")
	b.WriteString(WebVPNHost)
	b.WriteByte('/')
	b.WriteString(proto)
	if port != "" {
		b.WriteByte('-')
		b.WriteString(port)
	}
	b.WriteByte('/')
	b.WriteString(encHost)
	if escapedPath := u.EscapedPath(); escapedPath != "" {
		b.WriteString(escapedPath)
	}
	if u.RawQuery != "" {
		b.WriteByte('?')
		b.WriteString(u.RawQuery)
	}
	if u.Fragment != "" {
		b.WriteByte('#')
		b.WriteString(u.Fragment)
	}
	return b.String()
}

func padRightZeroASCII(s string, block int) string {
	rem := len(s) % block
	if rem == 0 {
		return s
	}
	return s + strings.Repeat("0", block-rem)
}
