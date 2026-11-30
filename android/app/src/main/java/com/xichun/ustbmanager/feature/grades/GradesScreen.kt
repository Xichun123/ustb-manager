package com.xichun.ustbmanager.feature.grades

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.xichun.ustbmanager.core.designsystem.MetricValue
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.MinimalLoadingBox
import com.xichun.ustbmanager.core.designsystem.MinimalPageHeader
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.GradeItem
import com.xichun.ustbmanager.feature.main.MainUiState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GradesScreen(
    uiState: MainUiState,
    onRefresh: () -> Unit,
    onSelectGrade: (GradeItem) -> Unit,
    onDismissGradeDetail: () -> Unit,
) {
    var selectedTerm by remember { mutableStateOf("ALL") }
    var searchQuery by remember { mutableStateOf("") }

    val allGrades = uiState.grades?.items.orEmpty()
    val distinctTerms = remember(allGrades) {
        allGrades.map { it.termCode }.filter { it.isNotBlank() }.distinct().sortedDescending()
    }
    val filteredGrades = remember(allGrades, selectedTerm, searchQuery) {
        val q = searchQuery.trim()
        allGrades.filter { item ->
            val termMatch = selectedTerm == "ALL" || item.termCode == selectedTerm
            val queryMatch = q.isEmpty() ||
                item.courseName.contains(q, ignoreCase = true) ||
                item.courseCode.contains(q, ignoreCase = true)
            termMatch && queryMatch
        }
    }

    PullToRefreshBox(
        isRefreshing = uiState.isRefreshing,
        onRefresh = onRefresh,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                MinimalPageHeader(
                    title = "成绩与绩点",
                    subtitle = "点击任意课程可查看评分组成明细",
                    trailing = {
                        RefreshIconButton(
                            isRefreshing = uiState.isRefreshing,
                            onClick = onRefresh,
                        )
                    },
                )
            }

            // Official GPA summary card (strictly official BYYT GPA only)
            item {
                val summary = uiState.grades?.summary
                MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        MetricValue(
                            label = "官方 GPA",
                            value = summary?.officialGpa ?: "--",
                            accentColor = MaterialTheme.colorScheme.primary,
                            caption = if (summary != null && summary.officialGpa == null) "教务暂未公布" else null,
                            modifier = Modifier.weight(1f),
                        )
                        MetricValue(
                            label = "已获学分",
                            value = summary?.earnedCredits ?: "--",
                            modifier = Modifier.weight(1f),
                        )
                        MetricValue(
                            label = "通过门数",
                            value = summary?.passedCourses?.toString() ?: "--",
                            modifier = Modifier.weight(1f),
                        )
                    }
                    if (summary?.rank != null && summary.totalStudents != null) {
                        Spacer(Modifier.height(12.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(1.dp)
                                .background(UstbThemeExtras.colors.hairline),
                        )
                        Spacer(Modifier.height(10.dp))
                        val pct = summary.rankPercent?.let { "（前 $it%）" }.orEmpty()
                        Text(
                            text = "教务统计排名：第 ${summary.rank} / ${summary.totalStudents} 名$pct",
                            style = MaterialTheme.typography.bodySmall.tabular(),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // Minimal search bar
            item {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = {
                        Text(
                            "搜索课程名称或代码",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    leadingIcon = {
                        Icon(
                            imageVector = Icons.Rounded.Search,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { searchQuery = "" }) {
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

            // Term filter strip
            if (distinctTerms.isNotEmpty()) {
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        item {
                            TermFilterPill(
                                label = "全部 (${allGrades.size})",
                                selected = selectedTerm == "ALL",
                                onClick = { selectedTerm = "ALL" },
                            )
                        }
                        items(distinctTerms) { term ->
                            TermFilterPill(
                                label = term,
                                selected = selectedTerm == term,
                                onClick = { selectedTerm = term },
                            )
                        }
                    }
                }
            }

            if (filteredGrades.isEmpty()) {
                item {
                    MinimalEmptyState(
                        title = if (allGrades.isEmpty()) "暂无成绩数据" else "未找到匹配课程",
                        description = if (allGrades.isEmpty()) {
                            "下拉或点击右上角刷新同步最新成绩"
                        } else {
                            "试试切换学期或调整搜索关键词"
                        },
                        icon = MinimalIcons.GraduationCap,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            } else {
                items(filteredGrades, key = { "${it.id}_${it.courseCode}_${it.termCode}" }) { grade ->
                    GradeRowCard(
                        grade = grade,
                        onClick = { onSelectGrade(grade) },
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            }
        }
    }

    // Grade detail & components bottom sheet
    uiState.gradeComponentsState?.let { detail ->
        ModalBottomSheet(
            onDismissRequest = onDismissGradeDetail,
            containerColor = MaterialTheme.colorScheme.surface,
        ) {
            val grade = detail.grade
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = grade.courseName,
                            style = MaterialTheme.typography.headlineSmall,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Spacer(Modifier.height(3.dp))
                        val meta = listOfNotNull(
                            grade.termCode.takeIf { it.isNotBlank() },
                            grade.credit?.let { "${it} 学分" },
                            grade.nature.takeIf { it.isNotBlank() },
                            grade.attempt.takeIf { it.isNotBlank() },
                        ).joinToString(" · ")
                        Text(
                            text = meta,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text(
                        text = grade.score.ifBlank { "--" },
                        style = MaterialTheme.typography.headlineMedium.tabular(),
                        color = scoreColor(grade),
                    )
                }

                if (grade.rank != null && grade.totalStudents != null) {
                    StatusPill(
                        text = "单科排名：第 ${grade.rank} / ${grade.totalStudents} 名",
                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                        contentColor = MaterialTheme.colorScheme.primary,
                    )
                }

                Spacer(Modifier.height(4.dp))
                Text(
                    text = "评分组成明细",
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                when {
                    detail.loading -> MinimalLoadingBox("正在获取评分组成…")
                    detail.items.isNotEmpty() -> {
                        MinimalCard(
                            containerColor = MaterialTheme.colorScheme.surfaceContainer,
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                        ) {
                            detail.items.forEachIndexed { idx, comp ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = comp.name,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.Medium,
                                        )
                                        Text(
                                            text = "占比 ${comp.weightPercent}% · 满分 ${comp.maxScore}",
                                            style = MaterialTheme.typography.bodySmall.tabular(),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text(
                                        text = comp.score,
                                        style = MaterialTheme.typography.titleMedium.tabular(),
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                }
                                if (idx < detail.items.lastIndex) {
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
                    else -> {
                        MinimalCard(
                            containerColor = MaterialTheme.colorScheme.surfaceContainer,
                            contentPadding = PaddingValues(14.dp),
                        ) {
                            Text(
                                text = detail.error ?: "暂无评分组成明细",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TermFilterPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        color = if (selected) {
            MaterialTheme.colorScheme.primary
        } else {
            MaterialTheme.colorScheme.surface
        },
        border = if (selected) null else androidx.compose.foundation.BorderStroke(
            1.dp,
            MaterialTheme.colorScheme.outlineVariant,
        ),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.tabular(),
            color = if (selected) {
                MaterialTheme.colorScheme.onPrimary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
        )
    }
}

@Composable
private fun GradeRowCard(
    grade: GradeItem,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    MinimalCard(
        modifier = modifier,
        onClick = onClick,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = grade.courseName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                val caption = listOfNotNull(
                    grade.termCode.takeIf { it.isNotBlank() },
                    grade.credit?.let { "${it}学分" },
                    grade.nature.takeIf { it.isNotBlank() },
                    if (grade.rank != null && grade.totalStudents != null) {
                        "第${grade.rank}/${grade.totalStudents}名"
                    } else null,
                ).joinToString(" · ")
                Text(
                    text = caption,
                    style = MaterialTheme.typography.bodySmall.tabular(),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(12.dp))
            Text(
                text = grade.score.ifBlank { "--" },
                style = MaterialTheme.typography.titleLarge.tabular(),
                color = scoreColor(grade),
            )
        }
    }
}

@Composable
private fun scoreColor(grade: GradeItem) = when {
    grade.passed == false -> MaterialTheme.colorScheme.error
    (grade.score.toDoubleOrNull() ?: 0.0) >= 90.0 -> UstbThemeExtras.colors.positive
    else -> MaterialTheme.colorScheme.onSurface
}
