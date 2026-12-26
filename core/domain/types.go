package domain

// RuntimeInfo describes the active execution mode (direct client vs web server).
type RuntimeInfo struct {
	Mode      string `json:"mode"`
	Platform  string `json:"platform"`
	GoVersion string `json:"goVersion"`
}

// AuthStatus summarizes current BYYT and Campus WiFi login state.
type AuthStatus struct {
	Authenticated     bool   `json:"authenticated"`
	StudentID         string `json:"studentId,omitempty"`
	StudentName       string `json:"studentName,omitempty"`
	WifiAuthenticated bool   `json:"wifiAuthenticated"`
	WifiMode          string `json:"wifiMode,omitempty"`
	WifiSaved         bool   `json:"wifiSaved"`
	WifiSavedAccount  string `json:"wifiSavedAccount,omitempty"`
	Mode              string `json:"mode"`
}

// QRChallenge holds state for a WeChat QR login flow.
type QRChallenge struct {
	ChallengeID   string `json:"challengeId"`
	SID           string `json:"sid"`
	LCK           string `json:"lck"`
	AppID         string `json:"appId"`
	RandomToken   string `json:"randomToken"`
	ReturnURL     string `json:"returnUrl"`
	QRImageBase64 string `json:"qrImageBase64"`
}

// QRPollResult reports the current status of a WeChat QR login challenge.
type QRPollResult struct {
	Status   string `json:"status"` // pending | scanned | confirmed | expired
	AuthCode string `json:"authCode,omitempty"`
	Message  string `json:"message"`
}

// SMSChallenge holds puzzle captcha imagery required before sending an SMS login code.
type SMSChallenge struct {
	ChallengeID         string `json:"challengeId"`
	LCK                 string `json:"lck"`
	AuthChainCode       string `json:"authChainCode,omitempty"`
	CaptchaToken        string `json:"captchaToken"`
	OriginalImageBase64 string `json:"originalImageBase64"`
	JigsawImageBase64   string `json:"jigsawImageBase64"`
}

// UserRole represents an institutional role returned by BYYT.
type UserRole struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	NameEN string `json:"nameEn,omitempty"`
}

// UserProfile represents the authenticated student's profile.
type UserProfile struct {
	Offline      bool       `json:"offline,omitempty"`
	CachedAt     int64      `json:"cachedAt,omitempty"`
	StudentID    string     `json:"studentId"`
	Name         string     `json:"name"`
	NameEN       string     `json:"nameEn,omitempty"`
	College      string     `json:"college"`
	CollegeEN    string     `json:"collegeEn,omitempty"`
	Major        string     `json:"major"`
	MajorEN      string     `json:"majorEn,omitempty"`
	ClassName    string     `json:"className"`
	ClassNameEN  string     `json:"classNameEn,omitempty"`
	Grade        string     `json:"grade"`
	TrainingType string     `json:"trainingType,omitempty"`
	Roles        []UserRole `json:"roles"`
}

// Term identifies an academic year and semester (e.g. year="2025-2026", semester="2", code="2025-2026-2").
type Term struct {
	Year     string `json:"year"`
	Semester string `json:"semester"`
	Code     string `json:"code"`
	Label    string `json:"label"`
}

// TermOption represents a selectable academic term from BYYT.
type TermOption struct {
	Year      string `json:"year"`
	Semester  string `json:"semester"`
	Code      string `json:"code"`
	Name      string `json:"name"`
	NameEN    string `json:"nameEn,omitempty"`
	IsCurrent bool   `json:"isCurrent"`
}

// AcademicContext separates administrative term from date-aware teaching term (including summer semester).
type AcademicContext struct {
	Offline            bool   `json:"offline,omitempty"`
	CachedAt           int64  `json:"cachedAt,omitempty"`
	Date               string `json:"date"`
	AdministrativeTerm Term   `json:"administrativeTerm"`
	TeachingTerm       Term   `json:"teachingTerm"`
	Week               *int   `json:"week,omitempty"`
	IsInTeachingWeek   bool   `json:"isInTeachingWeek"`
	IsSummerSemester   bool   `json:"isSummerSemester"`
}

// TodaySnapshot is an optional, network-free preview for the signed-in session.
type TodaySnapshot struct {
	CachedAt int64            `json:"cachedAt,omitempty"`
	Academic *AcademicContext `json:"academic,omitempty"`
	Schedule *ScheduleResult  `json:"schedule,omitempty"`
	Summary  *GradeSummary    `json:"summary,omitempty"`
	Notices  *NoticePage      `json:"notices,omitempty"`
}

// CalendarDay maps one calendar date to its teaching week.
type CalendarDay struct {
	Date    string `json:"date"`
	Day     int    `json:"day"`
	Weekday int    `json:"weekday"` // 1=Mon .. 7=Sun
	Week    *int   `json:"week,omitempty"`
}

// CalendarMonth represents one aligned academic calendar month.
type CalendarMonth struct {
	Offline     bool          `json:"offline,omitempty"`
	CachedAt    int64         `json:"cachedAt,omitempty"`
	Term        string        `json:"term"`
	Year        int           `json:"year"`
	Month       int           `json:"month"`
	Label       string        `json:"label"`
	DaysInMonth int           `json:"daysInMonth"`
	Dates       []CalendarDay `json:"dates"`
}

// ScheduleKind identifies the timetable being read, independent of term and week.
type ScheduleKind string

const (
	SchedulePersonal    ScheduleKind = "personal"
	ScheduleRecommended ScheduleKind = "recommended"
	ScheduleCart        ScheduleKind = "cart"
)

// ScheduleCourse represents a single scheduled class slot.
type ScheduleCourse struct {
	CourseID     string `json:"courseId"`
	CourseCode   string `json:"courseCode"`
	CourseName   string `json:"courseName"`
	CourseNameEN string `json:"courseNameEn,omitempty"`
	Teacher      string `json:"teacher"`
	Weekday      int    `json:"weekday"` // 1=Mon .. 7=Sun
	StartPeriod  int    `json:"startPeriod"`
	EndPeriod    int    `json:"endPeriod"`
	Weeks        []int  `json:"weeks"`
	WeekText     string `json:"weekText"`
	Location     string `json:"location"`
	Campus       string `json:"campus,omitempty"`
	PeriodText   string `json:"periodText,omitempty"`
	TaskCode     string `json:"taskCode,omitempty"`
}

// SchedulePeriod is one numbered teaching period in a particular term.
type SchedulePeriod struct {
	Number int    `json:"number"`
	Start  string `json:"start"`
	End    string `json:"end"`
}

// ScheduleResult keeps term-wide courses without a slot outside the weekly grid.
type ScheduleResult struct {
	Offline     bool              `json:"offline,omitempty"`
	CachedAt    int64             `json:"cachedAt,omitempty"`
	Term        string            `json:"term"`
	TermLabel   string            `json:"termLabel"`
	Week        *int              `json:"week,omitempty"`
	Dates       map[string]string `json:"dates"` // "1".."7" -> YYYY-MM-DD
	Items       []ScheduleCourse  `json:"items"`
	Unscheduled []ScheduleCourse  `json:"unscheduled"`
	Periods     []SchedulePeriod  `json:"periods"`
}

// GradeItem represents a single course grade record.
type GradeItem struct {
	ID             string   `json:"id"`
	TaskID         string   `json:"taskId"`
	Term           string   `json:"term"`
	CourseCode     string   `json:"courseCode"`
	CourseName     string   `json:"courseName"`
	CourseNameEN   string   `json:"courseNameEn,omitempty"`
	Credit         float64  `json:"credit"`
	Hours          *float64 `json:"hours,omitempty"`
	Score          string   `json:"score"`
	ScoreNumeric   *float64 `json:"scoreNumeric,omitempty"`
	CourseNature   string   `json:"courseNature"`
	CourseCategory string   `json:"courseCategory"`
	College        string   `json:"college"`
	ExamAttempt    string   `json:"examAttempt"`
	Passed         *bool    `json:"passed,omitempty"`
	Rank           *int     `json:"rank,omitempty"`
	RankTotal      *int     `json:"rankTotal,omitempty"`
}

// GradePage is a paginated list of grades.
type GradePage struct {
	Offline  bool        `json:"offline,omitempty"`
	CachedAt int64       `json:"cachedAt,omitempty"`
	Items    []GradeItem `json:"items"`
	Page     int         `json:"page"`
	PageSize int         `json:"pageSize"`
	Total    int         `json:"total"`
}

// GradeComponent represents one breakdown item (e.g.平时/期末) of a course grade.
type GradeComponent struct {
	Name     string   `json:"name"`
	Score    *float64 `json:"score,omitempty"`
	MaxScore *float64 `json:"maxScore,omitempty"`
	Weight   *float64 `json:"weight,omitempty"`
}

// GradeSummary summarizes earned credits and course outcomes.
type GradeSummary struct {
	Offline       bool    `json:"offline,omitempty"`
	CachedAt      int64   `json:"cachedAt,omitempty"`
	EarnedCredits float64 `json:"earnedCredits"`
	PassedCourses int     `json:"passedCourses"`
	FailedCourses int     `json:"failedCourses"`
}

// ExamItem represents a single scheduled exam.
type ExamItem struct {
	ID          string `json:"id"`
	Term        string `json:"term"`
	CourseCode  string `json:"courseCode"`
	CourseName  string `json:"courseName"`
	ExamType    string `json:"examType"`
	Date        string `json:"date"`
	DateDisplay string `json:"dateDisplay"`
	Time        string `json:"time"`
	Week        *int   `json:"week,omitempty"`
	Weekday     *int   `json:"weekday,omitempty"`
	WeekdayName string `json:"weekdayName"`
	StartPeriod *int   `json:"startPeriod,omitempty"`
	EndPeriod   *int   `json:"endPeriod,omitempty"`
	Building    string `json:"building"`
	Room        string `json:"room"`
	SeatNumber  string `json:"seatNumber,omitempty"`
	College     string `json:"college"`
	Remark      string `json:"remark,omitempty"`
}

// NoticeItem represents one academic notice (plain text content, capped).
type NoticeItem struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Sender        string `json:"sender"`
	SentAt        string `json:"sentAt"`
	Content       string `json:"content"`
	IsRead        bool   `json:"isRead"`
	IsPinned      bool   `json:"isPinned"`
	HasAttachment bool   `json:"hasAttachment"`
	ExternalURL   string `json:"externalUrl,omitempty"`
}

// NoticePage is a paginated list of notices.
type NoticePage struct {
	Offline  bool         `json:"offline,omitempty"`
	CachedAt int64        `json:"cachedAt,omitempty"`
	Items    []NoticeItem `json:"items"`
	Page     int          `json:"page"`
	PageSize int          `json:"pageSize"`
	Total    int          `json:"total"`
}

// NoticeLink represents an extracted link or downloadable attachment from a notice page.
type NoticeLink struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

// NoticeArticle holds sanitized, in-app readable content fetched from a USTB notice URL.
type NoticeArticle struct {
	URL        string       `json:"url"`
	Title      string       `json:"title,omitempty"`
	DocNumber  string       `json:"docNumber,omitempty"`
	Content    string       `json:"content"`
	Links      []NoticeLink `json:"links"`
}

// ProgressModule represents one training-plan module node (with meaningless "无" roots flattened).
type ProgressModule struct {
	ID               string           `json:"id"`
	ParentID         string           `json:"parentId,omitempty"`
	Name             string           `json:"name"`
	ModuleType       string           `json:"moduleType,omitempty"`
	RequiredCourses  *int             `json:"requiredCourses,omitempty"`
	CompletedCourses *int             `json:"completedCourses,omitempty"`
	RequiredCredits  *float64         `json:"requiredCredits,omitempty"`
	CompletedCredits *float64         `json:"completedCredits,omitempty"`
	Passed           *bool            `json:"passed,omitempty"`
	IsRequired       *bool            `json:"isRequired,omitempty"`
	Remark           string           `json:"remark,omitempty"`
	Children         []ProgressModule `json:"children"`
}

// CreditCategory groups courses by the school's credit requirements.
type CreditCategory struct {
	Code             string   `json:"code"`
	Name             string   `json:"name"`
	Nature           string   `json:"nature,omitempty"`
	RequiredCredits  *float64 `json:"requiredCredits,omitempty"`
	CompletedCredits *float64 `json:"completedCredits,omitempty"`
}

type ProgressCourseQuery struct {
	Kind string `json:"kind"` // module or category
	ID   string `json:"id"`
	Page int    `json:"page"`
}

type ProgressCourse struct {
	Code     string   `json:"code"`
	Name     string   `json:"name"`
	Credits  *float64 `json:"credits,omitempty"`
	Term     string   `json:"term,omitempty"`
	Category string   `json:"category,omitempty"`
	InPlan   *bool    `json:"inPlan,omitempty"`
	Earned   *bool    `json:"earned,omitempty"`
	Status   string   `json:"status,omitempty"` // earned | unearned | failed
}

type ProgressCoursePage struct {
	Offline  bool             `json:"offline,omitempty"`
	CachedAt int64            `json:"cachedAt,omitempty"`
	Items    []ProgressCourse `json:"items"`
	Page     int              `json:"page"`
	PageSize int              `json:"pageSize"`
	Total    int              `json:"total"`
}

// ProgressSnapshot summarizes training-plan credit and module completion.
type ProgressSnapshot struct {
	Offline               bool             `json:"offline,omitempty"`
	CachedAt              int64            `json:"cachedAt,omitempty"`
	CutoffTerm            string           `json:"cutoffTerm,omitempty"`
	RequiredCourses       *int             `json:"requiredCourses,omitempty"`
	CompletedCourses      *int             `json:"completedCourses,omitempty"`
	RemainingCourses      *int             `json:"remainingCourses,omitempty"`
	RequiredCredits       *float64         `json:"requiredCredits,omitempty"`
	CompletedCredits      *float64         `json:"completedCredits,omitempty"`
	RemainingCredits      *float64         `json:"remainingCredits,omitempty"`
	Modules               []ProgressModule `json:"modules"`
	Categories            []CreditCategory `json:"categories"`
	CategoriesUnavailable bool             `json:"categoriesUnavailable"`
}

// WarningCourse is a course listed under academic warning earned/unearned records.
type WarningCourse struct {
	CourseCode     string   `json:"courseCode"`
	CourseName     string   `json:"courseName"`
	Credits        *float64 `json:"credits,omitempty"`
	Term           string   `json:"term"`
	Score          string   `json:"score"`
	CourseCategory string   `json:"courseCategory"`
	CourseNature   string   `json:"courseNature"`
	ExamAttempt    string   `json:"examAttempt"`
}

// AcademicWarning is a read-only academic warning summary.
type AcademicWarning struct {
	Offline         bool            `json:"offline,omitempty"`
	CachedAt        int64           `json:"cachedAt,omitempty"`
	Term            string          `json:"term"`
	Status          string          `json:"status"` // unpublished, unavailable, warning, normal
	HasWarning      bool            `json:"hasWarning"`
	IsPublished     bool            `json:"isPublished"`
	IsAcknowledged  bool            `json:"isAcknowledged"`
	AcknowledgedAt  string          `json:"acknowledgedAt,omitempty"`
	CountedCredits  *float64        `json:"countedCredits,omitempty"`
	EarnedCourses   []WarningCourse `json:"earnedCourses"`
	UnearnedCourses []WarningCourse `json:"unearnedCourses"`
}

// FilterOption is a generic code/name filter option returned dynamically by BYYT.
type FilterOption struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

// SelectionMethod describes one dynamically returned course selection tab/method.
type SelectionMethod struct {
	Code   string `json:"code"`
	Name   string `json:"name"`
	NameEN string `json:"nameEn,omitempty"`
	Mode   string `json:"mode,omitempty"`
}

// SelectionAnnouncement represents a course selection notice.
type SelectionAnnouncement struct {
	Title   string `json:"title"`
	Content string `json:"content"`
	Time    string `json:"time,omitempty"`
}

// SelectionTermInfo stores raw BYYT course-selection term parameters.
type SelectionTermInfo struct {
	Year            string `json:"year"`
	Semester        string `json:"semester"`
	TermCode        string `json:"termCode"`
	CompactTerm     string `json:"compactTerm"`
	CurrentYear     string `json:"currentYear"`
	CurrentSemester string `json:"currentSemester"`
	CurrentCompact  string `json:"currentCompact"`
}

// SelectionContext bundles dynamic course-selection configuration.
type SelectionContext struct {
	Term          SelectionTermInfo       `json:"term"`
	PeriodNumbers []int                   `json:"periodNumbers"`
	Methods       []SelectionMethod       `json:"methods"`
	Colleges      []FilterOption          `json:"colleges"`
	Categories    []FilterOption          `json:"categories"`
	Campuses      []FilterOption          `json:"campuses"`
	Announcements []SelectionAnnouncement `json:"announcements"`
}

// SelectionCourse represents an available, selected, or cart course entry.
type SelectionCourse struct {
	CourseID         string  `json:"courseId"`
	SelectionID      string  `json:"selectionId,omitempty"`
	ActionID         string  `json:"actionId"`
	CourseCode       string  `json:"courseCode"`
	CourseName       string  `json:"courseName"`
	CourseNature     string  `json:"courseNature"`
	CourseCategory   string  `json:"courseCategory"`
	Credits          float64 `json:"credits"`
	MethodCode       string  `json:"methodCode"`
	College          string  `json:"college"`
	Campus           string  `json:"campus"`
	Capacity         *int    `json:"capacity,omitempty"`
	SelectedCount    *int    `json:"selectedCount,omitempty"`
	Teacher          string  `json:"teacher"`
	ScheduleTime     string  `json:"scheduleTime"`
	ScheduleLocation string  `json:"scheduleLocation"`
	SelectionStatus  string  `json:"selectionStatus"`
	LotteryStatus    string  `json:"lotteryStatus"`
	IsSelected       bool    `json:"isSelected"`
	PreviousScore    string  `json:"previousScore,omitempty"`
	PreviousPassed   *bool   `json:"previousPassed,omitempty"`
}

// SelectionCoursePage is a paginated course selection query response.
type SelectionCoursePage struct {
	Items        []SelectionCourse `json:"items"`
	Page         int               `json:"page"`
	PageSize     int               `json:"pageSize"`
	Total        int               `json:"total"`
	TotalCredits float64           `json:"totalCredits"`
	MethodCode   string            `json:"methodCode"`
}

// SelectionQuery filters available courses in course selection.
type SelectionQuery struct {
	FreeWeekday     int    `json:"freeWeekday,omitempty"`
	FreeStartPeriod int    `json:"freeStartPeriod,omitempty"`
	FreeEndPeriod   int    `json:"freeEndPeriod,omitempty"`
	MethodCode      string `json:"methodCode"`
	College         string `json:"college,omitempty"`
	Category        string `json:"category,omitempty"`
	Campus          string `json:"campus,omitempty"`
	Keyword         string `json:"keyword,omitempty"`
	Facing          string `json:"facing,omitempty"` // 0=all, 1=eligible, -1=ineligible
	Page            int    `json:"page"`
	PageSize        int    `json:"pageSize"`
}

// PreflightResult encodes the mandatory /Xsxk/cxmtctPd semantics:
// code "1" = clear, "-9" = conflict, "-1" = blocked.
type PreflightResult struct {
	Code    string `json:"code"`
	Status  string `json:"status"` // clear | conflict | blocked | unknown
	Allowed bool   `json:"allowed"`
	Message string `json:"message"`
}

// SelectionActionResult reports the outcome of a course write operation.
type SelectionActionResult struct {
	Success     bool             `json:"success"`
	Message     string           `json:"message"`
	FailureType string           `json:"failureType,omitempty"`
	Preflight   *PreflightResult `json:"preflight,omitempty"`
}

// SelectionLogItem records one historical selection action.
type SelectionLogItem struct {
	CourseCode string `json:"courseCode"`
	CourseName string `json:"courseName"`
	Action     string `json:"action"`
	Time       string `json:"time"`
	Operator   string `json:"operator,omitempty"`
	Remark     string `json:"remark,omitempty"`
}

// WifiPortalStatus holds real-time on-campus Dr.COM gateway authentication status (202.204.48.66).
type WifiPortalStatus struct {
	Reachable     bool    `json:"reachable"`
	Authenticated bool    `json:"authenticated"`
	Account       string  `json:"account,omitempty"`
	BalanceYuan   float64 `json:"balanceYuan"`
	FlowV4MB      float64 `json:"flowV4Mb"`
	FlowV6MB      float64 `json:"flowV6Mb"`
	TimeMinutes   int     `json:"timeMinutes"`
	IPv4          string  `json:"ipv4,omitempty"`
	IPv6          string  `json:"ipv6,omitempty"`
}

// WifiLoginChallenge holds state for a campus WiFi captcha login.
type WifiLoginChallenge struct {
	Token           string `json:"token"`
	Mode            string `json:"mode"` // direct | webvpn
	CaptchaRequired bool   `json:"captchaRequired"`
	CaptchaBase64   string `json:"captchaBase64,omitempty"`
}

// WifiAccount holds campus network account summary metrics.
type WifiAccount struct {
	Account         string   `json:"account"`
	BalanceYuan     float64  `json:"balanceYuan"`
	UsedFlowMB      float64  `json:"usedFlowMb"`
	AvailableFlowMB *float64 `json:"availableFlowMb,omitempty"`
	StatusText      string   `json:"statusText"`
	IsNormal        bool     `json:"isNormal"`
	PackageName     string   `json:"packageName"`
	ExpireDate      string   `json:"expireDate,omitempty"`
}

// WifiOnlineDevice represents a currently online campus network device.
type WifiOnlineDevice struct {
	IP        string  `json:"ip"`
	MAC       string  `json:"mac"`
	LoginTime string  `json:"loginTime"`
	UsedMB    float64 `json:"usedMb"`
	SessionID string  `json:"sessionId,omitempty"`
}

// WifiBoundDevice represents a MAC-bound device.
type WifiBoundDevice struct {
	MAC    string `json:"mac"`
	Name   string `json:"name"`
	Vendor string `json:"vendor,omitempty"`
}

// WifiMonthlyBill represents one monthly campus network bill row.
type WifiMonthlyBill struct {
	Month     string  `json:"month"`
	Amount    float64 `json:"amount"`
	UsedMB    float64 `json:"usedMb"`
	StartDate string  `json:"startDate,omitempty"`
	EndDate   string  `json:"endDate,omitempty"`
}

// WifiPaymentRecord represents one recharge record.
type WifiPaymentRecord struct {
	Date   string  `json:"date"`
	Amount float64 `json:"amount"`
	Method string  `json:"method"`
	Remark string  `json:"remark,omitempty"`
}

// WifiDashboard aggregates all campus network self-service data.
type WifiDashboard struct {
	Offline       bool                `json:"offline,omitempty"`
	CachedAt      int64               `json:"cachedAt,omitempty"`
	Mode          string              `json:"mode"`
	Account       WifiAccount         `json:"account"`
	OnlineDevices []WifiOnlineDevice  `json:"onlineDevices"`
	BoundDevices  []WifiBoundDevice   `json:"boundDevices"`
	MonthlyBills  []WifiMonthlyBill   `json:"monthlyBills"`
	Payments      []WifiPaymentRecord `json:"payments"`
}
