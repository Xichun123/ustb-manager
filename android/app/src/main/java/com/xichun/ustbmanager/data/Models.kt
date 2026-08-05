package com.xichun.ustbmanager.data

data class StudentProfile(
    val studentId: String,
    val name: String,
    val college: String,
    val major: String,
    val className: String,
    val grade: String,
    val email: String?,
    val phone: String?,
)

data class AcademicContext(
    val year: String,
    val semester: String,
    val week: Int?,
) {
    val term: String get() = if (year.isBlank() || semester.isBlank()) "" else "$year-$semester"
}

data class Course(
    val id: String,
    val name: String,
    val teacher: String,
    val weekday: Int,
    val startPeriod: Int,
    val endPeriod: Int,
    val weeks: List<Int>,
    val weekText: String,
    val location: String,
    val campus: String,
)

data class Grade(
    val id: String,
    val taskId: String,
    val term: String,
    val courseCode: String,
    val courseName: String,
    val credit: Double,
    val score: String,
    val courseNature: String,
    val passed: Boolean?,
)

data class GradeSummary(
    val officialGpa: Double?,
    val earnedCredits: Double,
    val passedCourses: Int,
    val failedCourses: Int,
)

data class Exam(
    val id: String,
    val courseName: String,
    val examType: String,
    val date: String,
    val dateDisplay: String,
    val time: String,
    val building: String,
    val room: String,
    val seatNumber: String?,
)

data class DashboardData(
    val profile: StudentProfile,
    val context: AcademicContext,
    val courses: List<Course>,
    val grades: List<Grade>,
    val gradeSummary: GradeSummary,
    val exams: List<Exam>,
)

data class Notice(
    val id: String,
    val title: String,
    val sender: String,
    val sentAt: String,
    val content: String,
    val isRead: Boolean,
    val isPinned: Boolean,
    val hasAttachment: Boolean,
    val externalUrl: String?,
)

data class NoticePage(
    val items: List<Notice>,
    val page: Int,
    val pageSize: Int,
    val total: Int,
)

data class CalendarMonth(
    val term: String,
    val year: Int?,
    val month: Int,
    val label: String,
    val daysInMonth: Int?,
    val dates: List<CalendarDate>,
)

data class CalendarDate(
    val date: String,
    val week: Int?,
)

data class AcademicProgressSummary(
    val requiredCourses: Int?,
    val completedCourses: Int?,
    val remainingCourses: Int?,
    val requiredCredits: Double?,
    val completedCredits: Double?,
    val remainingCredits: Double?,
    val creditScore: Double?,
    val majorRank: Int?,
    val majorStudentCount: Int?,
)

data class AcademicProgressModule(
    val id: String,
    val parentId: String,
    val name: String,
    val requiredCourses: Int?,
    val completedCourses: Int?,
    val requiredCredits: Double?,
    val completedCredits: Double?,
    val passed: Boolean?,
    val isRequired: Boolean?,
    val remark: String,
    val children: List<AcademicProgressModule>,
)

data class AcademicProgressCategory(
    val code: String,
    val name: String,
    val requiredCredits: Double?,
    val completedCredits: Double?,
    val remainingCredits: Double?,
    val remark: String,
)

data class AcademicProgressCourse(
    val id: String,
    val courseCode: String,
    val courseName: String,
    val term: String,
    val credits: Double?,
    val score: String,
    val passed: Boolean?,
    val isRequired: Boolean?,
    val courseNature: String,
    val courseCategory: String,
    val moduleName: String,
)

data class AcademicWarningCourse(
    val courseCode: String,
    val courseName: String,
    val credits: Double?,
    val term: String,
    val score: String,
    val courseCategory: String,
    val courseNature: String,
)

data class AcademicWarning(
    val term: String,
    val hasWarning: Boolean,
    val isPublished: Boolean,
    val isAcknowledged: Boolean,
    val acknowledgedAt: String?,
    val countedCredits: Double?,
    val earnedCourses: List<AcademicWarningCourse>,
    val unearnedCourses: List<AcademicWarningCourse>,
)

data class AcademicProgressData(
    val summary: AcademicProgressSummary,
    val modules: List<AcademicProgressModule>,
    val categories: List<AcademicProgressCategory>,
    val courses: List<AcademicProgressCourse>,
    val warning: AcademicWarning,
)

data class CourseSelectionTerm(
    val year: String,
    val semester: String,
    val code: String,
    val currentYear: String,
    val currentSemester: String,
    val currentCode: String,
)

data class CourseSelectionMethod(
    val code: String,
    val name: String,
    val mode: String,
)

data class CourseReferenceOption(val code: String, val name: String)

data class CourseSelectionContext(
    val term: CourseSelectionTerm,
    val methods: List<CourseSelectionMethod>,
    val colleges: List<CourseReferenceOption>,
    val categories: List<CourseReferenceOption>,
    val campuses: List<CourseReferenceOption>,
)

data class CourseSelectionRecord(
    val courseId: String,
    val selectionId: String?,
    val courseCode: String,
    val courseName: String,
    val courseNameEn: String,
    val courseNature: String,
    val courseCategory: String,
    val credits: Double,
    val hours: Double?,
    val method: String,
    val college: String,
    val campus: String,
    val capacity: Int?,
    val selectedCount: Int?,
    val internalCapacity: Int?,
    val internalSelectedCount: Int?,
    val externalCapacity: Int?,
    val externalSelectedCount: Int?,
    val teacher: String,
    val scheduleTime: String,
    val scheduleLocation: String,
    val selectionStatus: String,
    val lotteryStatus: String,
    val isSelected: Boolean,
)

data class CourseSelectionPage(
    val items: List<CourseSelectionRecord>,
    val page: Int,
    val pageSize: Int,
    val total: Int,
    val totalCredits: Double,
    val method: String,
)

data class SelectedCoursePage(
    val items: List<CourseSelectionRecord>,
    val total: Int,
    val totalCredits: Double,
)

data class CourseAnnouncement(
    val id: String,
    val title: String,
    val content: String,
    val publishedAt: String,
)

data class CourseSelectionLog(
    val id: String,
    val courseCode: String,
    val courseName: String,
    val operation: String,
    val operatedAt: String,
    val status: String,
    val message: String,
)

data class CoursePreflightResult(
    val allowed: Boolean,
    val status: String,
    val message: String,
)

data class CourseWriteResult(
    val success: Boolean,
    val message: String,
    val errorType: String? = null,
)

data class CourseSnatchItem(
    val courseId: String,
    val selectionId: String?,
    val courseCode: String,
    val courseName: String,
    val method: String,
    val status: String = "pending",
    val attempts: Int = 0,
    val message: String = "",
    val errorType: String? = null,
)

data class CourseSnatchTask(
    val taskId: String,
    val status: String,
    val startAtMillis: Long,
    val retryIntervalMillis: Long,
    val createdAtMillis: Long,
    val startedAtMillis: Long? = null,
    val finishedAtMillis: Long? = null,
    val message: String = "",
    val items: List<CourseSnatchItem>,
)
