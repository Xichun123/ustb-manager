package com.xichun.ustbmanager.feature.schedule

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.ScheduleCourse
import com.xichun.ustbmanager.feature.main.MainUiState
import com.xichun.ustbmanager.feature.today.periodStartTime
import java.time.LocalDate

private val WEEKDAY_LABELS = listOf("一", "二", "三", "四", "五", "六", "日")
private val PERIOD_SLOT_HEIGHT = 54.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScheduleScreen(
    uiState: MainUiState,
    onSelectWeek: (Int) -> Unit,
    onJumpCurrentWeek: () -> Unit,
    onSelectTerm: (String) -> Unit,
    onRefresh: () -> Unit,
) {
    var selectedCourse by remember { mutableStateOf<ScheduleCourse?>(null) }
    var showTermSheet by remember { mutableStateOf(false) }

    val selectedWeek = uiState.selectedWeek
    val totalWeeks = uiState.schedule?.totalWeeks?.coerceAtLeast(16) ?: 20
    val currentActualWeek = uiState.context?.currentWeek
    val isViewingActualWeek = uiState.selectedScheduleTerm == uiState.context?.teachingTermCode &&
        selectedWeek == currentActualWeek

    val visibleCourses = remember(uiState.schedule, selectedWeek) {
        uiState.schedule?.courses.orEmpty().filter { course ->
            course.weeks.isEmpty() || selectedWeek in course.weeks
        }
    }
    val maxPeriod = remember(visibleCourses) {
        maxOf(12, visibleCourses.maxOfOrNull { it.endPeriod } ?: 12)
    }
    val todayWeekday = remember { LocalDate.now().dayOfWeek.value }

    Column(modifier = Modifier.fillMaxSize()) {
        // Minimal clean top control bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "第 $selectedWeek 周",
                        style = MaterialTheme.typography.headlineSmall.tabular(),
                        color = MaterialTheme.colorScheme.onBackground,
                    )
                    if (!isViewingActualWeek && currentActualWeek != null) {
                        StatusPill(
                            text = "回本周",
                            containerColor = MaterialTheme.colorScheme.primaryContainer,
                            contentColor = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.clickable(onClick = onJumpCurrentWeek),
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                val termLabel = uiState.terms.firstOrNull { it.termCode == uiState.selectedScheduleTerm }?.displayName
                    ?: uiState.context?.takeIf { it.teachingTermCode == uiState.selectedScheduleTerm }?.teachingTermLabel
                    ?: uiState.selectedScheduleTerm.ifBlank { "当前学期" }
                Surface(
                    onClick = { if (uiState.terms.isNotEmpty()) showTermSheet = true },
                    shape = RoundedCornerShape(6.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                ) {
                    Text(
                        text = "$termLabel ▾",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }

            IconButton(
                onClick = { onSelectWeek(selectedWeek - 1) },
                enabled = selectedWeek > 1,
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                    contentDescription = "上一周",
                    tint = if (selectedWeek > 1) {
                        MaterialTheme.colorScheme.onSurface
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f)
                    },
                )
            }
            IconButton(
                onClick = { onSelectWeek(selectedWeek + 1) },
                enabled = selectedWeek < totalWeeks,
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                    contentDescription = "下一周",
                    tint = if (selectedWeek < totalWeeks) {
                        MaterialTheme.colorScheme.onSurface
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f)
                    },
                )
            }
            RefreshIconButton(
                isRefreshing = uiState.isRefreshing,
                onClick = onRefresh,
            )
        }

        // Weekday strip header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surface)
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(38.dp))
            WEEKDAY_LABELS.forEachIndexed { index, label ->
                val dayNum = index + 1
                val isToday = isViewingActualWeek && dayNum == todayWeekday
                Box(
                    modifier = Modifier.weight(1f),
                    contentAlignment = Alignment.Center,
                ) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (isToday) {
                            MaterialTheme.colorScheme.primaryContainer
                        } else {
                            MaterialTheme.colorScheme.surface
                        },
                    ) {
                        Text(
                            text = "周$label",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = if (isToday) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (isToday) {
                                MaterialTheme.colorScheme.primary
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp),
                        )
                    }
                }
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(1.dp)
                .background(UstbThemeExtras.colors.hairline),
        )

        if (uiState.schedule == null && !uiState.isRefreshing) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(16.dp),
                contentAlignment = Alignment.TopCenter,
            ) {
                MinimalEmptyState(
                    title = "暂无课表数据",
                    description = "下拉或点击右上角刷新同步当前学期课表",
                    icon = MinimalIcons.ScheduleGrid,
                    actionLabel = "立即刷新",
                    onAction = onRefresh,
                )
            }
        } else {
            // Scrollable timetable grid
            val scrollState = rememberScrollState()
            val gridHeight = PERIOD_SLOT_HEIGHT * maxPeriod
            val coursesByDay = remember(visibleCourses) { visibleCourses.groupBy { it.weekday } }

            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(scrollState)
                    .padding(bottom = 24.dp),
            ) {
                // Period axis column
                Column(modifier = Modifier.width(38.dp)) {
                    for (period in 1..maxPeriod) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(PERIOD_SLOT_HEIGHT),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = period.toString(),
                                    style = MaterialTheme.typography.labelMedium.tabular(),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(
                                    text = periodStartTime(period),
                                    fontSize = 9.sp,
                                    color = UstbThemeExtras.colors.subtleText,
                                )
                            }
                        }
                    }
                }

                // 7 day columns
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(gridHeight),
                ) {
                    // Subtle horizontal period dividers
                    Column(modifier = Modifier.fillMaxSize()) {
                        for (period in 1..maxPeriod) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(PERIOD_SLOT_HEIGHT),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.BottomStart)
                                        .fillMaxWidth()
                                        .height(0.5.dp)
                                        .background(UstbThemeExtras.colors.hairline.copy(alpha = 0.7f)),
                                )
                            }
                        }
                    }

                    Row(modifier = Modifier.fillMaxSize()) {
                        for (day in 1..7) {
                            val dayCourses = coursesByDay[day].orEmpty()
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight(),
                            ) {
                                dayCourses.forEach { course ->
                                    val span = (course.endPeriod - course.startPeriod + 1).coerceAtLeast(1)
                                    val topOffset = PERIOD_SLOT_HEIGHT * (course.startPeriod - 1)
                                    val blockHeight = PERIOD_SLOT_HEIGHT * span
                                    val tone = UstbThemeExtras.courseToneFor(
                                        course.courseCode.ifBlank { course.courseName },
                                    )

                                    Surface(
                                        onClick = { selectedCourse = course },
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .offset(y = topOffset)
                                            .height(blockHeight)
                                            .padding(horizontal = 2.dp, vertical = 2.dp),
                                        shape = RoundedCornerShape(9.dp),
                                        color = tone.container,
                                        border = BorderStroke(0.75.dp, tone.accent.copy(alpha = 0.3f)),
                                    ) {
                                        Row(modifier = Modifier.fillMaxSize()) {
                                            Box(
                                                modifier = Modifier
                                                    .width(3.dp)
                                                    .fillMaxHeight()
                                                    .background(tone.accent),
                                            )
                                            Column(
                                                modifier = Modifier
                                                    .fillMaxSize()
                                                    .padding(horizontal = 4.dp, vertical = 4.dp),
                                                verticalArrangement = Arrangement.SpaceBetween,
                                            ) {
                                                Text(
                                                    text = course.courseName,
                                                    fontSize = 11.sp,
                                                    lineHeight = 13.5.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = tone.content,
                                                    maxLines = if (span >= 2) 4 else 2,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                                if (course.location.isNotBlank()) {
                                                    Text(
                                                        text = course.location,
                                                        fontSize = 9.5.sp,
                                                        lineHeight = 11.5.sp,
                                                        color = tone.secondary,
                                                        maxLines = 2,
                                                        overflow = TextOverflow.Ellipsis,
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

    // Course detail bottom sheet
    selectedCourse?.let { course ->
        ModalBottomSheet(
            onDismissRequest = { selectedCourse = null },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = course.courseName,
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                if (course.courseCode.isNotBlank()) {
                    StatusPill(text = "课程代码 ${course.courseCode}")
                }
                Spacer(Modifier.height(4.dp))
                DetailInfoRow("上课时间", "周${WEEKDAY_LABELS.getOrElse(course.weekday - 1) { "" }} · ${course.periodText}")
                DetailInfoRow("周次安排", course.weekText.ifBlank { "全学期" })
                DetailInfoRow("授课教师", course.teacher.ifBlank { "待定" })
                DetailInfoRow("上课地点", course.fullLocation.ifBlank { "待定" })
            }
        }
    }

    // Term selector bottom sheet
    if (showTermSheet) {
        ModalBottomSheet(
            onDismissRequest = { showTermSheet = false },
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 24.dp),
            ) {
                Text(
                    text = "选择学期",
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                )
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    contentPadding = PaddingValues(vertical = 6.dp),
                ) {
                    items(uiState.terms, key = { it.termCode }) { term ->
                        val selected = term.termCode == uiState.selectedScheduleTerm
                        Surface(
                            onClick = {
                                showTermSheet = false
                                onSelectTerm(term.termCode)
                            },
                            shape = RoundedCornerShape(12.dp),
                            color = if (selected) {
                                MaterialTheme.colorScheme.primaryContainer
                            } else {
                                MaterialTheme.colorScheme.surface
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = term.displayName,
                                    style = MaterialTheme.typography.bodyLarge,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (selected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.onSurface
                                    },
                                    modifier = Modifier.weight(1f),
                                )
                                if (term.isCurrent) {
                                    StatusPill(text = "当前")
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
private fun DetailInfoRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.width(16.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            color = MaterialTheme.colorScheme.onSurface,
            textAlign = TextAlign.End,
        )
    }
}
