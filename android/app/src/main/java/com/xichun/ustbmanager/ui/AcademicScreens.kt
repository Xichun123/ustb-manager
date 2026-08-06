package com.xichun.ustbmanager.ui

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.horizontalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.core.text.HtmlCompat
import com.xichun.ustbmanager.AcademicUiState
import com.xichun.ustbmanager.AcademicViewModel
import com.xichun.ustbmanager.data.AcademicProgressCourse
import com.xichun.ustbmanager.data.AcademicProgressData
import com.xichun.ustbmanager.data.AcademicProgressModule
import com.xichun.ustbmanager.data.CalendarMonth
import com.xichun.ustbmanager.data.DashboardData
import com.xichun.ustbmanager.data.Notice
import java.time.LocalDate
import java.time.YearMonth

enum class ServiceDestination(val title: String) {
    Exams("考试安排"),
    Notices("通知公告"),
    Calendar("校历"),
    Progress("学业进度"),
    Wifi("校园网"),
    Profile("个人信息"),
}

private data class ServiceItem(
    val destination: ServiceDestination,
    val description: String,
    val icon: ImageVector,
)

private val serviceItems = listOf(
    ServiceItem(ServiceDestination.Exams, "当前学期考试时间、地点和座位", Icons.AutoMirrored.Filled.List),
    ServiceItem(ServiceDestination.Notices, "教务处通知和系统公告", Icons.AutoMirrored.Filled.List),
    ServiceItem(ServiceDestination.Calendar, "按月查看教学周安排", Icons.Default.DateRange),
    ServiceItem(ServiceDestination.Progress, "培养方案、学分要求与学业警示", Icons.Default.Star),
    ServiceItem(ServiceDestination.Wifi, "流量、设备、账单与充值明细", Icons.Default.Settings),
    ServiceItem(ServiceDestination.Profile, "学生信息与登录管理", Icons.Default.Person),
)

@Composable
fun ServicesScreen(data: DashboardData, onOpen: (ServiceDestination) -> Unit) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text("服务", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                data.profile.name.ifBlank { data.profile.studentId },
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        items(serviceItems, key = { it.destination.name }) { item ->
            Card(
                modifier = Modifier.fillMaxWidth().clickable { onOpen(item.destination) },
                shape = RoundedCornerShape(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Box(
                        modifier = Modifier.size(44.dp).background(
                            MaterialTheme.colorScheme.secondaryContainer,
                            RoundedCornerShape(8.dp),
                        ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(item.icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(item.destination.title, fontWeight = FontWeight.SemiBold)
                        Text(
                            item.description,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text("›", style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.outline)
                }
            }
        }
    }
}

@Composable
fun AcademicFeatureScreen(
    destination: ServiceDestination,
    dashboard: DashboardData,
    viewModel: AcademicViewModel,
    onSessionExpired: () -> Unit,
) {
    val state = viewModel.state
    LaunchedEffect(dashboard.profile.studentId, dashboard.context.term) {
        viewModel.load(dashboard.profile.studentId, dashboard.context.term)
    }
    LaunchedEffect(state.sessionExpired) {
        if (state.sessionExpired) onSessionExpired()
    }

    when {
        state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        state.error != null && state.notices == null && state.calendar == null && state.progress == null -> {
            Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(state.error, color = MaterialTheme.colorScheme.error)
                    Button(onClick = viewModel::refresh) { Text("重试") }
                }
            }
        }
        else -> when (destination) {
            ServiceDestination.Notices -> NoticesScreen(state, viewModel::loadNoticePage)
            ServiceDestination.Calendar -> CalendarScreen(state, viewModel::selectMonth)
            ServiceDestination.Progress -> ProgressScreen(state.progress)
            else -> Unit
        }
    }
}

@Composable
private fun NoticesScreen(state: AcademicUiState, onPage: (Int) -> Unit) {
    val page = state.notices
    var selected by remember { mutableStateOf<Notice?>(null) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Column {
                    Text("通知公告", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(
                        "共 ${page?.total ?: 0} 条",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (state.refreshing) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
            }
        }
        if (page == null || page.items.isEmpty()) {
            item { EmptyCard("暂无通知公告") }
        } else {
            items(page.items, key = { it.id + it.sentAt }) { notice ->
                NoticeCard(notice) { selected = notice }
            }
            item {
                val maxPage = ((page.total + page.pageSize - 1) / page.pageSize).coerceAtLeast(1)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedButton(onClick = { onPage(page.page - 1) }, enabled = page.page > 1 && !state.refreshing) {
                        Text("上一页")
                    }
                    Text("${page.page} / $maxPage")
                    OutlinedButton(onClick = { onPage(page.page + 1) }, enabled = page.page < maxPage && !state.refreshing) {
                        Text("下一页")
                    }
                }
            }
        }
    }
    selected?.let { NoticeDialog(it) { selected = null } }
}

@Composable
private fun NoticeCard(notice: Notice, onClick: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick),
        shape = RoundedCornerShape(8.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (notice.isPinned) Text("置顶", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold)
                Text(
                    notice.title.ifBlank { "无标题通知" },
                    modifier = Modifier.weight(1f),
                    fontWeight = if (notice.isRead) FontWeight.Medium else FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                listOf(notice.sender, notice.sentAt).filter(String::isNotBlank).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (notice.hasAttachment) Text("含附件", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun NoticeDialog(notice: Notice, onDismiss: () -> Unit) {
    val context = LocalContext.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(notice.title.ifBlank { "通知详情" }) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    Text(
                        listOf(notice.sender, notice.sentAt).filter(String::isNotBlank).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                item {
                    Text(
                        HtmlCompat.fromHtml(notice.content, HtmlCompat.FROM_HTML_MODE_LEGACY).toString()
                            .trim().ifBlank { "暂无正文" },
                    )
                }
            }
        },
        confirmButton = {
            if (notice.externalUrl != null) {
                TextButton(onClick = {
                    context.startActivity(Intent(Intent.ACTION_VIEW, notice.externalUrl.toUri()))
                }) { Text("查看原文") }
            } else {
                TextButton(onClick = onDismiss) { Text("关闭") }
            }
        },
        dismissButton = if (notice.externalUrl != null) {
            { TextButton(onClick = onDismiss) { Text("关闭") } }
        } else null,
    )
}

@Composable
private fun CalendarScreen(state: AcademicUiState, onMonth: (Int) -> Unit) {
    val calendar = state.calendar
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Column {
                    Text("校历", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(calendar?.term ?: state.term, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (state.refreshing) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
            }
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                (1..12).forEach { month ->
                    FilterChip(
                        selected = state.selectedMonth == month,
                        onClick = { onMonth(month) },
                        label = { Text("${month}月") },
                        enabled = !state.refreshing,
                    )
                }
            }
        }
        if (calendar == null || calendar.year == null) {
            item { EmptyCard("该月暂无校历数据") }
        } else {
            item { CalendarGrid(calendar) }
            val weekGroups = calendar.dates.groupBy { it.week }
            items(weekGroups.entries.toList(), key = { it.key ?: -1 }) { (week, dates) ->
                Card(shape = RoundedCornerShape(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(week?.let { "第 $it 教学周" } ?: "非教学周", fontWeight = FontWeight.SemiBold)
                        Text("${dates.size} 天", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun CalendarGrid(calendar: CalendarMonth) {
    val yearMonth = YearMonth.of(requireNotNull(calendar.year), calendar.month)
    val firstOffset = yearMonth.atDay(1).dayOfWeek.value - 1
    val weekByDay = calendar.dates.associate { LocalDate.parse(it.date).dayOfMonth to it.week }
    val totalCells = firstOffset + yearMonth.lengthOfMonth()
    val rows = (totalCells + 6) / 7
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth()) {
            listOf("一", "二", "三", "四", "五", "六", "日").forEach { label ->
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        repeat(rows) { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(7) { column ->
                    val day = row * 7 + column - firstOffset + 1
                    if (day in 1..yearMonth.lengthOfMonth()) {
                        val week = weekByDay[day]
                        val isToday = runCatching { yearMonth.atDay(day) == LocalDate.now() }.getOrDefault(false)
                        Box(
                            modifier = Modifier.weight(1f).aspectRatio(1f).background(
                                when {
                                    isToday -> MaterialTheme.colorScheme.primaryContainer
                                    week != null -> MaterialTheme.colorScheme.secondaryContainer
                                    else -> MaterialTheme.colorScheme.surfaceVariant
                                },
                                RoundedCornerShape(6.dp),
                            ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(day.toString(), fontWeight = if (isToday) FontWeight.Bold else FontWeight.Normal)
                                week?.let { Text("W$it", style = MaterialTheme.typography.labelSmall) }
                            }
                        }
                    } else {
                        Spacer(Modifier.weight(1f).aspectRatio(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun ProgressScreen(progress: AcademicProgressData?) {
    var selectedTab by remember { mutableIntStateOf(0) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text("学业进度", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text("培养方案完成情况", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        progress?.warning?.takeIf { it.hasWarning }?.let { warning ->
            item {
                Card(shape = RoundedCornerShape(8.dp)) {
                    Column(
                        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("学业警示 · ${warning.term}", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onErrorContainer)
                        Text(
                            "未获学分课程 ${warning.unearnedCourses.size} 门",
                            color = MaterialTheme.colorScheme.onErrorContainer,
                        )
                    }
                }
            }
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf("进度概览", "培养模块", "课程与分类", "警示详情").forEachIndexed { index, title ->
                    FilterChip(selected = selectedTab == index, onClick = { selectedTab = index }, label = { Text(title) })
                }
            }
        }
        if (progress == null) {
            item { EmptyCard("暂无学业进度数据") }
        } else when (selectedTab) {
            0 -> summaryItems(progress)
            1 -> moduleItems(progress.modules)
            2 -> courseItems(progress)
            else -> warningItems(progress)
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.summaryItems(progress: AcademicProgressData) {
    val summary = progress.summary
    item {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            InfoCard("要求学分", summary.requiredCredits.prettyOrDash(), Modifier.weight(1f))
            InfoCard("完成学分", summary.completedCredits.prettyOrDash(), Modifier.weight(1f))
        }
    }
    item {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            InfoCard("剩余学分", summary.remainingCredits.prettyOrDash(), Modifier.weight(1f))
            InfoCard(
                "专业排名",
                summary.majorRank?.toString() ?: "—",
                Modifier.weight(1f),
                summary.majorStudentCount?.let { "共 $it 人" },
            )
        }
    }
    item {
        val ratio = completion(summary.completedCredits, summary.requiredCredits)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                SectionTitle("总完成度")
                Text("${(ratio * 100).toInt()}%", fontWeight = FontWeight.SemiBold)
            }
            LinearProgressIndicator(progress = { ratio }, modifier = Modifier.fillMaxWidth().height(8.dp))
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.moduleItems(modules: List<AcademicProgressModule>) {
    val flattened = flattenModules(modules)
    if (flattened.isEmpty()) {
        item { EmptyCard("暂无培养模块要求") }
    } else {
        items(flattened, key = { (module, depth) -> "${module.id}:$depth" }) { (module, depth) ->
            Card(shape = RoundedCornerShape(8.dp)) {
                Column(
                    Modifier.fillMaxWidth().padding(start = (16 + depth * 16).dp, top = 14.dp, end = 16.dp, bottom = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(module.name.ifBlank { "未命名模块" }, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(module.passed.statusText(), color = module.passed.statusColor())
                    }
                    val ratio = completion(module.completedCredits, module.requiredCredits)
                    LinearProgressIndicator(progress = { ratio }, modifier = Modifier.fillMaxWidth())
                    Text(
                        "${module.completedCredits.prettyOrDash()} / ${module.requiredCredits.prettyOrDash()} 学分",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (module.remark.isNotBlank()) Text(module.remark, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.courseItems(progress: AcademicProgressData) {
    if (progress.categories.isNotEmpty()) {
        item { SectionTitle("学分类别") }
        items(progress.categories, key = { it.code + it.name }) { category ->
            Card(shape = RoundedCornerShape(8.dp)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(category.name.ifBlank { category.code }, fontWeight = FontWeight.SemiBold)
                    LinearProgressIndicator(
                        progress = { completion(category.completedCredits, category.requiredCredits) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        "${category.completedCredits.prettyOrDash()} / ${category.requiredCredits.prettyOrDash()} 学分",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
    }
    item { SectionTitle("课程要求", Modifier.padding(top = 8.dp)) }
    if (progress.courses.isEmpty()) {
        item { EmptyCard("暂无课程要求") }
    } else {
        items(progress.courses, key = { it.id + it.courseCode }) { ProgressCourseCard(it) }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.warningItems(progress: AcademicProgressData) {
    val warning = progress.warning
    item {
        Card(shape = RoundedCornerShape(8.dp)) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                LabelValue("学期", warning.term)
                HorizontalDivider()
                LabelValue("发布状态", if (warning.isPublished) "已发布" else "未发布")
                HorizontalDivider()
                LabelValue("确认状态", if (warning.isAcknowledged) "已确认" else "未确认")
                warning.countedCredits?.let {
                    HorizontalDivider()
                    LabelValue("计入学分", it.pretty())
                }
            }
        }
    }
    item { SectionTitle("未获学分课程") }
    if (warning.unearnedCourses.isEmpty()) {
        item { EmptyCard(if (warning.hasWarning) "暂无课程明细" else "当前没有学业警示") }
    } else {
        itemsIndexed(warning.unearnedCourses, key = { index, course -> course.courseCode + index }) { _, course ->
            Card(shape = RoundedCornerShape(8.dp)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(course.courseName, fontWeight = FontWeight.SemiBold)
                    Text(
                        listOf(course.score, course.credits?.let { "${it.pretty()} 学分" }.orEmpty(), course.term)
                            .filter(String::isNotBlank).joinToString(" · "),
                        color = MaterialTheme.colorScheme.error,
                    )
                    Text(
                        listOf(course.courseCategory, course.courseNature).filter(String::isNotBlank).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
    }
}

@Composable
private fun ProgressCourseCard(course: AcademicProgressCourse) {
    Card(shape = RoundedCornerShape(8.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(course.courseName, fontWeight = FontWeight.SemiBold)
                Text(
                    listOf(course.courseCode, course.moduleName, course.term).filter(String::isNotBlank).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(course.score.ifBlank { "—" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(course.credits?.let { "${it.pretty()} 学分" }.orEmpty(), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

private fun flattenModules(
    modules: List<AcademicProgressModule>,
    depth: Int = 0,
): List<Pair<AcademicProgressModule, Int>> = modules.flatMap { module ->
    listOf(module to depth) + flattenModules(module.children, depth + 1)
}

private fun completion(completed: Double?, required: Double?): Float {
    if (required == null || required <= 0) return 0f
    return ((completed ?: 0.0) / required).coerceIn(0.0, 1.0).toFloat()
}

private fun Double?.prettyOrDash(): String = this?.pretty() ?: "—"

@Composable
private fun Boolean?.statusColor(): Color = when (this) {
    true -> MaterialTheme.colorScheme.primary
    false -> MaterialTheme.colorScheme.error
    null -> MaterialTheme.colorScheme.onSurfaceVariant
}

private fun Boolean?.statusText(): String = when (this) {
    true -> "已完成"
    false -> "未完成"
    null -> ""
}
