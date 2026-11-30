package com.xichun.ustbmanager.feature.academic

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.AppContainer
import com.xichun.ustbmanager.core.model.CalendarMonthSnapshot
import com.xichun.ustbmanager.core.model.ExamItem
import com.xichun.ustbmanager.core.model.NoticeItem
import com.xichun.ustbmanager.core.model.ProgressSnapshot
import com.xichun.ustbmanager.core.network.ByytException
import com.xichun.ustbmanager.data.academic.AcademicParsers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate

data class AcademicDetailUiState(
    val exams: List<ExamItem> = emptyList(),
    val examsLoading: Boolean = false,
    val examsError: String? = null,
    val notices: List<NoticeItem> = emptyList(),
    val noticesPage: Int = 1,
    val noticesTotalPages: Int = 1,
    val noticesLoading: Boolean = false,
    val noticesError: String? = null,
    val calendarMonth: CalendarMonthSnapshot? = null,
    val calendarMonthNumber: Int = LocalDate.now().monthValue,
    val calendarLoading: Boolean = false,
    val calendarError: String? = null,
    val progress: ProgressSnapshot? = null,
    val progressLoading: Boolean = false,
    val progressError: String? = null,
    val sessionExpired: Boolean = false,
)

class AcademicDetailViewModel(
    private val container: AppContainer,
) : ViewModel() {

    private val _uiState = MutableStateFlow(AcademicDetailUiState())
    val uiState: StateFlow<AcademicDetailUiState> = _uiState.asStateFlow()

    private var observingNotices = false
    private var observingProgress = false

    private fun ensureObservingNotices() {
        if (observingNotices) return
        observingNotices = true
        viewModelScope.launch {
            container.academicRepository.observeNotices()?.collectLatest { cached ->
                if (cached != null && _uiState.value.notices.isEmpty()) {
                    _uiState.update {
                        it.copy(
                            notices = cached.data.items,
                            noticesPage = cached.data.pageNum,
                            noticesTotalPages = cached.data.totalPages,
                        )
                    }
                }
            }
        }
    }

    private fun ensureObservingProgress() {
        if (observingProgress) return
        observingProgress = true
        viewModelScope.launch {
            container.academicRepository.observeProgress()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { it.copy(progress = cached.data) }
                }
            }
        }
    }

    fun loadExams(termCode: String) {
        val parts = AcademicParsers.splitTermCode(termCode) ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(examsLoading = true, examsError = null) }
            try {
                val list = container.academicRepository.fetchAndCacheExams(parts.first, parts.second)
                _uiState.update { it.copy(exams = list, examsLoading = false) }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(examsLoading = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(examsLoading = false, examsError = e.message ?: "获取考试安排失败")
                }
            }
        }
    }

    fun loadNotices(reset: Boolean = true) {
        ensureObservingNotices()
        val nextPage = if (reset) 1 else (_uiState.value.noticesPage + 1)
        if (!reset && nextPage > _uiState.value.noticesTotalPages) return
        viewModelScope.launch {
            _uiState.update { it.copy(noticesLoading = true, noticesError = null) }
            try {
                val page = container.academicRepository.fetchNotices(pageNum = nextPage, pageSize = 20)
                _uiState.update { state ->
                    val merged = if (reset) page.items else (state.notices + page.items).distinctBy { it.id }
                    state.copy(
                        notices = merged,
                        noticesPage = page.pageNum,
                        noticesTotalPages = page.totalPages.coerceAtLeast(1),
                        noticesLoading = false,
                    )
                }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(noticesLoading = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(noticesLoading = false, noticesError = e.message ?: "获取通知失败")
                }
            }
        }
    }

    fun loadCalendarMonth(termCode: String, month: Int, roleCode: String) {
        val parts = AcademicParsers.splitTermCode(termCode) ?: return
        val normalizedMonth = month.coerceIn(1, 12)
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    calendarMonthNumber = normalizedMonth,
                    calendarLoading = true,
                    calendarError = null,
                )
            }
            try {
                val snapshot = container.academicRepository.fetchCalendarMonth(
                    year = parts.first,
                    semester = parts.second,
                    month = normalizedMonth,
                    roleCode = roleCode,
                )
                _uiState.update { it.copy(calendarMonth = snapshot, calendarLoading = false) }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(calendarLoading = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(calendarLoading = false, calendarError = e.message ?: "获取校历失败")
                }
            }
        }
    }

    fun loadProgress(studentId: String, termCode: String?) {
        if (studentId.isBlank()) return
        ensureObservingProgress()
        viewModelScope.launch {
            _uiState.update { it.copy(progressLoading = true, progressError = null) }
            try {
                val data = container.academicRepository.fetchAndCacheProgress(studentId, termCode)
                _uiState.update { it.copy(progress = data, progressLoading = false) }
            } catch (_: ByytException.SessionExpired) {
                _uiState.update { it.copy(progressLoading = false, sessionExpired = true) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(progressLoading = false, progressError = e.message ?: "获取培养方案进度失败")
                }
            }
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
                    AcademicDetailViewModel(container) as T
            }
    }
}
