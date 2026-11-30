package com.xichun.ustbmanager.feature.selection

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalErrorBanner
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.MinimalLoadingBox
import com.xichun.ustbmanager.core.designsystem.MinimalPageHeader
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.CourseSelectionRecord
import com.xichun.ustbmanager.core.model.PreflightResult
import com.xichun.ustbmanager.core.model.PreflightStatus

private val SELECTION_TABS = listOf("可选课程", "已选", "备选清单", "日志")

private sealed interface ConfirmAction {
    data class Select(val course: CourseSelectionRecord) : ConfirmAction
    data class Drop(val course: CourseSelectionRecord) : ConfirmAction
    data object SubmitCart : ConfirmAction
}

@Composable
fun CourseSelectionScreen(
    uiState: CourseSelectionUiState,
    onLoadContext: () -> Unit,
    onSelectMethod: (String) -> Unit,
    onKeywordChange: (String) -> Unit,
    onSelectCategory: (String) -> Unit,
    onPreflight: (CourseSelectionRecord) -> Unit,
    onSelectCourse: (CourseSelectionRecord) -> Unit,
    onAddToCart: (CourseSelectionRecord) -> Unit,
    onDropCourse: (CourseSelectionRecord) -> Unit,
    onRemoveFromCart: (CourseSelectionRecord) -> Unit,
    onSubmitCart: () -> Unit,
    onBack: () -> Unit,
) {
    var activeTab by remember { mutableIntStateOf(0) }
    var pendingConfirm by remember { mutableStateOf<ConfirmAction?>(null) }

    LaunchedEffect(Unit) {
        if (uiState.term == null && !uiState.isLoadingContext) {
            onLoadContext()
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            val termSubtitle = uiState.term?.let { "${it.year} 第${it.semester}学期 · 写操作前强制冲突预检" }
                ?: "动态同步教务系统选课方式与规则"
            MinimalPageHeader(
                title = "选课中心",
                subtitle = termSubtitle,
                onBack = onBack,
                trailing = {
                    RefreshIconButton(
                        isRefreshing = uiState.isLoadingContext || uiState.isSearching,
                        onClick = onLoadContext,
                    )
                },
            )
        }

        if (!uiState.feedbackMessage.isNullOrBlank()) {
            item {
                if (uiState.isFeedbackError) {
                    MinimalErrorBanner(
                        message = uiState.feedbackMessage,
                        actionLabel = "刷新",
                        onRetry = onLoadContext,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                } else {
                    MinimalCard(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        containerColor = UstbThemeExtras.colors.positiveContainer,
                        borderColor = UstbThemeExtras.colors.positive.copy(alpha = 0.25f),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = uiState.feedbackMessage,
                            style = MaterialTheme.typography.bodySmall,
                            color = UstbThemeExtras.colors.positive,
                        )
                    }
                }
            }
        }

        if (uiState.announcements.isNotEmpty()) {
            item {
                val first = uiState.announcements.first()
                MinimalCard(
                    modifier = Modifier.padding(horizontal = 16.dp),
                    containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                    borderColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.2f),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                ) {
                    Text(
                        text = first.title,
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                    if (first.content.isNotBlank()) {
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = first.content,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                        )
                    }
                }
            }
        }

        if (uiState.methods.isNotEmpty()) {
            item {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(uiState.methods, key = { it.code }) { method ->
                        val selected = method.code == uiState.selectedMethodCode
                        Surface(
                            onClick = { onSelectMethod(method.code) },
                            shape = RoundedCornerShape(999.dp),
                            color = if (selected) {
                                MaterialTheme.colorScheme.primary
                            } else {
                                MaterialTheme.colorScheme.surface
                            },
                            border = if (selected) null else BorderStroke(
                                1.dp,
                                MaterialTheme.colorScheme.outlineVariant,
                            ),
                        ) {
                            Text(
                                text = method.name,
                                style = MaterialTheme.typography.labelMedium,
                                color = if (selected) {
                                    MaterialTheme.colorScheme.onPrimary
                                } else {
                                    MaterialTheme.colorScheme.onSurfaceVariant
                                },
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
            }
        }

        item {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
            ) {
                Row(
                    modifier = Modifier.padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    SELECTION_TABS.forEachIndexed { idx, label ->
                        val selected = idx == activeTab
                        val badge = when (idx) {
                            1 -> if (uiState.selectedCourses.isNotEmpty()) " (${uiState.selectedCourses.size})" else ""
                            2 -> if (uiState.cartCourses.isNotEmpty()) " (${uiState.cartCourses.size})" else ""
                            else -> ""
                        }
                        Surface(
                            onClick = { activeTab = idx },
                            shape = RoundedCornerShape(9.dp),
                            color = if (selected) {
                                MaterialTheme.colorScheme.surface
                            } else {
                                MaterialTheme.colorScheme.surfaceContainer
                            },
                            modifier = Modifier.weight(1f),
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 8.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = "$label$badge",
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (selected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        if (uiState.isLoadingContext && uiState.term == null) {
            item { MinimalLoadingBox("正在加载选课配置…") }
            return@LazyColumn
        }

        when (activeTab) {
            0 -> {
                item {
                    OutlinedTextField(
                        value = uiState.keyword,
                        onValueChange = onKeywordChange,
                        placeholder = { Text("搜索课程名称、教师或课程代码", style = MaterialTheme.typography.bodyMedium) },
                        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                        trailingIcon = {
                            if (uiState.keyword.isNotEmpty()) {
                                IconButton(onClick = { onKeywordChange("") }) {
                                    Icon(Icons.Rounded.Close, contentDescription = "清除")
                                }
                            }
                        },
                        singleLine = true,
                        shape = RoundedCornerShape(14.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedContainerColor = MaterialTheme.colorScheme.surface,
                            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                            focusedBorderColor = MaterialTheme.colorScheme.primary,
                            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp),
                    )
                }

                if (uiState.categories.isNotEmpty()) {
                    item {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            item {
                                FilterChipPill(
                                    label = "全部类别",
                                    selected = uiState.selectedCategoryCode.isEmpty(),
                                    onClick = { onSelectCategory("") },
                                )
                            }
                            items(uiState.categories, key = { it.code }) { cat ->
                                FilterChipPill(
                                    label = cat.name,
                                    selected = uiState.selectedCategoryCode == cat.code,
                                    onClick = { onSelectCategory(cat.code) },
                                )
                            }
                        }
                    }
                }

                if (uiState.isSearching && uiState.availableCourses.isEmpty()) {
                    item { MinimalLoadingBox("正在查询可选课程…") }
                } else if (uiState.availableCourses.isEmpty()) {
                    item {
                        MinimalEmptyState(
                            title = if (uiState.methods.isEmpty()) "当前不在选课开放时段" else "暂无符合条件的课程",
                            description = "请切换选课方式或调整关键词后重试",
                            icon = MinimalIcons.CourseSelect,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                } else {
                    items(uiState.availableCourses, key = { it.actionId }) { course ->
                        CourseSelectionCard(
                            course = course,
                            preflight = uiState.preflightMap[course.actionId],
                            busy = uiState.isMutating,
                            primaryActionLabel = "选课",
                            secondaryActionLabel = "加备选",
                            onPreflight = { onPreflight(course) },
                            onPrimaryAction = { pendingConfirm = ConfirmAction.Select(course) },
                            onSecondaryAction = { onAddToCart(course) },
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                }
            }

            1 -> {
                if (uiState.selectedCourses.isEmpty()) {
                    item {
                        MinimalEmptyState(
                            title = "暂无已选课程",
                            description = "在「可选课程」中预检无冲突后即可选课",
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                } else {
                    items(uiState.selectedCourses, key = { it.actionId }) { course ->
                        CourseSelectionCard(
                            course = course,
                            preflight = null,
                            busy = uiState.isMutating,
                            primaryActionLabel = "退课",
                            primaryDestructive = true,
                            secondaryActionLabel = null,
                            onPreflight = null,
                            onPrimaryAction = { pendingConfirm = ConfirmAction.Drop(course) },
                            onSecondaryAction = null,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                }
            }

            2 -> {
                if (uiState.cartCourses.isEmpty()) {
                    item {
                        MinimalEmptyState(
                            title = "备选清单为空",
                            description = "可先将意向课程加入备选清单，再统一提交",
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                } else {
                    item {
                        Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                            Button(
                                onClick = { pendingConfirm = ConfirmAction.SubmitCart },
                                enabled = !uiState.isMutating,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("提交全部备选课程（${uiState.cartCourses.size}）")
                            }
                        }
                    }
                    items(uiState.cartCourses, key = { it.actionId }) { course ->
                        CourseSelectionCard(
                            course = course,
                            preflight = null,
                            busy = uiState.isMutating,
                            primaryActionLabel = "移除",
                            primaryDestructive = true,
                            secondaryActionLabel = null,
                            onPreflight = null,
                            onPrimaryAction = { onRemoveFromCart(course) },
                            onSecondaryAction = null,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                }
            }

            3 -> {
                if (uiState.logs.isEmpty()) {
                    item {
                        MinimalEmptyState(
                            title = "暂无选课日志",
                            description = "本学期暂无操作记录",
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                } else {
                    items(uiState.logs, key = { it.id }) { log ->
                        MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = log.courseName,
                                    style = MaterialTheme.typography.titleMedium,
                                    modifier = Modifier.weight(1f),
                                )
                                StatusPill(text = log.actionName.ifBlank { "操作" })
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(
                                text = listOf(log.operatedAt, log.message).filter { it.isNotBlank() }.joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall.tabular(),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }

    pendingConfirm?.let { action ->
        val (title, body, confirmLabel, destructive) = when (action) {
            is ConfirmAction.Select -> Quadruple(
                "确认选课",
                "即将提交选课：${action.course.courseName}（${action.course.teacher}）。提交前将自动执行冲突预检。",
                "确认选课",
                false,
            )
            is ConfirmAction.Drop -> Quadruple(
                "确认退课",
                "即将退选课程：${action.course.courseName}。退课会直接同步到学校教务系统，请确认。",
                "确认退课",
                true,
            )
            ConfirmAction.SubmitCart -> Quadruple(
                "确认提交备选清单",
                "即将把备选清单中的 ${uiState.cartCourses.size} 门课程提交至学校教务系统。",
                "确认提交",
                false,
            )
        }

        AlertDialog(
            onDismissRequest = { pendingConfirm = null },
            title = { Text(title) },
            text = { Text(body) },
            confirmButton = {
                Button(
                    onClick = {
                        pendingConfirm = null
                        when (action) {
                            is ConfirmAction.Select -> onSelectCourse(action.course)
                            is ConfirmAction.Drop -> onDropCourse(action.course)
                            ConfirmAction.SubmitCart -> onSubmitCart()
                        }
                    },
                    colors = if (destructive) {
                        ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.error,
                            contentColor = MaterialTheme.colorScheme.onError,
                        )
                    } else {
                        ButtonDefaults.buttonColors()
                    },
                ) {
                    Text(confirmLabel)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingConfirm = null }) {
                    Text("取消")
                }
            },
        )
    }
}

private data class Quadruple<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)

@Composable
private fun FilterChipPill(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            1.dp,
            if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
        ),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun CourseSelectionCard(
    course: CourseSelectionRecord,
    preflight: PreflightResult?,
    busy: Boolean,
    primaryActionLabel: String,
    primaryDestructive: Boolean = false,
    secondaryActionLabel: String?,
    onPreflight: (() -> Unit)?,
    onPrimaryAction: () -> Unit,
    onSecondaryAction: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    MinimalCard(modifier = modifier) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = course.courseName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Spacer(Modifier.height(2.dp))
                val meta = listOfNotNull(
                    course.teacher.takeIf { it.isNotBlank() },
                    course.category.takeIf { it.isNotBlank() && course.teacher.isBlank() },
                    course.credit.takeIf { it.isNotBlank() }?.let { "${it}学分" },
                    course.campus.takeIf { it.isNotBlank() },
                    course.courseCode.takeIf { it.isNotBlank() && course.teacher.isBlank() && course.campus.isBlank() },
                ).joinToString(" · ")
                Text(
                    text = meta.ifBlank { course.courseCode },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (course.capacity != null && course.selectedCount != null) {
                val full = course.selectedCount >= course.capacity
                StatusPill(
                    text = "${course.selectedCount}/${course.capacity}",
                    containerColor = if (full) {
                        MaterialTheme.colorScheme.errorContainer
                    } else {
                        MaterialTheme.colorScheme.surfaceContainer
                    },
                    contentColor = if (full) {
                        MaterialTheme.colorScheme.error
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                )
            } else if (course.statusText.isNotBlank()) {
                val isSelected = course.statusText.contains("已选")
                StatusPill(
                    text = course.statusText,
                    containerColor = if (isSelected) {
                        UstbThemeExtras.colors.positiveContainer
                    } else {
                        MaterialTheme.colorScheme.surfaceContainer
                    },
                    contentColor = if (isSelected) {
                        UstbThemeExtras.colors.positive
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                )
            }
        }

        if (course.scheduleText.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = course.scheduleText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        if (preflight != null) {
            Spacer(Modifier.height(8.dp))
            val (bg, fg, tag) = when (preflight.status) {
                PreflightStatus.CLEAR -> Triple(
                    UstbThemeExtras.colors.positiveContainer,
                    UstbThemeExtras.colors.positive,
                    "无冲突",
                )
                PreflightStatus.CONFLICT -> Triple(
                    UstbThemeExtras.colors.warningContainer,
                    UstbThemeExtras.colors.warning,
                    "冲突提示",
                )
                PreflightStatus.BLOCKED -> Triple(
                    MaterialTheme.colorScheme.errorContainer,
                    MaterialTheme.colorScheme.error,
                    "禁止操作",
                )
                PreflightStatus.UNKNOWN -> Triple(
                    MaterialTheme.colorScheme.surfaceContainer,
                    MaterialTheme.colorScheme.onSurfaceVariant,
                    "状态未知",
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                StatusPill(text = tag, containerColor = bg, contentColor = fg)
                Text(
                    text = preflight.message,
                    style = MaterialTheme.typography.bodySmall,
                    color = fg,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onPreflight != null) {
                TextButton(
                    onClick = onPreflight,
                    enabled = !busy,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Text("预检", style = MaterialTheme.typography.labelMedium)
                }
            }
            if (secondaryActionLabel != null && onSecondaryAction != null) {
                Spacer(Modifier.width(4.dp))
                OutlinedButton(
                    onClick = onSecondaryAction,
                    enabled = !busy,
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text(secondaryActionLabel, style = MaterialTheme.typography.labelMedium)
                }
            }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = onPrimaryAction,
                enabled = !busy,
                shape = RoundedCornerShape(10.dp),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                colors = if (primaryDestructive) {
                    ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError,
                    )
                } else {
                    ButtonDefaults.buttonColors()
                },
            ) {
                Text(primaryActionLabel, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}
