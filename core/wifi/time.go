package wifi

import (
	"sync"
	"time"
)

var (
	beijingLocOnce sync.Once
	beijingLoc     *time.Location
)

// beijingLocation returns Asia/Shanghai, falling back to fixed UTC+8 if tzdata is unavailable.
func beijingLocation() *time.Location {
	beijingLocOnce.Do(func() {
		loc, err := time.LoadLocation("Asia/Shanghai")
		if err != nil {
			loc = time.FixedZone("CST", 8*3600)
		}
		beijingLoc = loc
	})
	return beijingLoc
}

func beijingNow() time.Time {
	return time.Now().In(beijingLocation())
}
