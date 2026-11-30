package com.xichun.ustbmanager.core.model

import kotlinx.serialization.Serializable

@Serializable
data class CachedSnapshot<T>(
    val data: T,
    val updatedAtEpochMs: Long,
)

@Serializable
data class StudentProfile(
    val studentId: String,
    val internalId: String = "",
    val name: String = "",
    val college: String = "",
    val major: String = "",
    val className: String = "",
    val gradeLabel: String = "",
    val email: String = "",
    val phone: String = "",
    val trainingType: String = "1",
    val roleCode: String = "01",
)

@Serializable
data class TermOption(
    val year: String,
    val semester: String,
    val termCode: String,
    val name: String,
    val isCurrent: Boolean = false,
) {
    val compactCode: String get() = "$year$semester"

    val displayName: String
        get() {
            val cleaned = name.trim()
            if (cleaned.contains("学期")) {
                return if (cleaned.startsWith(year)) cleaned else "$year $cleaned"
            }
            val semLabel = when (semester.trim()) {
                "1" -> "第一学期"
                "2" -> "第二学期"
                "3" -> "夏季学期"
                else -> ""
            }
            return if (semLabel.isNotEmpty() && year.isNotBlank()) "$year $semLabel" else termCode
        }
}

@Serializable
data class AcademicContext(
    val date: String,
    val teachingYear: String,
    val teachingSemester: String,
    val teachingTermCode: String,
    val administrativeYear: String,
    val administrativeSemester: String,
    val administrativeTermCode: String,
    val currentWeek: Int? = null,
    val isInTeachingWeek: Boolean = false,
    val availableWeeks: List<Int> = emptyList(),
) {
    val isSummerTerm: Boolean get() = teachingSemester == "3"

    val teachingTermLabel: String
        get() = when (teachingSemester) {
            "1" -> "$teachingYear 第一学期"
            "2" -> "$teachingYear 第二学期"
            "3" -> "$teachingYear 夏季学期"
            else -> teachingTermCode
        }
}

@Serializable
data class ScheduleCourse(
    val id: String,
    val courseCode: String,
    val courseName: String,
    val teacher: String,
    val weekday: Int,
    val startPeriod: Int,
    val endPeriod: Int,
    val weeks: List<Int>,
    val weekText: String,
    val campus: String,
    val location: String,
    val periodText: String,
) {
    val fullLocation: String
        get() = buildString {
            if (campus.isNotBlank()) append("【").append(campus).append("】")
            append(location)
        }.trim()
}

@Serializable
data class ScheduleSnapshot(
    val termCode: String,
    val courses: List<ScheduleCourse>,
    val totalWeeks: Int = 20,
)

@Serializable
data class OfficialGpaSummary(
    val officialGpa: String? = null,
    val earnedCredits: String? = null,
    val passedCourses: Int? = null,
    val rank: Int? = null,
    val totalStudents: Int? = null,
    val rankPercent: String? = null,
)

@Serializable
data class GradeItem(
    val id: String,
    val taskId: String,
    val termCode: String,
    val courseCode: String,
    val courseName: String,
    val credit: Double?,
    val hours: Double?,
    val score: String,
    val nature: String,
    val category: String,
    val college: String,
    val attempt: String,
    val passed: Boolean?,
    val rank: Int? = null,
    val totalStudents: Int? = null,
)

@Serializable
data class GradeComponent(
    val name: String,
    val score: String,
    val maxScore: String,
    val weightPercent: String,
)

@Serializable
data class GradesSnapshot(
    val summary: OfficialGpaSummary,
    val items: List<GradeItem>,
)

@Serializable
data class ExamItem(
    val id: String,
    val termCode: String,
    val courseCode: String,
    val courseName: String,
    val examBatch: String,
    val date: String,
    val dateLabel: String,
    val timeRange: String,
    val week: Int? = null,
    val weekdayLabel: String = "",
    val building: String = "",
    val room: String = "",
    val seatNumber: String? = null,
    val college: String = "",
    val remark: String? = null,
) {
    val locationDisplay: String
        get() = listOf(building, room).filter { it.isNotBlank() }.joinToString(" ")
}

@Serializable
data class NoticeItem(
    val id: String,
    val title: String,
    val sender: String,
    val sentAt: String,
    val plainPreview: String,
    val isRead: Boolean,
    val isPinned: Boolean,
    val hasAttachment: Boolean,
    val externalUrl: String? = null,
)

@Serializable
data class NoticePage(
    val pageNum: Int,
    val pageSize: Int,
    val total: Int,
    val totalPages: Int,
    val items: List<NoticeItem>,
)

@Serializable
data class CalendarDayItem(
    val date: String,
    val dayOfMonth: Int,
    val weekNumber: Int? = null,
    val isToday: Boolean = false,
)

@Serializable
data class CalendarMonthSnapshot(
    val termCode: String,
    val year: Int,
    val month: Int,
    val leadEmptyDays: Int,
    val daysInMonth: Int,
    val days: List<CalendarDayItem>,
)

@Serializable
data class StudentAcademicIdentity(
    val studentId: String,
    val internalId: String,
    val gradeYear: String,
    val planId: String,
    val directionCode: String,
    val trainingType: String,
)

@Serializable
data class ProgressOverview(
    val requiredCourses: Int? = null,
    val completedCourses: Int? = null,
    val remainingCourses: Int? = null,
    val requiredCredits: Double? = null,
    val completedCredits: Double? = null,
    val remainingCredits: Double? = null,
    val creditScore: String? = null,
    val majorRank: Int? = null,
    val majorTotal: Int? = null,
)

@Serializable
data class ProgressModuleNode(
    val id: String,
    val parentId: String,
    val title: String,
    val requiredCredits: Double? = null,
    val completedCredits: Double? = null,
    val requiredCourses: Int? = null,
    val completedCourses: Int? = null,
    val passed: Boolean = false,
    val required: Boolean = false,
    val remark: String = "",
    val children: List<ProgressModuleNode> = emptyList(),
)

@Serializable
data class CreditCategoryRequirement(
    val categoryCode: String,
    val categoryName: String,
    val requiredCredits: Double? = null,
    val completedCredits: Double? = null,
    val remainingCredits: Double? = null,
)

@Serializable
data class ProgressCourseItem(
    val id: String,
    val courseCode: String,
    val courseName: String,
    val termCode: String,
    val credit: Double? = null,
    val score: String = "",
    val passed: Boolean = false,
    val categoryName: String = "",
    val moduleName: String = "",
)

@Serializable
data class AcademicWarningItem(
    val courseCode: String,
    val courseName: String,
    val credit: Double? = null,
    val termCode: String = "",
    val score: String = "",
    val category: String = "",
    val nature: String = "",
)

@Serializable
data class AcademicWarningSummary(
    val termCode: String,
    val hasWarning: Boolean,
    val published: Boolean,
    val acknowledged: Boolean,
    val creditCount: String = "",
    val resolvedCourses: List<AcademicWarningItem> = emptyList(),
    val pendingCourses: List<AcademicWarningItem> = emptyList(),
)

@Serializable
data class ProgressSnapshot(
    val overview: ProgressOverview,
    val modules: List<ProgressModuleNode>,
    val categories: List<CreditCategoryRequirement>,
    val courses: List<ProgressCourseItem>,
    val warnings: AcademicWarningSummary? = null,
)

@Serializable
data class CourseTermInfo(
    val year: String,
    val semester: String,
    val code: String,
    val currentYear: String,
    val currentSemester: String,
    val currentCode: String,
)

@Serializable
data class CourseMethodOption(
    val code: String,
    val name: String,
    val mode: String = "",
    val order: Int = 0,
)

@Serializable
data class FilterOption(
    val code: String,
    val name: String,
)

@Serializable
data class CourseSelectionRecord(
    val courseId: String,
    val selectionId: String?,
    val courseCode: String,
    val courseName: String,
    val teacher: String,
    val credit: String,
    val hours: String,
    val college: String,
    val category: String,
    val campus: String,
    val scheduleText: String,
    val selectedCount: Int?,
    val capacity: Int?,
    val internalSelected: Int?,
    val internalCapacity: Int?,
    val externalSelected: Int?,
    val externalCapacity: Int?,
    val statusText: String,
    val lotteryStatus: String,
    val methodCode: String,
) {
    val actionId: String get() = selectionId?.takeIf { it.isNotBlank() } ?: courseId
}

@Serializable
data class CourseAnnouncement(
    val id: String,
    val title: String,
    val content: String,
    val publishedAt: String,
)

@Serializable
data class CourseSelectionLog(
    val id: String,
    val courseCode: String,
    val courseName: String,
    val actionName: String,
    val operatedAt: String,
    val resultCode: String,
    val message: String,
)

@Serializable
enum class PreflightStatus {
    CLEAR,
    CONFLICT,
    BLOCKED,
    UNKNOWN,
}

@Serializable
data class PreflightResult(
    val status: PreflightStatus,
    val allowed: Boolean,
    val rawCode: String,
    val message: String,
)

enum class SelectionFailureType {
    CONFLICT,
    FULL,
    NOT_OPEN,
    NOT_ELIGIBLE,
    ALREADY_SELECTED,
    UNKNOWN,
}

data class SelectionActionResult(
    val success: Boolean,
    val message: String,
    val failureType: SelectionFailureType? = null,
    val preflightResult: PreflightResult? = null,
)

@Serializable
data class WifiAccountInfo(
    val account: String,
    val balanceYuan: Double,
    val usedFlowMb: Double,
    val availableFlowMb: Double?,
    val statusText: String,
    val isNormal: Boolean,
    val packageName: String,
    val expireDate: String,
)

@Serializable
data class WifiOnlineDevice(
    val loginTime: String,
    val ip: String,
    val mac: String,
    val durationMinutes: Int,
    val usedFlowMb: Double,
    val deviceType: String,
)

@Serializable
data class WifiBoundDevice(
    val isOnline: Boolean,
    val rawMac: String,
    val displayMac: String,
    val terminalInfo: String,
    val lastLoginTime: String,
    val lastLoginIp: String,
    val terminalName: String,
)

@Serializable
data class WifiMonthlyBill(
    val startDate: String,
    val endDate: String,
    val packageName: String,
    val baseFee: Double,
    val usageFee: Double,
    val durationMinutes: Int,
    val usedFlowMb: Double,
    val billTime: String,
)

@Serializable
data class WifiPaymentRecord(
    val payTime: String,
    val amount: Double,
    val payType: String,
    val terminal: String,
    val remark: String,
)

@Serializable
data class WifiDashboardSnapshot(
    val account: WifiAccountInfo,
    val onlineDevices: List<WifiOnlineDevice> = emptyList(),
    val boundDevices: List<WifiBoundDevice> = emptyList(),
    val monthlyBills: List<WifiMonthlyBill> = emptyList(),
    val payments: List<WifiPaymentRecord> = emptyList(),
)
