package app

import (
	"container/list"
	"sync"
	"sync/atomic"
	"time"

	"ustb-manager/core/byyt"
)

const (
	defaultMaxByytClients   = 512
	defaultClientIdleTTL    = 30 * time.Minute
	defaultMaxChallenges    = 1024
	defaultChallengeTTL     = 10 * time.Minute
	defaultCleanupInterval  = 5 * time.Minute
	lruTouchRefreshInterval = time.Minute
)

type byytClientEntry struct {
	key          string
	client       *byyt.Client
	studentID    string
	expiresAt    time.Time
	lastUsedNano atomic.Int64
	elem         *list.Element
}

// byytClientPool stores active per-session BYYT clients in a bounded idle-TTL LRU cache.
// Its mutex protects only in-memory map/list metadata and is NEVER held across SQLite or network I/O.
type byytClientPool struct {
	mu         sync.RWMutex
	maxEntries int
	idleTTL    time.Duration
	now        func() time.Time
	order      *list.List
	entries    map[string]*byytClientEntry
}

func newByytClientPool(maxEntries int, idleTTL time.Duration, now func() time.Time) *byytClientPool {
	if maxEntries <= 0 {
		maxEntries = defaultMaxByytClients
	}
	if idleTTL <= 0 {
		idleTTL = defaultClientIdleTTL
	}
	if now == nil {
		now = time.Now
	}
	return &byytClientPool{
		maxEntries: maxEntries,
		idleTTL:    idleTTL,
		now:        now,
		order:      list.New(),
		entries:    make(map[string]*byytClientEntry),
	}
}

func (p *byytClientPool) get(key string) (*byytClientEntry, bool) {
	now := p.now()
	nowNano := now.UnixNano()

	p.mu.RLock()
	ent, ok := p.entries[key]
	if !ok {
		p.mu.RUnlock()
		return nil, false
	}
	if !ent.expiresAt.IsZero() && now.After(ent.expiresAt) {
		p.mu.RUnlock()
		p.deleteIfMatch(key, ent.client)
		return nil, false
	}
	prevTouch := ent.lastUsedNano.Load()
	if time.Duration(nowNano-prevTouch) > p.idleTTL {
		p.mu.RUnlock()
		p.deleteIfMatch(key, ent.client)
		return nil, false
	}
	ent.lastUsedNano.Store(nowNano)
	needPromote := time.Duration(nowNano-prevTouch) >= lruTouchRefreshInterval
	p.mu.RUnlock()

	if needPromote {
		p.mu.Lock()
		if cur, still := p.entries[key]; still && cur == ent {
			p.order.MoveToFront(cur.elem)
		}
		p.mu.Unlock()
	}
	return ent, true
}

func (p *byytClientPool) isActive(key string, c *byyt.Client) bool {
	if c == nil {
		return false
	}
	p.mu.RLock()
	ent, ok := p.entries[key]
	active := ok && ent.client == c
	p.mu.RUnlock()
	return active
}

func (p *byytClientPool) put(entry *byytClientEntry) {
	now := p.now()
	entry.lastUsedNano.Store(now.UnixNano())

	var evicted []*byyt.Client
	p.mu.Lock()
	if old, exists := p.entries[entry.key]; exists {
		p.order.Remove(old.elem)
		delete(p.entries, entry.key)
		if old.client != nil && old.client != entry.client {
			evicted = append(evicted, old.client)
		}
	}
	entry.elem = p.order.PushFront(entry)
	p.entries[entry.key] = entry

	evicted = append(evicted, p.evictLocked(now)...)
	p.mu.Unlock()

	for _, c := range evicted {
		c.ClearShortCache()
	}
}

func (p *byytClientPool) delete(key string) {
	var oldClient *byyt.Client
	p.mu.Lock()
	if ent, ok := p.entries[key]; ok {
		p.order.Remove(ent.elem)
		delete(p.entries, key)
		oldClient = ent.client
	}
	p.mu.Unlock()
	if oldClient != nil {
		oldClient.ClearShortCache()
	}
}

func (p *byytClientPool) deleteIfMatch(key string, target *byyt.Client) {
	var oldClient *byyt.Client
	p.mu.Lock()
	if ent, ok := p.entries[key]; ok && ent.client == target {
		p.order.Remove(ent.elem)
		delete(p.entries, key)
		oldClient = ent.client
	}
	p.mu.Unlock()
	if oldClient != nil {
		oldClient.ClearShortCache()
	}
}

func (p *byytClientPool) purgeIdle(now time.Time) int {
	p.mu.Lock()
	evicted := p.evictLocked(now)
	p.mu.Unlock()
	for _, c := range evicted {
		c.ClearShortCache()
	}
	return len(evicted)
}

func (p *byytClientPool) evictLocked(now time.Time) []*byyt.Client {
	var evicted []*byyt.Client
	cutoffNano := now.Add(-p.idleTTL).UnixNano()
	// Full scan of bounded pool guarantees expired entries are removed even if atomic touches changed recency.
	for el := p.order.Back(); el != nil; {
		prev := el.Prev()
		ent := el.Value.(*byytClientEntry)
		if (!ent.expiresAt.IsZero() && now.After(ent.expiresAt)) || ent.lastUsedNano.Load() < cutoffNano {
			p.order.Remove(el)
			delete(p.entries, ent.key)
			if ent.client != nil {
				evicted = append(evicted, ent.client)
			}
		}
		el = prev
	}
	for p.order.Len() > p.maxEntries {
		oldest := p.order.Back()
		if oldest == nil {
			break
		}
		ent := oldest.Value.(*byytClientEntry)
		p.order.Remove(oldest)
		delete(p.entries, ent.key)
		if ent.client != nil {
			evicted = append(evicted, ent.client)
		}
	}
	return evicted
}

func (p *byytClientPool) clear() {
	var evicted []*byyt.Client
	p.mu.Lock()
	for _, ent := range p.entries {
		if ent.client != nil {
			evicted = append(evicted, ent.client)
		}
	}
	p.order.Init()
	p.entries = make(map[string]*byytClientEntry)
	p.mu.Unlock()
	for _, c := range evicted {
		c.ClearShortCache()
	}
}

func (p *byytClientPool) len() int {
	p.mu.RLock()
	n := len(p.entries)
	p.mu.RUnlock()
	return n
}

type challengeItem[T any] struct {
	id        string
	value     T
	createdAt time.Time
	elem      *list.Element

	mu       sync.Mutex
	consumed bool
}

// challengePool stores ephemeral login challenges (QR, SMS, WiFi captcha) with a strict
// upper capacity bound and TTL eviction to prevent unbounded memory growth.
type challengePool[T any] struct {
	mu         sync.Mutex
	maxEntries int
	ttl        time.Duration
	now        func() time.Time
	order      *list.List
	items      map[string]*challengeItem[T]
}

func newChallengePool[T any](maxEntries int, ttl time.Duration, now func() time.Time) *challengePool[T] {
	if maxEntries <= 0 {
		maxEntries = defaultMaxChallenges
	}
	if ttl <= 0 {
		ttl = defaultChallengeTTL
	}
	if now == nil {
		now = time.Now
	}
	return &challengePool[T]{
		maxEntries: maxEntries,
		ttl:        ttl,
		now:        now,
		order:      list.New(),
		items:      make(map[string]*challengeItem[T]),
	}
}

func (p *challengePool[T]) put(id string, value T) {
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.purgeLocked(now)
	if old, ok := p.items[id]; ok {
		p.order.Remove(old.elem)
		delete(p.items, id)
	}
	item := &challengeItem[T]{id: id, value: value, createdAt: now}
	item.elem = p.order.PushFront(item)
	p.items[id] = item
	for p.order.Len() > p.maxEntries {
		back := p.order.Back()
		if back == nil {
			break
		}
		p.order.Remove(back)
		delete(p.items, back.Value.(*challengeItem[T]).id)
	}
}

func (p *challengePool[T]) get(id string) (*challengeItem[T], bool) {
	if id == "" {
		return nil, false
	}
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	item, ok := p.items[id]
	if !ok {
		return nil, false
	}
	if now.Sub(item.createdAt) > p.ttl {
		p.order.Remove(item.elem)
		delete(p.items, id)
		return nil, false
	}
	return item, true
}

func (p *challengePool[T]) take(id string) (T, bool) {
	var zero T
	if id == "" {
		return zero, false
	}
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	item, ok := p.items[id]
	if !ok {
		return zero, false
	}
	p.order.Remove(item.elem)
	delete(p.items, id)
	if now.Sub(item.createdAt) > p.ttl {
		return zero, false
	}
	return item.value, true
}

func (p *challengePool[T]) delete(id string) {
	p.mu.Lock()
	if item, ok := p.items[id]; ok {
		p.order.Remove(item.elem)
		delete(p.items, id)
	}
	p.mu.Unlock()
}

func (p *challengePool[T]) purgeExpired(now time.Time) int {
	p.mu.Lock()
	n := p.purgeLocked(now)
	p.mu.Unlock()
	return n
}

func (p *challengePool[T]) purgeLocked(now time.Time) int {
	removed := 0
	cutoff := now.Add(-p.ttl)
	for el := p.order.Back(); el != nil; {
		prev := el.Prev()
		item := el.Value.(*challengeItem[T])
		if !item.createdAt.Before(cutoff) {
			break
		}
		p.order.Remove(el)
		delete(p.items, item.id)
		removed++
		el = prev
	}
	return removed
}

func (p *challengePool[T]) clear() {
	p.mu.Lock()
	p.order.Init()
	p.items = make(map[string]*challengeItem[T])
	p.mu.Unlock()
}

func (p *challengePool[T]) len() int {
	p.mu.Lock()
	n := len(p.items)
	p.mu.Unlock()
	return n
}

type refRWLock struct {
	mu   sync.RWMutex
	refs int
}

// sessionGate provides per-session RWMutex coordination without holding a global lock
// across SQLite I/O and automatically frees idle lock entries.
type sessionGate struct {
	mu    sync.Mutex
	locks map[string]*refRWLock
}

func newSessionGate() *sessionGate {
	return &sessionGate{locks: make(map[string]*refRWLock)}
}

func (g *sessionGate) acquire(key string) *refRWLock {
	g.mu.Lock()
	l := g.locks[key]
	if l == nil {
		l = &refRWLock{}
		g.locks[key] = l
	}
	l.refs++
	g.mu.Unlock()
	return l
}

func (g *sessionGate) release(key string, l *refRWLock) {
	g.mu.Lock()
	l.refs--
	if l.refs == 0 && g.locks[key] == l {
		delete(g.locks, key)
	}
	g.mu.Unlock()
}

func (g *sessionGate) rlock(key string) func() {
	l := g.acquire(key)
	l.mu.RLock()
	return func() {
		l.mu.RUnlock()
		g.release(key, l)
	}
}

func (g *sessionGate) lock(key string) func() {
	l := g.acquire(key)
	l.mu.Lock()
	return func() {
		l.mu.Unlock()
		g.release(key, l)
	}
}

// lockPair locks two distinct keys in deterministic lexicographic order to avoid deadlocks.
func (g *sessionGate) lockPair(a, b string) func() {
	if a == b {
		return g.lock(a)
	}
	first, second := a, b
	if first > second {
		first, second = second, first
	}
	unlock1 := g.lock(first)
	unlock2 := g.lock(second)
	return func() {
		unlock2()
		unlock1()
	}
}
