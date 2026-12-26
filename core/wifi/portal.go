package wifi

import (
	"context"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

const DefaultPortalURL = "http://202.204.48.66/"

var (
	portalUIDRe  = regexp.MustCompile(`\buid\s*=\s*'([^']*)'`)
	portalFeeRe  = regexp.MustCompile(`\bfee\s*=\s*'([^']*)'`)
	portalFlowRe = regexp.MustCompile(`\bflow\s*=\s*'([^']*)'`)
	portalTimeRe = regexp.MustCompile(`\btime\s*=\s*'([^']*)'`)
	portalV6DFRe = regexp.MustCompile(`\bv6df\s*=\s*([0-9]+)`)
	portalV4IPRe = regexp.MustCompile(`\bv4ip\s*=\s*'([^']*)'`)
	portalLIPRe  = regexp.MustCompile(`\blip\s*=\s*'([^']*)'`)
	portalV6IPRe = regexp.MustCompile(`\bv6ip\s*=\s*'([^']*)'`)
)

// FetchPortalStatus probes the on-campus Dr.COM gateway (202.204.48.66) without requiring a password.
// Redirects are explicitly blocked so third-party captive portals cannot spoof campus gateway reachability.
func (c *Client) FetchPortalStatus(ctx context.Context) *domain.WifiPortalStatus {
	portalURL := strings.TrimSpace(c.PortalURL)
	if portalURL == "" {
		portalURL = DefaultPortalURL
	}
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	hc := *c.HTTPClient
	if hc.Timeout == 0 || hc.Timeout > 4*time.Second {
		hc.Timeout = 3 * time.Second
	}
	hc.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, portalURL, nil)
	if err != nil {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	resp, err := hc.Do(req)
	if err != nil {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	defer drainAndClose(resp.Body)
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
	if err != nil {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	return ParsePortalStatus(string(body))
}

// ParsePortalStatus extracts real-time account, balance, IPv4/IPv6 flow, and IP addresses from the Dr.COM gateway HTML.
// Non-Dr.COM HTML (e.g. hotel/cafe Wi-Fi splash pages) is rejected with Reachable=false.
func ParsePortalStatus(htmlStr string) *domain.WifiPortalStatus {
	if !isDrComPortalHTML(htmlStr) {
		return &domain.WifiPortalStatus{Reachable: false}
	}
	st := &domain.WifiPortalStatus{Reachable: true}
	uid := firstPortalMatch(portalUIDRe, htmlStr)
	if uid == "" {
		return st
	}
	st.Authenticated = true
	st.Account = uid

	if rawFee := firstPortalMatch(portalFeeRe, htmlStr); rawFee != "" {
		if v, err := strconv.ParseFloat(rawFee, 64); err == nil {
			st.BalanceYuan = round2(v / 10000.0)
		}
	}
	if rawFlow := firstPortalMatch(portalFlowRe, htmlStr); rawFlow != "" {
		if v, err := strconv.ParseFloat(rawFlow, 64); err == nil {
			st.FlowV4MB = round2(v / 1024.0)
		}
	}
	if rawV6 := firstPortalMatch(portalV6DFRe, htmlStr); rawV6 != "" {
		if v, err := strconv.ParseFloat(rawV6, 64); err == nil {
			// Dr.COM gateway records IPv6 flow in 256-byte units (4096 units = 1 MB).
			st.FlowV6MB = round2(v / 4096.0)
		}
	}
	if rawTime := firstPortalMatch(portalTimeRe, htmlStr); rawTime != "" {
		if v, err := strconv.Atoi(rawTime); err == nil {
			st.TimeMinutes = v
		}
	}
	st.IPv4 = firstPortalMatch(portalV4IPRe, htmlStr)
	if st.IPv4 == "" || st.IPv4 == "000.000.000.000." {
		st.IPv4 = firstPortalMatch(portalLIPRe, htmlStr)
	}
	v6 := firstPortalMatch(portalV6IPRe, htmlStr)
	if v6 != "" && !strings.HasPrefix(v6, "0000:0000:") {
		st.IPv6 = v6
	}
	return st
}

func isDrComPortalHTML(htmlStr string) bool {
	if portalUIDRe.MatchString(htmlStr) ||
		portalFeeRe.MatchString(htmlStr) ||
		portalFlowRe.MatchString(htmlStr) ||
		portalTimeRe.MatchString(htmlStr) ||
		portalV4IPRe.MatchString(htmlStr) ||
		portalLIPRe.MatchString(htmlStr) ||
		portalV6IPRe.MatchString(htmlStr) ||
		portalV6DFRe.MatchString(htmlStr) {
		return true
	}
	lower := strings.ToLower(htmlStr)
	return strings.Contains(lower, "dr.com") ||
		strings.Contains(lower, "drcom") ||
		strings.Contains(lower, "eportal") ||
		strings.Contains(lower, "v46ip") ||
		strings.Contains(lower, "ddddd")
}

func firstPortalMatch(re *regexp.Regexp, text string) string {
	m := re.FindStringSubmatch(text)
	if len(m) < 2 {
		return ""
	}
	return strings.TrimSpace(m[1])
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
