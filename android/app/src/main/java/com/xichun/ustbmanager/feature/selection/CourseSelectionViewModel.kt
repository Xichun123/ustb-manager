package com.xichun.ustbmanager.feature.selection

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.AppContainer
import com.xichun.ustbmanager.core.model.CourseAnnouncement
import com.xichun.ustbmanager.core.model.CourseMethodOption
import com.xichun.ustbmanager.core.model.CourseSelectionLog
import com.xichun.ustbmanager.core.model.CourseSelectionRecord
import com.xichun.ustbmanager.core.model.CourseTermInfo
import com.xichun.ustbmanager.core.model.FilterOption
import com.xichun.ustbmanager.core.model.PreflightResult
import com.xichun.ustbmanager.core.network.ByytException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CourseSelectionUiState(
    val isLoadingContext: Boolean = false,
    val isSearching: Boolean = false,
    val isMutating: Boolean = false,
    val term: CourseTermInfo? = null,
    val methods: List<CourseMethodOption> = emptyList(),
    val selectedMethodCode: String = "",
    val selectedCourses: List<CourseSelectionRecord> = emptyList(),
    val availableCourses: List<CourseSelectionRecord> = emptyList(),
    val availableTotal: Int = 0,
    val cartCourses: List<CourseSelectionRecord> = emptyList(),
    val logs: List<CourseSelectionLog> = emptyList(),
    val announcements: List<CourseAnnouncement> = emptyList(),
    val colleges: List<FilterOption> = emptyList(),
    val categories: List<FilterOption> = emptyList(),
    val campuses: List<FilterOption> = emptyList(),
    val keyword: String = "",
    val selectedCategoryCode: String = "",
    val selectedCampusCode: String = "",
    val preflightMap: Map<String, PreflightResult> = emptyMap(),
    val feedbackMessage: String? = null,
    val isFeedbackError: Boolean = false,
    val sessionExpired: Boolean = false,
)

class CourseSelectionViewModel(
    private val container: AppContainer,
) : ViewModel() {

    private val _uiState = MutableStateFlow(CourseSelectionUiState())
    val uiState: StateFlow<CourseSelectionUiState> = _uiState.asStateFlow()

    private var searchJob: Job? = null

    fun loadContext() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingContext = true, feedbackMessage = null) }
            try {
                val ctx = container.courseSelectionRepository.fetchContext()
                val activeMethod = _uiState.value.selectedMethodCode
                    .takeIf { code -> ctx.methods.any { it.code == code } }
                    ?: ctx.methods.firstOrNull()?.code.orEmpty()

                _uiState.update {
                    it.copy(
                        isLoadingContext = false,
                        term = ctx.term,
                        methods = ctx.methods,
                        selectedMethodCode = activeMethod,
                        selectedCourses = ctx.selectedCourses,
                        colleges = ctx.colleges,
                        categories = ctx.categories,
                        campuses = ctx.campuses,
                        announcements = ctx.announcements,
                    )
                }
                if (activeMethod.isNotBlank()) {
                    searchAvailable(immediate = true)
                    loadCart()
                }
                loadLogs()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isLoadingContext = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoadingContext = false,
                        feedbackMessage = e.message ?: "获取选课上下文失败",
                        isFeedbackError = true,
                    )
                }
            }
        }
    }

    fun selectMethod(methodCode: String) {
        if (methodCode == _uiState.value.selectedMethodCode) return
        _uiState.update { it.copy(selectedMethodCode = methodCode, preflightMap = emptyMap()) }
        searchAvailable(immediate = true)
        loadCart()
    }

    fun updateKeyword(keyword: String) {
        _uiState.update { it.copy(keyword = keyword) }
        searchAvailable(immediate = false)
    }

    fun updateCategory(code: String) {
        _uiState.update { it.copy(selectedCategoryCode = code) }
        searchAvailable(immediate = true)
    }

    fun updateCampus(code: String) {
        _uiState.update { it.copy(selectedCampusCode = code) }
        searchAvailable(immediate = true)
    }

    fun searchAvailable(immediate: Boolean = false) {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode
        if (method.isBlank()) return

        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            if (!immediate) delay(420L)
            _uiState.update { it.copy(isSearching = true) }
            try {
                val page = container.courseSelectionRepository.searchAvailableCourses(
                    term = term,
                    methodCode = method,
                    keyword = _uiState.value.keyword,
                    categoryCode = _uiState.value.selectedCategoryCode,
                    campusCode = _uiState.value.selectedCampusCode,
                )
                _uiState.update {
                    it.copy(
                        isSearching = false,
                        availableCourses = page.items,
                        availableTotal = page.total,
                    )
                }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isSearching = false, sessionExpired = true) }
            } catch (rl: ByytException.RateLimited) {
                _uiState.update {
                    it.copy(
                        isSearching = false,
                        feedbackMessage = rl.message,
                        isFeedbackError = true,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isSearching = false,
                        feedbackMessage = e.message ?: "查询可选课程失败",
                        isFeedbackError = true,
                    )
                }
            }
        }
    }

    fun runPreflight(course: CourseSelectionRecord) {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode.ifBlank { course.methodCode }
        viewModelScope.launch {
            try {
                val result = container.courseSelectionRepository.preflight(term, method, course.actionId)
                _uiState.update {
                    it.copy(
                        preflightMap = it.preflightMap + (course.actionId to result),
                        feedbackMessage = "${course.courseName}：${result.message}",
                        isFeedbackError = !result.allowed,
                    )
                }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(feedbackMessage = e.message ?: "预检失败", isFeedbackError = true)
                }
            }
        }
    }

    fun selectCourse(course: CourseSelectionRecord) {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode.ifBlank { course.methodCode }
        viewModelScope.launch {
            _uiState.update { it.copy(isMutating = true, feedbackMessage = null) }
            try {
                val res = container.courseSelectionRepository.selectCourse(term, course, method)
                _uiState.update { current ->
                    val updatedPreflight = res.preflightResult?.let {
                        current.preflightMap + (course.actionId to it)
                    } ?: current.preflightMap
                    current.copy(
                        isMutating = false,
                        preflightMap = updatedPreflight,
                        feedbackMessage = res.message,
                        isFeedbackError = !res.success,
                    )
                }
                if (res.success) loadContext()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isMutating = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = e.message ?: "选课请求失败",
                        isFeedbackError = true,
                    )
                }
            }
        }
    }

    fun addToCart(course: CourseSelectionRecord) {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode.ifBlank { course.methodCode }
        viewModelScope.launch {
            _uiState.update { it.copy(isMutating = true, feedbackMessage = null) }
            try {
                val res = container.courseSelectionRepository.addToCart(term, course, method)
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = res.message,
                        isFeedbackError = !res.success,
                    )
                }
                if (res.success) loadCart()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isMutating = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(isMutating = false, feedbackMessage = e.message ?: "加入备选清单失败", isFeedbackError = true)
                }
            }
        }
    }

    fun dropCourse(course: CourseSelectionRecord) {
        val term = _uiState.value.term ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isMutating = true, feedbackMessage = null) }
            try {
                val res = container.courseSelectionRepository.dropCourse(term, course)
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = res.message,
                        isFeedbackError = !res.success,
                    )
                }
                if (res.success) loadContext()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isMutating = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = e.message ?: "退课请求失败",
                        isFeedbackError = true,
                    )
                }
            }
        }
    }

    fun removeFromCart(course: CourseSelectionRecord) {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode.ifBlank { course.methodCode }
        viewModelScope.launch {
            _uiState.update { it.copy(isMutating = true, feedbackMessage = null) }
            try {
                val res = container.courseSelectionRepository.removeFromCart(term, method, listOf(course.actionId))
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = res.message,
                        isFeedbackError = !res.success,
                    )
                }
                if (res.success) loadCart()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isMutating = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(isMutating = false, feedbackMessage = e.message ?: "移除失败", isFeedbackError = true)
                }
            }
        }
    }

    fun submitCart() {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode
        if (method.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isMutating = true, feedbackMessage = null) }
            try {
                val res = container.courseSelectionRepository.submitCart(term, method)
                _uiState.update {
                    it.copy(
                        isMutating = false,
                        feedbackMessage = res.message,
                        isFeedbackError = !res.success,
                    )
                }
                if (res.success) loadContext()
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(isMutating = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(isMutating = false, feedbackMessage = e.message ?: "提交备选清单失败", isFeedbackError = true)
                }
            }
        }
    }

    private fun loadCart() {
        val state = _uiState.value
        val term = state.term ?: return
        val method = state.selectedMethodCode
        if (method.isBlank()) return
        viewModelScope.launch {
            runCatching { container.courseSelectionRepository.fetchCart(term, method) }
                .onSuccess { list -> _uiState.update { it.copy(cartCourses = list) } }
        }
    }

    private fun loadLogs() {
        val term = _uiState.value.term ?: return
        viewModelScope.launch {
            runCatching { container.courseSelectionRepository.fetchLogs(term) }
                .onSuccess { list -> _uiState.update { it.copy(logs = list) } }
        }
    }

    fun acknowledgeSessionExpired() {
        _uiState.update { it.copy(sessionExpired = false) }
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T =
                    CourseSelectionViewModel(container) as T
            }
    }
}
