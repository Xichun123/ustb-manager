package domain

import (
	"sync"
	"time"
)

const beijingOffsetSeconds = 8 * 60 * 60

var (
	beijingLocOnce sync.Once
	beijingLoc     *time.Location
)

// BeijingLocation returns the Asia/Shanghai location used by USTB academic and campus services,
// falling back to a fixed UTC+8 zone when system tzdata is unavailable.
func BeijingLocation() *time.Location {
	beijingLocOnce.Do(func() {
		loc, err := time.LoadLocation("Asia/Shanghai")
		if err != nil {
			loc = time.FixedZone("CST", beijingOffsetSeconds)
		}
		beijingLoc = loc
	})
	return beijingLoc
}

// BeijingNow returns the current time in Beijing (Asia/Shanghai / UTC+8).
func BeijingNow() time.Time {
	return time.Now().In(BeijingLocation())
}

// InBeijing converts t into Beijing time while preserving zero values.
func InBeijing(t time.Time) time.Time {
	if t.IsZero() {
		return t
	}
	return t.In(BeijingLocation())
}
