package main

import (
	"container/list"
	"context"
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultAuthRatePerMin = 20.0
	defaultAuthBurst      = 10
	defaultAPIRatePerMin  = 240.0
	defaultAPIBurst       = 60
	maxRateLimitBuckets   = 16384
	rateBucketIdleTTL     = 15 * time.Minute
	rateCleanupInterval   = 5 * time.Minute
)

type rateLimitSpec struct {
	RatePerMinute float64
	Burst         int
}

func (s rateLimitSpec) enabled() bool {
	return s.RatePerMinute > 0 && s.Burst > 0
}

type trustedProxies struct {
	prefixes []netip.Prefix
}

func parseTrustedProxies(raw string) *trustedProxies {
	tp := &trustedProxies{}
	for _, part := range strings.Split(raw, ",") {
		item := strings.TrimSpace(part)
		if item == "" {
			continue
		}
		if strings.Contains(item, "/") {
			if p, err := netip.ParsePrefix(item); err == nil {
				tp.prefixes = append(tp.prefixes, p.Masked())
			}
			continue
		}
		if addr, err := netip.ParseAddr(item); err == nil {
			addr = addr.Unmap()
			tp.prefixes = append(tp.prefixes, netip.PrefixFrom(addr, addr.BitLen()))
		}
	}
	return tp
}

func (tp *trustedProxies) contains(addr netip.Addr) bool {
	if tp == nil || len(tp.prefixes) == 0 || !addr.IsValid() {
		return false
	}
	addr = addr.Unmap()
	for _, p := range tp.prefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

func parseRemoteIP(remoteAddr string) (netip.Addr, bool) {
	raw := strings.TrimSpace(remoteAddr)
	if raw == "" {
		return netip.Addr{}, false
	}
	if host, _, err := net.SplitHostPort(raw); err == nil {
		raw = host
	}
	addr, err := netip.ParseAddr(strings.Trim(raw, "[]"))
	if err != nil {
		return netip.Addr{}, false
	}
	return addr.Unmap(), true
}

// clientIP resolves the caller's IP address, only honoring X-Forwarded-For / X-Real-IP
// when the direct peer RemoteAddr belongs to a configured trusted proxy CIDR/IP.
// When walking X-Forwarded-For, it scans right-to-left to pick the rightmost untrusted hop.
func (tp *trustedProxies) clientIP(r *http.Request) string {
	remoteIP, ok := parseRemoteIP(r.RemoteAddr)
	if !ok {
		return strings.TrimSpace(r.RemoteAddr)
	}
	if !tp.contains(remoteIP) {
		return remoteIP.String()
	}

	if xffValues := r.Header.Values("X-Forwarded-For"); len(xffValues) > 0 {
		xff := strings.Join(xffValues, ",")
		parts := strings.Split(xff, ",")
		for i := len(parts) - 1; i >= 0; i-- {
			candidate := strings.TrimSpace(parts[i])
			if candidate == "" {
				continue
			}
			addr, err := netip.ParseAddr(strings.Trim(candidate, "[]"))
			if err != nil {
				continue
			}
			addr = addr.Unmap()
			if !tp.contains(addr) {
				return addr.String()
			}
		}
	}

	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		if addr, err := netip.ParseAddr(strings.Trim(xri, "[]")); err == nil {
			return addr.Unmap().String()
		}
	}

	return remoteIP.String()
}

type tokenBucket struct {
	ip       string
	tokens   float64
	lastSeen time.Time
	elem     *list.Element
}

type ipRateLimiter struct {
	spec       rateLimitSpec
	now        func() time.Time
	maxBuckets int
	mu         sync.Mutex
	order      *list.List
	buckets    map[string]*tokenBucket
}

func newIPRateLimiter(spec rateLimitSpec, nowFn func() time.Time) *ipRateLimiter {
	if nowFn == nil {
		nowFn = time.Now
	}
	return &ipRateLimiter{
		spec:       spec,
		now:        nowFn,
		maxBuckets: maxRateLimitBuckets,
		order:      list.New(),
		buckets:    make(map[string]*tokenBucket),
	}
}

func (l *ipRateLimiter) limit() int {
	if l.maxBuckets > 0 {
		return l.maxBuckets
	}
	return maxRateLimitBuckets
}

func (l *ipRateLimiter) allow(ip string) (bool, time.Duration) {
	if l == nil || !l.spec.enabled() {
		return true, 0
	}
	now := l.now()
	ratePerSec := l.spec.RatePerMinute / 60.0
	maxTokens := float64(l.spec.Burst)

	l.mu.Lock()
	defer l.mu.Unlock()

	b, ok := l.buckets[ip]
	if !ok {
		if len(l.buckets) >= l.limit() {
			l.evictLocked(now)
		}
		b = &tokenBucket{
			ip:       ip,
			tokens:   maxTokens,
			lastSeen: now,
		}
		b.elem = l.order.PushFront(b)
		l.buckets[ip] = b
	} else {
		elapsed := now.Sub(b.lastSeen).Seconds()
		if elapsed > 0 {
			b.tokens = math.Min(maxTokens, b.tokens+elapsed*ratePerSec)
			b.lastSeen = now
		}
		l.order.MoveToFront(b.elem)
	}

	if b.tokens >= 1.0 {
		b.tokens -= 1.0
		return true, 0
	}
	deficit := 1.0 - b.tokens
	waitSec := math.Ceil(deficit / ratePerSec)
	if waitSec < 1 {
		waitSec = 1
	}
	return false, time.Duration(waitSec) * time.Second
}

func (l *ipRateLimiter) purgeIdle(now time.Time) {
	if l == nil {
		return
	}
	l.mu.Lock()
	l.purgeIdleLocked(now.Add(-rateBucketIdleTTL))
	l.mu.Unlock()
}

func (l *ipRateLimiter) purgeIdleLocked(cutoff time.Time) {
	for el := l.order.Back(); el != nil; {
		prev := el.Prev()
		b := el.Value.(*tokenBucket)
		if !b.lastSeen.Before(cutoff) {
			break
		}
		l.order.Remove(el)
		delete(l.buckets, b.ip)
		el = prev
	}
}

func (l *ipRateLimiter) evictLocked(now time.Time) {
	l.purgeIdleLocked(now.Add(-rateBucketIdleTTL))
	limit := l.limit()
	if len(l.buckets) < limit {
		return
	}
	// Evict oldest ~10% buckets in O(k) from the LRU tail to stay strictly bounded under random-IP floods.
	target := limit / 10
	if target < 1 {
		target = 1
	}
	for i := 0; i < target && l.order.Len() > 0; i++ {
		oldest := l.order.Back()
		b := oldest.Value.(*tokenBucket)
		l.order.Remove(oldest)
		delete(l.buckets, b.ip)
	}
}

type apiRateLimiter struct {
	proxies     *trustedProxies
	authLimiter *ipRateLimiter
	apiLimiter  *ipRateLimiter
	now         func() time.Time

	cleanupMu     sync.Mutex
	cleanupCancel context.CancelFunc
	cleanupDone   chan struct{}
}

func newAPIRateLimiter(proxies *trustedProxies, authSpec, apiSpec rateLimitSpec, nowFn func() time.Time) *apiRateLimiter {
	if nowFn == nil {
		nowFn = time.Now
	}
	return &apiRateLimiter{
		proxies:     proxies,
		authLimiter: newIPRateLimiter(authSpec, nowFn),
		apiLimiter:  newIPRateLimiter(apiSpec, nowFn),
		now:         nowFn,
	}
}

func (a *apiRateLimiter) StartCleanup(ctx context.Context) {
	if a == nil {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	a.cleanupMu.Lock()
	if a.cleanupCancel != nil {
		a.cleanupMu.Unlock()
		return
	}
	runCtx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	a.cleanupCancel = cancel
	a.cleanupDone = done
	a.cleanupMu.Unlock()

	go func() {
		defer close(done)
		ticker := time.NewTicker(rateCleanupInterval)
		defer ticker.Stop()
		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				now := a.now()
				a.authLimiter.purgeIdle(now)
				a.apiLimiter.purgeIdle(now)
			}
		}
	}()
}

func (a *apiRateLimiter) Close() {
	if a == nil {
		return
	}
	a.cleanupMu.Lock()
	cancel := a.cleanupCancel
	done := a.cleanupDone
	a.cleanupCancel = nil
	a.cleanupDone = nil
	a.cleanupMu.Unlock()

	if cancel != nil {
		cancel()
	}
	if done != nil {
		<-done
	}
}

func isStrictAuthPath(p string) bool {
	switch p {
	case "/api/auth/qr/start",
		"/api/auth/sms/start",
		"/api/auth/sms/send",
		"/api/auth/sms/verify",
		"/api/auth/cookie",
		"/api/auth/logout",
		"/api/wifi/login/start",
		"/api/wifi/login/verify":
		return true
	default:
		return false
	}
}

func (a *apiRateLimiter) middleware(next http.Handler) http.Handler {
	if a == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if !isAPIPath(p) {
			next.ServeHTTP(w, r)
			return
		}
		ip := a.proxies.clientIP(r)
		limiter := a.apiLimiter
		if isStrictAuthPath(p) {
			limiter = a.authLimiter
		}
		allowed, retryAfter := limiter.allow(ip)
		if !allowed {
			secs := int(math.Ceil(retryAfter.Seconds()))
			if secs < 1 {
				secs = 1
			}
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			writeJSONError(w, http.StatusTooManyRequests, "Too Many Requests", "请求过于频繁，请稍后重试")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// parseRateLimitSpec parses strings like "20", "20/m", "20:10", "20/m:10", or "0"/"off".
func parseRateLimitSpec(raw string, fallback rateLimitSpec) rateLimitSpec {
	s := strings.TrimSpace(strings.ToLower(raw))
	if s == "" {
		return fallback
	}
	if s == "0" || s == "off" || s == "disabled" || s == "none" {
		return rateLimitSpec{}
	}
	ratePart := s
	burstPart := ""
	if r, b, ok := strings.Cut(s, ":"); ok {
		ratePart = strings.TrimSpace(r)
		burstPart = strings.TrimSpace(b)
	}
	ratePart = strings.TrimSuffix(ratePart, "/min")
	ratePart = strings.TrimSuffix(ratePart, "/m")
	rpm, err := strconv.ParseFloat(strings.TrimSpace(ratePart), 64)
	if err != nil || rpm <= 0 {
		return fallback
	}
	burst := fallback.Burst
	if burstPart != "" {
		if b, bErr := strconv.Atoi(burstPart); bErr == nil && b > 0 {
			burst = b
		}
	} else if burst <= 0 {
		burst = int(math.Max(1, math.Ceil(rpm/2)))
	}
	return rateLimitSpec{RatePerMinute: rpm, Burst: burst}
}
