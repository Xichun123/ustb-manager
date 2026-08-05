package com.xichun.ustbmanager.ui

import android.Manifest
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import com.xichun.ustbmanager.CourseSelectionUiState
import com.xichun.ustbmanager.CourseSelectionViewModel
import com.xichun.ustbmanager.CourseViewMode
import com.xichun.ustbmanager.data.CourseReferenceOption
import com.xichun.ustbmanager.data.CourseSelectionLog
import com.xichun.ustbmanager.data.CourseSelectionRecord
import com.xichun.ustbmanager.data.CourseSnatchTask
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
fun CourseSelectionScreen(
    viewModel: CourseSelectionViewModel,
    onSessionExpired: () -> Unit,
) {
    val state = viewModel.state
    val snackbarHostState = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { viewModel.load() }
    LaunchedEffect(state.error) {
        state.error?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.consumeError()
        }
    }
    LaunchedEffect(state.message) {
        state.message?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.consumeMessage()
        }
    }
    LaunchedEffect(state.sessionExpired) {
        if (state.sessionExpired) onSessionExpired()
    }

    Box(Modifier.fillMaxSize()) {
        when {
            state.loading -> CircularProgressIndicator(Modifier.align(Alignment.Center))
            state.context == null -> Box(
                Modifier.fillMaxSize().padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Button(onClick = viewModel::load) { Text("重新加载选课信息") }
            }
            else -> CourseSelectionContent(state, viewModel)
        }
        SnackbarHost(snackbarHostState, Modifier.align(Alignment.BottomCenter))
    }

    state.preflightResult?.let { result ->
        AlertDialog(
            onDismissRequest = viewModel::dismissPreflight,
            title = {
                Text(
                    when (result.status) {
                        "clear" -> "可以选择"
                        "conflict" -> "存在时间冲突"
                        else -> "当前不可选择"
                    },
                )
            },
            text = {
                Text(
                    result.message.ifBlank {
                        if (result.allowed) "未检测到课程时间冲突" else "教务系统未返回详细原因"
                    },
                )
            },
            confirmButton = { TextButton(onClick = viewModel::dismissPreflight) { Text("关闭") } },
        )
    }
}

@Composable
private fun CourseSelectionContent(
    state: CourseSelectionUiState,
    viewModel: CourseSelectionViewModel,
) {
    var searchText by remember { mutableStateOf(state.keyword) }
    var details by remember { mutableStateOf<CourseSelectionRecord?>(null) }
    var confirmSelect by remember { mutableStateOf<CourseSelectionRecord?>(null) }
    var confirmDrop by remember { mutableStateOf<CourseSelectionRecord?>(null) }
    var confirmSubmit by remember { mutableStateOf(false) }
    var showSnatchDialog by remember { mutableStateOf(false) }
    val context = requireNotNull(state.context)
    val androidContext = LocalContext.current
    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    Text("选课", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(context.term.code, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (state.refreshing) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
            }
        }
        if (state.announcements.isNotEmpty()) {
            item {
                Card(shape = RoundedCornerShape(8.dp)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("选课公告", fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                        state.announcements.take(3).forEach { announcement ->
                            Text(
                                listOf(announcement.title, announcement.content).filter(String::isNotBlank).joinToString("："),
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 3,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
        state.snatchTask?.let { task ->
            item { SnatchTaskCard(task, viewModel::stopSnatchTask) }
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CourseViewMode.entries.forEach { mode ->
                    FilterChip(
                        selected = state.viewMode == mode,
                        onClick = { viewModel.selectView(mode) },
                        label = { Text(mode.label()) },
                        enabled = !state.refreshing,
                    )
                }
            }
        }
        if (state.viewMode in setOf(CourseViewMode.Available, CourseViewMode.Cart)) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    context.methods.forEach { method ->
                        FilterChip(
                            selected = state.method == method.code,
                            onClick = { viewModel.selectMethod(method.code) },
                            label = { Text(method.name) },
                            enabled = !state.refreshing,
                        )
                    }
                }
            }
        }
        if (state.viewMode == CourseViewMode.Selected) {
            item {
                OutlinedTextField(
                    value = searchText,
                    onValueChange = { searchText = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("课程名称、代码、教师或学院") },
                    singleLine = true,
                    trailingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                )
            }
        }
        if (state.viewMode == CourseViewMode.Available) {
            item {
                OutlinedTextField(
                    value = searchText,
                    onValueChange = {
                        searchText = it
                        if (it.isBlank()) viewModel.search("")
                    },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("课程名称、代码或教师") },
                    singleLine = true,
                    trailingIcon = {
                        IconButton(onClick = { viewModel.search(searchText) }) {
                            Icon(Icons.Default.Search, contentDescription = "搜索课程")
                        }
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { viewModel.search(searchText) }),
                )
            }
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OptionPicker("开课学院", state.college, context.colleges, viewModel::setCollege)
                    OptionPicker("课程类别", state.category, context.categories, viewModel::setCategory)
                    OptionPicker("校区", state.campus, context.campuses, viewModel::setCampus)
                    if (state.method.startsWith("zytzk")) {
                        OptionPicker(
                            "面向范围",
                            state.facing,
                            listOf(
                                CourseReferenceOption("0", "全部"),
                                CourseReferenceOption("1", "面向自己"),
                                CourseReferenceOption("-1", "不面向自己"),
                            ),
                            viewModel::setFacing,
                            includeAll = false,
                        )
                    }
                }
            }
            if (state.snatchCourses.isNotEmpty()) {
                item {
                    Button(
                        onClick = { showSnatchDialog = true },
                        modifier = Modifier.fillMaxWidth(),
                        enabled = state.snatchTask?.status !in setOf("scheduled", "running"),
                    ) { Text("创建定时选课任务（${state.snatchCourses.size} 门）") }
                }
            }
        }

        when (state.viewMode) {
            CourseViewMode.Selected -> {
                val visible = state.selected?.items.orEmpty().filterBy(searchText)
                if (visible.isEmpty()) item { EmptyCard("暂无已选课程") }
                items(visible, key = { it.courseId + (it.selectionId ?: "") }) { course ->
                    CourseSelectionCard(
                        course = course,
                        mode = state.viewMode,
                        busy = state.operationId == course.courseId,
                        onDetails = { details = course },
                        onDrop = { confirmDrop = course },
                    )
                }
            }
            CourseViewMode.Available -> {
                val available = state.available
                val visible = available?.items.orEmpty().filterNot { it.isSelected }
                item {
                    Text(
                        "共 ${available?.total ?: 0} 门可选课程",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (visible.isEmpty()) item { EmptyCard("当前条件下没有可选课程") }
                items(visible, key = { it.courseId + (it.selectionId ?: "") }) { course ->
                    CourseSelectionCard(
                        course = course,
                        mode = state.viewMode,
                        busy = state.operationId == course.courseId,
                        checked = state.snatchCourses.any { it.courseId == course.courseId },
                        onChecked = { viewModel.toggleSnatchCourse(course) },
                        onDetails = { details = course },
                        onPreflight = { viewModel.checkConflict(course) },
                        onSelect = { confirmSelect = course },
                        onCart = { viewModel.addToCart(course) },
                    )
                }
                available?.let { page ->
                    item {
                        val maxPage = ((page.total + page.pageSize - 1) / page.pageSize).coerceAtLeast(1)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            OutlinedButton(
                                onClick = { viewModel.selectPage(page.page - 1) },
                                enabled = page.page > 1 && !state.refreshing,
                            ) { Text("上一页") }
                            Text("${page.page} / $maxPage")
                            OutlinedButton(
                                onClick = { viewModel.selectPage(page.page + 1) },
                                enabled = page.page < maxPage && !state.refreshing,
                            ) { Text("下一页") }
                        }
                    }
                }
            }
            CourseViewMode.Cart -> {
                val cart = state.cart
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("${cart?.total ?: 0} 门 · ${cart?.totalCredits?.pretty() ?: "0"} 学分")
                        Button(
                            onClick = { confirmSubmit = true },
                            enabled = cart?.items?.isNotEmpty() == true && state.operationId == null,
                        ) { Text("提交购物车") }
                    }
                }
                if (cart?.items.isNullOrEmpty()) item { EmptyCard("购物车为空") }
                items(cart?.items.orEmpty(), key = { it.courseId + (it.selectionId ?: "") }) { course ->
                    CourseSelectionCard(
                        course = course,
                        mode = state.viewMode,
                        busy = state.operationId == course.courseId,
                        onDetails = { details = course },
                        onRemoveCart = { viewModel.removeFromCart(course) },
                    )
                }
            }
            CourseViewMode.Logs -> {
                if (state.logs.isEmpty()) item { EmptyCard("暂无选课操作记录") }
                items(state.logs, key = { it.id + it.operatedAt + it.courseCode }) { CourseLogCard(it) }
            }
        }
    }

    details?.let { course -> CourseDetailsDialog(course) { details = null } }
    confirmSelect?.let { course ->
        AlertDialog(
            onDismissRequest = { confirmSelect = null },
            title = { Text("确认选课") },
            text = { Text("确认选择“${course.courseName}”吗？教务系统将立即提交该操作。") },
            confirmButton = {
                Button(onClick = {
                    confirmSelect = null
                    viewModel.selectCourse(course)
                }) { Text("确认选课") }
            },
            dismissButton = { TextButton(onClick = { confirmSelect = null }) { Text("取消") } },
        )
    }
    confirmDrop?.let { course ->
        AlertDialog(
            onDismissRequest = { confirmDrop = null },
            title = { Text("确认退课") },
            text = { Text("确定退选“${course.courseName}”吗？提交后可能无法重新选中。") },
            confirmButton = {
                Button(onClick = {
                    confirmDrop = null
                    viewModel.dropCourse(course)
                }) { Text("确认退课") }
            },
            dismissButton = { TextButton(onClick = { confirmDrop = null }) { Text("取消") } },
        )
    }
    if (showSnatchDialog) {
        SnatchTaskDialog(
            courses = state.snatchCourses,
            onDismiss = { showSnatchDialog = false },
            onConfirm = { startAtMillis ->
                showSnatchDialog = false
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    ContextCompat.checkSelfPermission(androidContext, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) {
                    notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
                viewModel.createSnatchTask(startAtMillis)
            },
        )
    }
    if (confirmSubmit) {
        AlertDialog(
            onDismissRequest = { confirmSubmit = false },
            title = { Text("提交选课购物车") },
            text = { Text("将购物车中的全部课程提交到教务系统。提交前请再次核对课程和时间。") },
            confirmButton = {
                Button(onClick = {
                    confirmSubmit = false
                    viewModel.submitCart()
                }) { Text("确认提交") }
            },
            dismissButton = { TextButton(onClick = { confirmSubmit = false }) { Text("取消") } },
        )
    }
}

@Composable
private fun SnatchTaskCard(task: CourseSnatchTask, onStop: () -> Unit) {
    val active = task.status in setOf("scheduled", "running")
    Card(shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text("定时多课程任务", fontWeight = FontWeight.SemiBold)
                    Text(
                        task.status.snatchStatusLabel(),
                        color = when (task.status) {
                            "completed" -> MaterialTheme.colorScheme.primary
                            "failed", "completed_with_errors" -> MaterialTheme.colorScheme.error
                            else -> MaterialTheme.colorScheme.tertiary
                        },
                    )
                }
                if (active) OutlinedButton(onClick = onStop) { Text("停止") }
            }
            Text(
                "计划开始：${SNATCH_TIME_FORMAT.format(
                    LocalDateTime.ofInstant(
                        java.time.Instant.ofEpochMilli(task.startAtMillis),
                        ZoneId.systemDefault(),
                    ),
                )}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            task.items.forEach { item ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(item.courseName.ifBlank { item.courseCode }, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        when (item.status) {
                            "success" -> "成功"
                            "failed" -> "失败"
                            "retrying" -> "重试 ${item.attempts}"
                            else -> "等待"
                        },
                        color = when (item.status) {
                            "success" -> MaterialTheme.colorScheme.primary
                            "failed" -> MaterialTheme.colorScheme.error
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        },
                    )
                }
                if (item.message.isNotBlank()) {
                    Text(item.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (task.message.isNotBlank()) Text(task.message, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun SnatchTaskDialog(
    courses: List<CourseSelectionRecord>,
    onDismiss: () -> Unit,
    onConfirm: (Long) -> Unit,
) {
    val context = LocalContext.current
    var selected by remember {
        val now = LocalDateTime.now()
        val today = now.withHour(15).withMinute(0).withSecond(0).withNano(0)
        mutableStateOf(if (today.isAfter(now)) today else today.plusDays(1))
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("创建定时选课任务") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("到达设定时间后，未成功课程会持续重试；时间冲突或不符合条件的课程会直接停止尝试。")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        DatePickerDialog(
                            context,
                            { _, year, month, day -> selected = selected.withYear(year).withMonth(month + 1).withDayOfMonth(day) },
                            selected.year,
                            selected.monthValue - 1,
                            selected.dayOfMonth,
                        ).show()
                    }) { Text(selected.toLocalDate().toString()) }
                    OutlinedButton(onClick = {
                        TimePickerDialog(
                            context,
                            { _, hour, minute -> selected = selected.withHour(hour).withMinute(minute) },
                            selected.hour,
                            selected.minute,
                            true,
                        ).show()
                    }) { Text("%02d:%02d".format(selected.hour, selected.minute)) }
                }
                Text("已选择 ${courses.size} 门课程", fontWeight = FontWeight.SemiBold)
                courses.forEach { course ->
                    Text("${course.courseName} · ${course.teacher.ifBlank { "教师待定" }}", style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                onConfirm(selected.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli())
            }) { Text("创建任务") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } },
    )
}

@Composable
private fun CourseSelectionCard(
    course: CourseSelectionRecord,
    mode: CourseViewMode,
    busy: Boolean,
    checked: Boolean = false,
    onChecked: () -> Unit = {},
    onDetails: () -> Unit,
    onPreflight: () -> Unit = {},
    onSelect: () -> Unit = {},
    onDrop: () -> Unit = {},
    onCart: () -> Unit = {},
    onRemoveCart: () -> Unit = {},
) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onDetails),
        shape = RoundedCornerShape(8.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (mode == CourseViewMode.Available) {
                    Checkbox(checked = checked, onCheckedChange = { onChecked() }, enabled = !course.isSelected)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(course.courseName.ifBlank { course.courseCode }, fontWeight = FontWeight.SemiBold)
                    Text(
                        listOf(course.courseCode, course.teacher, course.college).filter(String::isNotBlank).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text("${course.credits.pretty()} 学分", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Medium)
            }
            val detailLine = listOf(course.scheduleTime, course.scheduleLocation, course.campus)
                .filter(String::isNotBlank).joinToString(" · ")
            if (detailLine.isNotBlank()) Text(detailLine, style = MaterialTheme.typography.bodySmall)
            if (course.capacity != null || course.selectedCount != null) {
                Text(
                    "实时容量 ${course.selectedCount ?: "—"} / ${course.capacity ?: "—"}",
                    style = MaterialTheme.typography.bodySmall,
                    color = quotaColor(course.selectedCount, course.capacity),
                )
            }
            if (course.lotteryStatus.isNotBlank()) {
                Text(course.lotteryStatus, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.tertiary)
            }
            HorizontalDivider()
            if (busy) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    when (mode) {
                        CourseViewMode.Selected -> OutlinedButton(onClick = onDrop) { Text("退课") }
                        CourseViewMode.Available -> {
                            OutlinedButton(onClick = onPreflight) { Text("冲突检测") }
                            OutlinedButton(onClick = onCart) { Text("加入购物车") }
                            Button(onClick = onSelect, enabled = !course.isSelected) {
                                Text(if (course.isSelected) "已选" else "选课")
                            }
                        }
                        CourseViewMode.Cart -> OutlinedButton(onClick = onRemoveCart) { Text("移出购物车") }
                        CourseViewMode.Logs -> Unit
                    }
                }
            }
        }
    }
}

@Composable
private fun CourseLogCard(log: CourseSelectionLog) {
    Card(shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(log.courseName.ifBlank { log.courseCode }, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(log.operation, color = MaterialTheme.colorScheme.primary)
            }
            Text(log.operatedAt, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (log.message.isNotBlank()) Text(log.message, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun CourseDetailsDialog(course: CourseSelectionRecord, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(course.courseName.ifBlank { "课程详情" }) },
        text = {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                item { LabelValue("课程代码", course.courseCode) }
                item { HorizontalDivider() }
                item { LabelValue("课程性质", course.courseNature) }
                item { HorizontalDivider() }
                item { LabelValue("课程类别", course.courseCategory) }
                item { HorizontalDivider() }
                item { LabelValue("教师", course.teacher) }
                item { HorizontalDivider() }
                item { LabelValue("开课学院", course.college) }
                item { HorizontalDivider() }
                item { LabelValue("校区", course.campus) }
                item { HorizontalDivider() }
                item { LabelValue("上课时间", course.scheduleTime) }
                item { HorizontalDivider() }
                item { LabelValue("上课地点", course.scheduleLocation) }
                item { HorizontalDivider() }
                item { LabelValue("实时容量", "${course.selectedCount ?: "—"} / ${course.capacity ?: "—"}") }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("关闭") } },
    )
}

@Composable
private fun OptionPicker(
    label: String,
    selectedCode: String,
    options: List<CourseReferenceOption>,
    onSelect: (String) -> Unit,
    includeAll: Boolean = true,
) {
    var open by remember { mutableStateOf(false) }
    val selected = options.firstOrNull { it.code == selectedCode }?.name
    OutlinedButton(onClick = { open = true }) { Text(selected ?: label) }
    if (open) {
        var query by remember { mutableStateOf("") }
        val visible = options.filter { query.isBlank() || it.name.contains(query, true) || it.code.contains(query, true) }
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(label) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (options.size > 8) {
                        OutlinedTextField(
                            value = query,
                            onValueChange = { query = it },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text("搜索") },
                            singleLine = true,
                        )
                    }
                    LazyColumn(Modifier.heightIn(max = 400.dp)) {
                        if (includeAll) {
                            item {
                                TextButton(
                                    onClick = { onSelect(""); open = false },
                                    modifier = Modifier.fillMaxWidth(),
                                ) { Text("全部") }
                            }
                        }
                        items(visible, key = { it.code + it.name }) { option ->
                            TextButton(
                                onClick = { onSelect(option.code); open = false },
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(option.name.ifBlank { option.code }) }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { open = false }) { Text("关闭") } },
        )
    }
}

private val SNATCH_TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")

private fun String.snatchStatusLabel(): String = when (this) {
    "scheduled" -> "等待开始"
    "running" -> "执行中"
    "completed" -> "全部成功"
    "completed_with_errors" -> "部分失败"
    "stopped" -> "已停止"
    else -> "任务失败"
}

private fun CourseViewMode.label(): String = when (this) {
    CourseViewMode.Selected -> "已选课程"
    CourseViewMode.Available -> "可选课程"
    CourseViewMode.Cart -> "购物车"
    CourseViewMode.Logs -> "操作日志"
}

private fun List<CourseSelectionRecord>.filterBy(keyword: String): List<CourseSelectionRecord> {
    val normalized = keyword.trim()
    if (normalized.isBlank()) return this
    return filter {
        it.courseName.contains(normalized, true) ||
            it.courseCode.contains(normalized, true) ||
            it.teacher.contains(normalized, true) ||
            it.college.contains(normalized, true)
    }
}

@Composable
private fun quotaColor(selected: Int?, capacity: Int?) = when {
    selected == null || capacity == null || capacity <= 0 -> MaterialTheme.colorScheme.onSurfaceVariant
    selected >= capacity -> MaterialTheme.colorScheme.error
    selected.toDouble() / capacity >= 0.8 -> MaterialTheme.colorScheme.tertiary
    else -> MaterialTheme.colorScheme.primary
}
