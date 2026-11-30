package com.xichun.ustbmanager.feature.today

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xichun.ustbmanager.core.designsystem.MetricValue
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalErrorBanner
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.SectionHeader
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.ExamItem
import com.xichun.ustbmanager.core.model.ScheduleCourse
import com.xichun.ustbmanager.feature.main.MainUiState
import com.xichun.ustbmanager.feature.main.MainViewModel
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TodayScreen(
    uiState: MainUiState,
    onRefresh: () -> Unit,
    onOpenSchedule: () -> Unit,
    onOpenGrades: () -> Unit,
    onOpenExams: () -> Unit,
    onOpenNotices: () -> Unit,
    onOpenCalendar: () -> Unit,
    onOpenProgress: () -> Unit,
    onOpenCourseSelection: () -> Unit,
) {
    val today = remember { LocalDate.now() }
    val todayWeekday = today.dayOfWeek.value // 1=Mon..7=Sun
    val currentWeek = uiState.context?.currentWeek ?: uiState.selectedWeek
    val todayCourses = remember(uiState.schedule, currentWeek, todayWeekday) {
        uiState.schedule?.courses.orEmpty()
            .filter { course ->
                course.weekday == todayWeekday &&
                    (course.weeks.isEmpty() || currentWeek in course.weeks)
            }
            .sortedBy { it.startPeriod }
    }

    val nextExam = remember(uiState.exams, today) {
        uiState.exams
            .mapNotNull { exam ->
                val date = runCatching { LocalDate.parse(exam.date) }.getOrNull() ?: return@mapNotNull null
                val days = ChronoUnit.DAYS.between(today, date)
                if (days >= 0) exam to days else null
            }
            .minByOrNull { it.second }
    }

    val greeting = remember {
        val hour = LocalTime.now().hour
        when {
            hour < 11 -> "早上好"
            hour < 14 -> "中午好"
            hour < 18 -> "下午好"
            else -> "晚上好"
        }
    }

    val dateHeader = remember(today) {
        val weekdayCn = when (today.dayOfWeek) {
            DayOfWeek.MONDAY -> "周一"
            DayOfWeek.TUESDAY -> "周二"
            DayOfWeek.WEDNESDAY -> "周三"
            DayOfWeek.THURSDAY -> "周四"
            DayOfWeek.FRIDAY -> "周五"
            DayOfWeek.SATURDAY -> "周六"
            DayOfWeek.SUNDAY -> "周日"
        }
        "${today.format(DateTimeFormatter.ofPattern("M月d日"))} $weekdayCn"
    }

    PullToRefreshBox(
        isRefreshing = uiState.isRefreshing,
        onRefresh = onRefresh,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // Clean personal greeting header
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        val name = uiState.profile?.name.orEmpty()
                        Text(
                            text = if (name.isNotBlank()) "$greeting，$name" else greeting,
                            style = MaterialTheme.typography.headlineMedium,
                            color = MaterialTheme.colorScheme.onBackground,
                        )
                        Spacer(Modifier.height(4.dp))
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            val termInfo = uiState.context?.let { ctx ->
                                val wk = ctx.currentWeek?.let { " · 第 $it 周" }.orEmpty()
                                "${ctx.teachingTermLabel}$wk"
                            } ?: dateHeader
                            Text(
                                text = termInfo,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (uiState.context?.isSummerTerm == true) {
                                StatusPill(
                                    text = "夏季学期",
                                    containerColor = UstbThemeExtras.colors.warningContainer,
                                    contentColor = UstbThemeExtras.colors.warning,
                                )
                            }
                        }
                    }
                    RefreshIconButton(
                        isRefreshing = uiState.isRefreshing,
                        onClick = onRefresh,
                    )
                }
            }

            // Quiet offline / error banner
            if (!uiState.bannerMessage.isNullOrBlank()) {
                item {
                    if (uiState.isOfflineFallback) {
                        val timeText = MainViewModel.formatSyncTime(uiState.scheduleUpdatedAtMs)
                        MinimalCard(
                            containerColor = MaterialTheme.colorScheme.surfaceContainer,
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = if (timeText != null) {
                                        "离线模式 · 本地缓存更新于 $timeText"
                                    } else {
                                        uiState.bannerMessage
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        MinimalErrorBanner(
                            message = uiState.bannerMessage,
                            onRetry = onRefresh,
                        )
                    }
                }
            }

            // Today's classes timeline
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionHeader(
                        title = "今日课程 · $dateHeader",
                        actionLabel = "周课表",
                        onAction = onOpenSchedule,
                    )
                    if (todayCourses.isEmpty()) {
                        MinimalEmptyState(
                            title = "今日暂无课程",
                            description = "可以安心自习或休息一下，点右上角可查看本周课表",
                            icon = MinimalIcons.ScheduleGrid,
                        )
                    } else {
                        MinimalCard(contentPadding = PaddingValues(vertical = 8.dp, horizontal = 14.dp)) {
                            todayCourses.forEachIndexed { idx, course ->
                                TodayCourseRow(
                                    course = course,
                                    onClick = onOpenSchedule,
                                )
                                if (idx < todayCourses.lastIndex) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 8.dp)
                                            .height(1.dp)
                                            .background(UstbThemeExtras.colors.hairline),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Two-column crisp metric cards (Official GPA & Upcoming Exam)
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    val gpaSummary = uiState.grades?.summary
                    MinimalCard(
                        modifier = Modifier.weight(1f),
                        onClick = onOpenGrades,
                    ) {
                        when {
                            !gpaSummary?.officialGpa.isNullOrBlank() -> {
                                MetricValue(
                                    label = "官方绩点",
                                    value = gpaSummary!!.officialGpa!!,
                                    accentColor = MaterialTheme.colorScheme.primary,
                                    caption = buildString {
                                        gpaSummary.earnedCredits?.let { append("已修 $it 学分") }
                                        gpaSummary.passedCourses?.let {
                                            if (isNotEmpty()) append(" · ")
                                            append("$it 门")
                                        }
                                        if (isEmpty()) append("点击查看明细")
                                    },
                                )
                            }
                            gpaSummary?.rank != null && gpaSummary.totalStudents != null -> {
                                MetricValue(
                                    label = "专业排名",
                                    value = "${gpaSummary.rank}/${gpaSummary.totalStudents}",
                                    accentColor = MaterialTheme.colorScheme.primary,
                                    caption = buildString {
                                        gpaSummary.rankPercent?.let { append("前 $it%") }
                                        gpaSummary.earnedCredits?.let {
                                            if (isNotEmpty()) append(" · ")
                                            append("$it 学分")
                                        }
                                        if (isEmpty()) append("点击查看明细")
                                    },
                                )
                            }
                            else -> {
                                MetricValue(
                                    label = "已修学分",
                                    value = gpaSummary?.earnedCredits ?: "--",
                                    accentColor = MaterialTheme.colorScheme.primary,
                                    caption = gpaSummary?.passedCourses?.let { "通过 $it 门" } ?: "点击查看明细",
                                )
                            }
                        }
                    }
                    MinimalCard(
                        modifier = Modifier.weight(1f),
                        onClick = onOpenExams,
                    ) {
                        if (nextExam != null) {
                            val (exam, days) = nextExam
                            val countdown = if (days == 0L) "今天" else "${days}天后"
                            MetricValue(
                                label = "近期考试",
                                value = countdown,
                                accentColor = if (days <= 3L) {
                                    UstbThemeExtras.colors.warning
                                } else {
                                    MaterialTheme.colorScheme.onSurface
                                },
                                caption = exam.courseName,
                            )
                        } else {
                            MetricValue(
                                label = "考试安排",
                                value = "${uiState.exams.size}",
                                caption = if (uiState.exams.isEmpty()) "暂无待考科目" else "本学期考试",
                            )
                        }
                    }
                }
            }

            // Compact academic services strip
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionHeader(title = "教务服务")
                    MinimalCard(contentPadding = PaddingValues(horizontal = 8.dp, vertical = 14.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                        ) {
                            ServiceShortcutItem(
                                label = "选课",
                                icon = MinimalIcons.CourseSelect,
                                onClick = onOpenCourseSelection,
                            )
                            ServiceShortcutItem(
                                label = "考试",
                                icon = MinimalIcons.ExamPaper,
                                onClick = onOpenExams,
                            )
                            ServiceShortcutItem(
                                label = "通知",
                                icon = Icons.Rounded.Notifications,
                                onClick = onOpenNotices,
                            )
                            ServiceShortcutItem(
                                label = "校历",
                                icon = MinimalIcons.CalendarMonth,
                                onClick = onOpenCalendar,
                            )
                            ServiceShortcutItem(
                                label = "培养方案",
                                icon = MinimalIcons.ProgressRing,
                                onClick = onOpenProgress,
                            )
                        }
                    }
                }
            }

            // Latest notices preview
            val topNotices = uiState.notices?.items.orEmpty().take(3)
            if (topNotices.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SectionHeader(
                            title = "最新教务通知",
                            actionLabel = "全部",
                            onAction = onOpenNotices,
                        )
                        MinimalCard(contentPadding = PaddingValues(vertical = 6.dp, horizontal = 14.dp)) {
                            topNotices.forEachIndexed { idx, notice ->
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable(onClick = onOpenNotices)
                                        .padding(vertical = 8.dp),
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        if (notice.isPinned) {
                                            StatusPill(
                                                text = "置顶",
                                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                                contentColor = MaterialTheme.colorScheme.primary,
                                            )
                                        }
                                        Text(
                                            text = notice.title,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.Medium,
                                            color = MaterialTheme.colorScheme.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        text = "${notice.sender} · ${notice.sentAt.take(16)}",
                                        style = MaterialTheme.typography.bodySmall.tabular(),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                if (idx < topNotices.lastIndex) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(1.dp)
                                            .background(UstbThemeExtras.colors.hairline),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            item { Spacer(Modifier.height(8.dp)) }
        }
    }
}

@Composable
private fun TodayCourseRow(
    course: ScheduleCourse,
    onClick: () -> Unit,
) {
    val tone = UstbThemeExtras.courseToneFor(course.courseCode.ifBlank { course.courseName })
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(
            modifier = Modifier.width(56.dp),
            horizontalAlignment = Alignment.Start,
        ) {
            Text(
                text = periodStartTime(course.startPeriod),
                style = MaterialTheme.typography.labelLarge.tabular(),
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = "${course.startPeriod}-${course.endPeriod}节",
                style = MaterialTheme.typography.labelSmall.tabular(),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Box(
            modifier = Modifier
                .width(3.dp)
                .height(38.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(tone.accent),
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = course.courseName,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            val subtitle = listOf(course.fullLocation, course.teacher)
                .filter { it.isNotBlank() }
                .joinToString(" · ")
            Text(
                text = subtitle.ifBlank { course.weekText },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun ServiceShortcutItem(
    label: String,
    icon: ImageVector,
    onClick: () -> Unit,
) {
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surfaceContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp),
            )
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

fun periodStartTime(period: Int): String = when (period) {
    1 -> "08:00"
    2 -> "08:50"
    3 -> "09:55"
    4 -> "10:45"
    5 -> "13:30"
    6 -> "14:20"
    7 -> "15:20"
    8 -> "16:10"
    9 -> "17:10"
    10 -> "18:00"
    11 -> "19:30"
    12 -> "20:20"
    else -> "第${period}节"
}
