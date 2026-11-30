package com.xichun.ustbmanager.feature.academic

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xichun.ustbmanager.core.designsystem.MetricValue
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalErrorBanner
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.MinimalLoadingBox
import com.xichun.ustbmanager.core.designsystem.MinimalPageHeader
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.SectionHeader
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.ExamItem
import com.xichun.ustbmanager.core.model.NoticeItem
import com.xichun.ustbmanager.core.model.ProgressModuleNode
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Locale

@Composable
fun ExamsScreen(
    termCode: String,
    cachedExams: List<ExamItem>,
    detailState: AcademicDetailUiState,
    onLoad: (String) -> Unit,
    onBack: () -> Unit,
) {
    LaunchedEffect(termCode) {
        if (termCode.isNotBlank()) onLoad(termCode)
    }

    val exams = detailState.exams.ifEmpty { cachedExams }
    val today = remember { LocalDate.now() }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            MinimalPageHeader(
                title = "考试安排",
                subtitle = termCode.ifBlank { "当前学期" },
                onBack = onBack,
                trailing = {
                    RefreshIconButton(
                        isRefreshing = detailState.examsLoading,
                        onClick = { onLoad(termCode) },
                    )
                },
            )
        }

        if (!detailState.examsError.isNullOrBlank()) {
            item {
                MinimalErrorBanner(
                    message = detailState.examsError,
                    onRetry = { onLoad(termCode) },
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        if (exams.isEmpty() && detailState.examsLoading) {
            item { MinimalLoadingBox("正在加载考试安排…") }
        } else if (exams.isEmpty()) {
            item {
                MinimalEmptyState(
                    title = "本学期暂无考试安排",
                    description = "教务系统发布考场与座位信息后将自动同步",
                    icon = MinimalIcons.ExamPaper,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        } else {
            items(exams, key = { it.id }) { exam ->
                val daysLeft = remember(exam.date, today) {
                    runCatching { ChronoUnit.DAYS.between(today, LocalDate.parse(exam.date)) }.getOrNull()
                }
                MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = exam.courseName,
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = listOf(exam.examBatch, exam.courseCode)
                                    .filter { it.isNotBlank() }
                                    .joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (daysLeft != null) {
                            val (label, bg, fg) = when {
                                daysLeft < 0 -> Triple(
                                    "已结束",
                                    MaterialTheme.colorScheme.surfaceContainer,
                                    MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                daysLeft == 0L -> Triple(
                                    "今天",
                                    MaterialTheme.colorScheme.errorContainer,
                                    MaterialTheme.colorScheme.error,
                                )
                                daysLeft <= 3L -> Triple(
                                    "${daysLeft}天后",
                                    UstbThemeExtras.colors.warningContainer,
                                    UstbThemeExtras.colors.warning,
                                )
                                else -> Triple(
                                    "${daysLeft}天后",
                                    MaterialTheme.colorScheme.primaryContainer,
                                    MaterialTheme.colorScheme.primary,
                                )
                            }
                            StatusPill(text = label, containerColor = bg, contentColor = fg)
                        }
                    }

                    Spacer(Modifier.height(10.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(1.dp)
                            .background(UstbThemeExtras.colors.hairline),
                    )
                    Spacer(Modifier.height(10.dp))

                    val timeLine = listOfNotNull(
                        exam.dateLabel.takeIf { it.isNotBlank() },
                        exam.weekdayLabel.takeIf { it.isNotBlank() },
                        exam.timeRange.takeIf { it.isNotBlank() },
                    ).joinToString(" ")
                    Text(
                        text = "时间：$timeLine",
                        style = MaterialTheme.typography.bodySmall.tabular(),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Spacer(Modifier.height(4.dp))
                    val seatSuffix = exam.seatNumber?.takeIf { it.isNotBlank() }?.let { " · 座位 $it" }.orEmpty()
                    Text(
                        text = "地点：${exam.locationDisplay.ifBlank { "待定" }}$seatSuffix",
                        style = MaterialTheme.typography.bodySmall.tabular(),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (!exam.remark.isNullOrBlank()) {
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "备注：${exam.remark}",
                            style = MaterialTheme.typography.bodySmall,
                            color = UstbThemeExtras.colors.warning,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoticesScreen(
    detailState: AcademicDetailUiState,
    onLoad: (Boolean) -> Unit,
    onBack: () -> Unit,
) {
    var selectedNotice by remember { mutableStateOf<NoticeItem?>(null) }
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        onLoad(true)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            MinimalPageHeader(
                title = "通知公告",
                subtitle = "教务系统只读通知",
                onBack = onBack,
                trailing = {
                    RefreshIconButton(
                        isRefreshing = detailState.noticesLoading,
                        onClick = { onLoad(true) },
                    )
                },
            )
        }

        if (!detailState.noticesError.isNullOrBlank()) {
            item {
                MinimalErrorBanner(
                    message = detailState.noticesError,
                    onRetry = { onLoad(true) },
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        if (detailState.notices.isEmpty() && detailState.noticesLoading) {
            item { MinimalLoadingBox("正在加载通知列表…") }
        } else if (detailState.notices.isEmpty()) {
            item {
                MinimalEmptyState(
                    title = "暂无教务通知",
                    description = "点击右上角刷新查看最新公告",
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        } else {
            items(detailState.notices, key = { it.id }) { notice ->
                MinimalCard(
                    modifier = Modifier.padding(horizontal = 16.dp),
                    onClick = { selectedNotice = notice },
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
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (notice.plainPreview.isNotBlank()) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = notice.plainPreview,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = "${notice.sender} · ${notice.sentAt.take(16)}",
                            style = MaterialTheme.typography.labelSmall.tabular(),
                            color = UstbThemeExtras.colors.subtleText,
                        )
                        if (notice.hasAttachment) {
                            Text(
                                text = "含附件",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }

            if (detailState.noticesPage < detailState.noticesTotalPages) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        TextButton(
                            onClick = { onLoad(false) },
                            enabled = !detailState.noticesLoading,
                        ) {
                            Text(if (detailState.noticesLoading) "加载中…" else "加载更多通知")
                        }
                    }
                }
            }
        }
    }

    selectedNotice?.let { notice ->
        ModalBottomSheet(
            onDismissRequest = { selectedNotice = null },
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = notice.title,
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = "${notice.sender} · ${notice.sentAt}",
                    style = MaterialTheme.typography.bodySmall.tabular(),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(UstbThemeExtras.colors.hairline),
                )
                Text(
                    text = notice.plainPreview.ifBlank { "（无文字正文）" },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                if (!notice.externalUrl.isNullOrBlank()) {
                    TextButton(
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(notice.externalUrl)))
                            }
                        },
                    ) {
                        Text("打开原文链接")
                    }
                }
            }
        }
    }
}

@Composable
fun CalendarScreen(
    termCode: String,
    roleCode: String,
    detailState: AcademicDetailUiState,
    onLoadMonth: (String, Int, String) -> Unit,
    onBack: () -> Unit,
) {
    LaunchedEffect(termCode) {
        if (termCode.isNotBlank()) {
            onLoadMonth(termCode, detailState.calendarMonthNumber, roleCode)
        }
    }

    val snapshot = detailState.calendarMonth
    val monthNumber = detailState.calendarMonthNumber

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            MinimalPageHeader(
                title = "月度校历",
                subtitle = termCode.ifBlank { "当前学期" },
                onBack = onBack,
                trailing = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(
                            onClick = {
                                val prev = if (monthNumber <= 1) 12 else monthNumber - 1
                                onLoadMonth(termCode, prev, roleCode)
                            },
                            modifier = Modifier.size(34.dp),
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, contentDescription = "上月")
                        }
                        Text(
                            text = "${snapshot?.year ?: LocalDate.now().year}年${monthNumber}月",
                            style = MaterialTheme.typography.labelLarge.tabular(),
                        )
                        IconButton(
                            onClick = {
                                val next = if (monthNumber >= 12) 1 else monthNumber + 1
                                onLoadMonth(termCode, next, roleCode)
                            },
                            modifier = Modifier.size(34.dp),
                        ) {
                            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = "下月")
                        }
                    }
                },
            )
        }

        if (!detailState.calendarError.isNullOrBlank()) {
            item {
                MinimalErrorBanner(
                    message = detailState.calendarError,
                    onRetry = { onLoadMonth(termCode, monthNumber, roleCode) },
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        if (detailState.calendarLoading && snapshot == null) {
            item { MinimalLoadingBox("正在加载月度校历…") }
        } else if (snapshot == null || snapshot.days.isEmpty()) {
            item {
                MinimalEmptyState(
                    title = "该月暂无教学周数据",
                    description = "可切换相邻月份查看学期安排",
                    icon = MinimalIcons.CalendarMonth,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        } else {
            item {
                MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                    val headers = listOf("一", "二", "三", "四", "五", "六", "日")
                    Row(modifier = Modifier.fillMaxWidth()) {
                        headers.forEach { d ->
                            Text(
                                text = d,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    Spacer(Modifier.height(10.dp))

                    val cells = buildList {
                        repeat(snapshot.leadEmptyDays) { add(null) }
                        addAll(snapshot.days)
                    }
                    val rows = cells.chunked(7)
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        rows.forEach { row ->
                            Row(modifier = Modifier.fillMaxWidth()) {
                                for (i in 0 until 7) {
                                    val cell = row.getOrNull(i)
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .padding(2.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(
                                                if (cell?.isToday == true) {
                                                    MaterialTheme.colorScheme.primaryContainer
                                                } else {
                                                    MaterialTheme.colorScheme.surface
                                                },
                                            )
                                            .padding(vertical = 8.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        if (cell != null) {
                                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                                Text(
                                                    text = cell.dayOfMonth.toString(),
                                                    style = MaterialTheme.typography.bodyMedium.tabular(),
                                                    fontWeight = if (cell.isToday) FontWeight.SemiBold else FontWeight.Normal,
                                                    color = if (cell.isToday) {
                                                        MaterialTheme.colorScheme.primary
                                                    } else {
                                                        MaterialTheme.colorScheme.onSurface
                                                    },
                                                )
                                                Text(
                                                    text = cell.weekNumber?.let { "W$it" } ?: "",
                                                    style = MaterialTheme.typography.labelSmall.tabular(),
                                                    color = UstbThemeExtras.colors.subtleText,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ProgressScreen(
    studentId: String,
    termCode: String?,
    detailState: AcademicDetailUiState,
    onLoad: (String, String?) -> Unit,
    onBack: () -> Unit,
) {
    LaunchedEffect(studentId) {
        if (studentId.isNotBlank()) onLoad(studentId, termCode)
    }

    val snapshot = detailState.progress

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            MinimalPageHeader(
                title = "培养方案与学业警示",
                subtitle = "学分完成度与只读警示状态",
                onBack = onBack,
                trailing = {
                    RefreshIconButton(
                        isRefreshing = detailState.progressLoading,
                        onClick = { onLoad(studentId, termCode) },
                    )
                },
            )
        }

        if (!detailState.progressError.isNullOrBlank()) {
            item {
                MinimalErrorBanner(
                    message = detailState.progressError,
                    onRetry = { onLoad(studentId, termCode) },
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        }

        if (snapshot == null && detailState.progressLoading) {
            item { MinimalLoadingBox("正在加载培养方案进度…") }
        } else if (snapshot == null) {
            item {
                MinimalEmptyState(
                    title = "暂无培养方案数据",
                    description = "点击右上角刷新重新查询学业进度",
                    icon = MinimalIcons.ProgressRing,
                    modifier = Modifier.padding(horizontal = 16.dp),
                )
            }
        } else {
            // Overview card
            item {
                val ov = snapshot.overview
                MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        MetricValue(
                            label = "已修学分",
                            value = ov.completedCredits?.let { String.format(Locale.US, "%.1f", it) } ?: "--",
                            accentColor = MaterialTheme.colorScheme.primary,
                            caption = ov.requiredCredits?.let { "要求 ${String.format(Locale.US, "%.1f", it)}" },
                            modifier = Modifier.weight(1f),
                        )
                        MetricValue(
                            label = "已完成课程",
                            value = ov.completedCourses?.toString() ?: "--",
                            caption = ov.requiredCourses?.let { "共 $it 门" },
                            modifier = Modifier.weight(1f),
                        )
                        MetricValue(
                            label = "待修学分",
                            value = ov.remainingCredits?.let { String.format(Locale.US, "%.1f", it) } ?: "--",
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (ov.requiredCredits != null && ov.requiredCredits > 0 && ov.completedCredits != null) {
                        val ratio = (ov.completedCredits / ov.requiredCredits).toFloat().coerceIn(0f, 1f)
                        Spacer(Modifier.height(14.dp))
                        LinearProgressIndicator(
                            progress = { ratio },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(999.dp)),
                            color = MaterialTheme.colorScheme.primary,
                            trackColor = MaterialTheme.colorScheme.surfaceContainer,
                        )
                    }
                }
            }

            // Academic warning card (read-only)
            snapshot.warnings?.let { warning ->
                item {
                    MinimalCard(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        containerColor = if (warning.hasWarning) {
                            UstbThemeExtras.colors.warningContainer
                        } else {
                            UstbThemeExtras.colors.positiveContainer
                        },
                        borderColor = (if (warning.hasWarning) {
                            UstbThemeExtras.colors.warning
                        } else {
                            UstbThemeExtras.colors.positive
                        }).copy(alpha = 0.25f),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (warning.hasWarning) "存在学业警示记录" else "当前无学业警示",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = if (warning.hasWarning) {
                                        UstbThemeExtras.colors.warning
                                    } else {
                                        UstbThemeExtras.colors.positive
                                    },
                                )
                                Spacer(Modifier.height(3.dp))
                                Text(
                                    text = if (warning.hasWarning) {
                                        "未通过课程 ${warning.pendingCourses.size} 门 · 已核对 ${warning.resolvedCourses.size} 门（仅只读展示）"
                                    } else {
                                        "学期 ${warning.termCode} 学业状态正常"
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            // Modules list
            if (snapshot.modules.isNotEmpty()) {
                item {
                    SectionHeader(
                        title = "模块要求",
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
                items(flattenModules(snapshot.modules)) { (depth, node) ->
                    MinimalCard(
                        modifier = Modifier
                            .padding(horizontal = 16.dp)
                            .padding(start = (depth.coerceAtMost(2) * 12).dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = node.title,
                                    style = MaterialTheme.typography.titleMedium,
                                )
                                val creditLine = when {
                                    node.requiredCredits != null && node.requiredCredits > 0.0 -> {
                                        val done = node.completedCredits?.let { String.format(Locale.US, "%.1f", it) } ?: "0.0"
                                        "学分 $done / ${String.format(Locale.US, "%.1f", node.requiredCredits)}"
                                    }
                                    node.completedCredits != null -> {
                                        "已修 ${String.format(Locale.US, "%.1f", node.completedCredits)} 学分"
                                    }
                                    node.requiredCourses != null && node.requiredCourses > 0 -> {
                                        "课程 ${node.completedCourses ?: 0} / ${node.requiredCourses} 门"
                                    }
                                    else -> "进行中"
                                }
                                Text(
                                    text = creditLine,
                                    style = MaterialTheme.typography.bodySmall.tabular(),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            StatusPill(
                                text = if (node.passed) "已达标" else "进行中",
                                containerColor = if (node.passed) {
                                    UstbThemeExtras.colors.positiveContainer
                                } else {
                                    MaterialTheme.colorScheme.surfaceContainer
                                },
                                contentColor = if (node.passed) {
                                    UstbThemeExtras.colors.positive
                                } else {
                                    MaterialTheme.colorScheme.onSurfaceVariant
                                },
                            )
                        }
                    }
                }
            }

            // Category requirements
            if (snapshot.categories.isNotEmpty()) {
                item {
                    SectionHeader(
                        title = "课程类别学分",
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
                items(snapshot.categories) { cat ->
                    MinimalCard(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(text = cat.categoryName, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                            val done = cat.completedCredits?.let { String.format(Locale.US, "%.1f", it) } ?: "--"
                            val req = cat.requiredCredits?.let { String.format(Locale.US, "%.1f", it) } ?: "--"
                            Text(
                                text = "$done / $req 学分",
                                style = MaterialTheme.typography.bodySmall.tabular(),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun flattenModules(
    nodes: List<ProgressModuleNode>,
    depth: Int = 0,
): List<Pair<Int, ProgressModuleNode>> = buildList {
    for (node in nodes) {
        if (depth == 0 && node.title.trim() == "无" && node.children.isNotEmpty()) {
            addAll(flattenModules(node.children, 0))
        } else {
            add(depth to node)
            addAll(flattenModules(node.children, depth + 1))
        }
    }
}
