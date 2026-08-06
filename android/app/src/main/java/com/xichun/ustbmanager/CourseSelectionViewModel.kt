package com.xichun.ustbmanager

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.data.ByytClient
import com.xichun.ustbmanager.data.CourseAnnouncement
import com.xichun.ustbmanager.data.CoursePreflightResult
import com.xichun.ustbmanager.data.CourseSelectionContext
import com.xichun.ustbmanager.data.CourseSelectionLog
import com.xichun.ustbmanager.data.CourseSelectionPage
import com.xichun.ustbmanager.data.CourseSelectionRecord
import com.xichun.ustbmanager.data.CourseSelectionRepository
import com.xichun.ustbmanager.data.CourseSnatchItem
import com.xichun.ustbmanager.data.CourseSnatchStore
import com.xichun.ustbmanager.data.CourseSnatchTask
import com.xichun.ustbmanager.data.SelectedCoursePage
import com.xichun.ustbmanager.data.StoredCourseSnatchTask
import com.xichun.ustbmanager.data.SessionExpiredException
import com.xichun.ustbmanager.data.SessionStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

enum class CourseViewMode { Selected, Available, Cart, Logs }

data class CourseSelectionUiState(
    val initialized: Boolean = false,
    val loading: Boolean = false,
    val refreshing: Boolean = false,
    val context: CourseSelectionContext? = null,
    val viewMode: CourseViewMode = CourseViewMode.Selected,
    val selected: SelectedCoursePage? = null,
    val available: CourseSelectionPage? = null,
    val cart: SelectedCoursePage? = null,
    val logs: List<CourseSelectionLog> = emptyList(),
    val announcements: List<CourseAnnouncement> = emptyList(),
    val method: String = "bx-b-b",
    val college: String = "",
    val category: String = "",
    val campus: String = "",
    val facing: String = "0",
    val keyword: String = "",
    val page: Int = 1,
    val operationId: String? = null,
    val preflightCourse: CourseSelectionRecord? = null,
    val preflightResult: CoursePreflightResult? = null,
    val snatchCourses: List<CourseSelectionRecord> = emptyList(),
    val snatchTask: CourseSnatchTask? = null,
    val error: String? = null,
    val message: String? = null,
    val sessionExpired: Boolean = false,
)

class CourseSelectionViewModel(application: Application) : AndroidViewModel(application) {
    private val sessionStore = SessionStore(application)
    private val repository = CourseSelectionRepository(ByytClient(sessionStore = sessionStore))
    private val snatchStore = CourseSnatchStore(application)
    private var loadJob: Job? = null
    private var actionJob: Job? = null
    private var pollJob: Job? = null

    var state by mutableStateOf(CourseSelectionUiState())
        private set

    fun load() {
        if (state.initialized || state.loading) return
        state = state.copy(loading = true, error = null)
        loadJob = viewModelScope.launch { initialize() }
    }

    fun refresh() {
        if (!state.initialized) {
            load()
            return
        }
        state = state.copy(refreshing = true, error = null)
        loadCurrent()
    }

    fun selectView(mode: CourseViewMode) {
        if (mode == state.viewMode) return
        state = state.copy(viewMode = mode, page = 1, error = null)
        loadCurrent()
    }

    fun selectMethod(method: String) {
        if (method == state.method) return
        state = state.copy(method = method, page = 1, facing = "0", snatchCourses = emptyList())
        if (state.viewMode in setOf(CourseViewMode.Available, CourseViewMode.Cart)) loadCurrent()
    }

    fun setCollege(value: String) = updateAvailableFilter { copy(college = value, page = 1) }
    fun setCategory(value: String) = updateAvailableFilter { copy(category = value, page = 1) }
    fun setCampus(value: String) = updateAvailableFilter { copy(campus = value, page = 1) }
    fun setFacing(value: String) = updateAvailableFilter { copy(facing = value, page = 1) }

    fun search(keyword: String) {
        val normalized = keyword.trim()
        if (normalized == state.keyword) return
        state = state.copy(keyword = normalized, page = 1)
        if (state.viewMode == CourseViewMode.Available) loadCurrent()
    }

    fun selectPage(page: Int) {
        val available = state.available ?: return
        val maxPage = ((available.total + available.pageSize - 1) / available.pageSize).coerceAtLeast(1)
        if (page !in 1..maxPage || page == state.page) return
        state = state.copy(page = page)
        loadCurrent()
    }

    fun checkConflict(course: CourseSelectionRecord) {
        val context = state.context ?: return
        state = state.copy(operationId = course.courseId, preflightCourse = null, preflightResult = null)
        actionJob = viewModelScope.launch {
            runRequest("冲突检测失败") {
                state = state.copy(
                    operationId = null,
                    preflightCourse = course,
                    preflightResult = repository.preflight(context, course, state.method),
                )
                sessionStore.saveCurrentSession()
            }
        }
    }

    fun selectCourse(course: CourseSelectionRecord) = runWrite(course.courseId, "选课失败") {
        repository.select(requireNotNull(state.context), course, state.method)
    }

    fun dropCourse(course: CourseSelectionRecord) = runWrite(course.courseId, "退课失败") {
        repository.drop(requireNotNull(state.context), course)
    }

    fun addToCart(course: CourseSelectionRecord) = runWrite(course.courseId, "加入购物车失败") {
        repository.addToCart(requireNotNull(state.context), course, state.method)
    }

    fun removeFromCart(course: CourseSelectionRecord) = runWrite(course.courseId, "移出购物车失败") {
        repository.removeFromCart(
            requireNotNull(state.context),
            listOf(course.selectionId ?: course.courseId),
            state.method,
        )
    }

    fun submitCart() = runWrite("cart-submit", "提交购物车失败") {
        repository.submitCart(requireNotNull(state.context), state.method)
    }

    fun toggleSnatchCourse(course: CourseSelectionRecord) {
        val exists = state.snatchCourses.any { it.courseId == course.courseId }
        state = state.copy(
            snatchCourses = if (exists) {
                state.snatchCourses.filterNot { it.courseId == course.courseId }
            } else if (state.snatchCourses.size < 10) {
                state.snatchCourses + course
            } else {
                state.snatchCourses
            },
            message = if (!exists && state.snatchCourses.size >= 10) "单个任务最多选择 10 门课程" else state.message,
        )
    }

    fun createSnatchTask(startAtMillis: Long) {
        val context = state.context ?: return
        if (state.snatchCourses.isEmpty()) return
        if (state.snatchTask?.status in setOf("scheduled", "running")) {
            state = state.copy(error = "已有进行中的定时选课任务")
            return
        }
        val now = System.currentTimeMillis()
        val task = CourseSnatchTask(
            taskId = UUID.randomUUID().toString(),
            status = "scheduled",
            startAtMillis = startAtMillis.coerceAtLeast(now),
            retryIntervalMillis = 1_000,
            createdAtMillis = now,
            items = state.snatchCourses.map { course ->
                CourseSnatchItem(
                    courseId = course.courseId,
                    selectionId = course.selectionId,
                    courseCode = course.courseCode,
                    courseName = course.courseName,
                    method = state.method,
                )
            },
        )
        snatchStore.save(StoredCourseSnatchTask(task, context.term))
        CourseSnatchService.start(getApplication())
        state = state.copy(snatchTask = task, snatchCourses = emptyList(), message = "定时选课任务已创建")
        startPollingTask()
    }

    fun stopSnatchTask() {
        if (state.snatchTask?.status !in setOf("scheduled", "running")) return
        CourseSnatchService.stop(getApplication())
        state = state.copy(message = "正在停止定时选课任务")
        startPollingTask()
    }

    fun dismissPreflight() {
        state = state.copy(preflightCourse = null, preflightResult = null)
    }

    fun consumeError() {
        state = state.copy(error = null)
    }

    fun consumeMessage() {
        state = state.copy(message = null)
    }

    fun clearState() {
        loadJob?.cancel()
        actionJob?.cancel()
        pollJob?.cancel()
        state = CourseSelectionUiState()
    }

    private suspend fun initialize() {
        runRequest("获取选课上下文失败") {
            val result = coroutineScope {
                val context = repository.getContext()
                val announcements = async { repository.getAnnouncements(context) }
                val selected = async { repository.getSelected(context) }
                Triple(context, announcements.await(), selected.await())
            }
            val method = result.first.methods.firstOrNull()?.code ?: "bx-b-b"
            val savedTask = snatchStore.load()?.task
            if (savedTask?.status in setOf("scheduled", "running")) {
                CourseSnatchService.start(getApplication())
                startPollingTask()
            }
            state = state.copy(
                initialized = true,
                loading = false,
                refreshing = false,
                context = result.first,
                announcements = result.second,
                selected = result.third,
                method = method,
                snatchTask = savedTask,
            )
            sessionStore.saveCurrentSession()
        }
    }

    private fun loadCurrent() {
        val context = state.context ?: return
        loadJob?.cancel()
        state = state.copy(refreshing = true, error = null)
        loadJob = viewModelScope.launch {
            runRequest("加载选课数据失败") {
                when (state.viewMode) {
                    CourseViewMode.Selected -> state = state.copy(selected = repository.getSelected(context))
                    CourseViewMode.Available -> state = state.copy(
                        available = repository.getAvailable(
                            context = context,
                            method = state.method,
                            college = state.college,
                            category = state.category,
                            campus = state.campus,
                            keyword = state.keyword,
                            facing = state.facing,
                            page = state.page,
                        ),
                    )
                    CourseViewMode.Cart -> state = state.copy(cart = repository.getCart(context, state.method))
                    CourseViewMode.Logs -> state = state.copy(logs = repository.getLogs(context))
                }
                state = state.copy(refreshing = false)
                sessionStore.saveCurrentSession()
            }
        }
    }

    private fun runWrite(
        operationId: String,
        fallback: String,
        operation: suspend () -> com.xichun.ustbmanager.data.CourseWriteResult,
    ) {
        if (state.operationId != null || state.context == null) return
        state = state.copy(operationId = operationId, error = null, message = null)
        actionJob = viewModelScope.launch {
            runRequest(fallback) {
                val result = operation()
                state = state.copy(
                    operationId = null,
                    message = result.message.takeIf { result.success },
                    error = if (result.success) null else result.message.ifBlank { fallback },
                )
                if (result.success) loadCurrent()
                sessionStore.saveCurrentSession()
            }
        }
    }

    private fun updateAvailableFilter(update: CourseSelectionUiState.() -> CourseSelectionUiState) {
        state = state.update()
        if (state.viewMode == CourseViewMode.Available) loadCurrent()
    }

    private fun startPollingTask() {
        if (pollJob?.isActive == true) return
        pollJob = viewModelScope.launch {
            var previousStatus = state.snatchTask?.status
            while (true) {
                val task = snatchStore.load()?.task ?: break
                state = state.copy(snatchTask = task)
                if (task.status !in setOf("scheduled", "running")) {
                    if (previousStatus in setOf("scheduled", "running") && state.viewMode == CourseViewMode.Available) {
                        loadCurrent()
                    }
                    break
                }
                previousStatus = task.status
                delay(1_000)
            }
        }
    }

    private suspend fun runRequest(fallback: String, block: suspend () -> Unit) {
        try {
            block()
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            if (error is SessionExpiredException) {
                sessionStore.clearSession()
                state = state.copy(
                    loading = false,
                    refreshing = false,
                    operationId = null,
                    sessionExpired = true,
                    error = "学校登录状态已过期",
                )
            } else {
                state = state.copy(
                    loading = false,
                    refreshing = false,
                    operationId = null,
                    error = error.message?.takeIf { it.isNotBlank() } ?: fallback,
                )
            }
        }
    }
}
