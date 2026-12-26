package app

// Snapshot cache keys shared between live reads, offline fallbacks, and the Today snapshot.
const (
	keyProfile         = "profile"
	keyTerms           = "terms"
	keyAcademicContext = "academic_context"
	keyGradeSummary    = "grade_summary"
	keyLatestNotices   = "notices:latest"
	keyWifiDashboard   = "wifi_dashboard"
)

// pinnedSnapshotKeys back the first screen and must survive per-owner snapshot eviction.
var pinnedSnapshotKeys = []string{
	keyProfile,
	keyTerms,
	keyAcademicContext,
	keyGradeSummary,
	keyLatestNotices,
	keyWifiDashboard,
}
