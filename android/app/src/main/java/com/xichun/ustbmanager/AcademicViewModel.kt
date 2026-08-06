package com.xichun.ustbmanager

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.data.AcademicProgressData
import com.xichun.ustbmanager.data.AcademicRepository
import com.xichun.ustbmanager.data.ByytClient
import com.xichun.ustbmanager.data.CalendarMonth
import com.xichun.ustbmanager.data.NoticePage
import com.xichun.ustbmanager.data.SessionExpiredException
import com.xichun.ustbmanager.data.SessionStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import java.time.LocalDate

data class AcademicUiState(
    val loading: Boolean = false,
    val refreshing: Boolean = false,
    val studentId: String = "",
    val term: String = "",
    val selectedMonth: Int = LocalDate.now().monthValue,
    val notices: NoticePage? = null,
    val calendar: CalendarMonth? = null,
    val progress: AcademicProgressData? = null,
    val error: String? = null,
    val sessionExpired: Boolean = false,
)

class AcademicViewModel(application: Application) : AndroidViewModel(application) {
    private val sessionStore = SessionStore(application)
    private val repository = AcademicRepository(ByytClient(sessionStore = sessionStore))
    private var loadJob: Job? = null

    var state by mutableStateOf(AcademicUiState())
        private set

    fun load(studentId: String, term: String) {
        if (studentId.isBlank() || term.isBlank()) return
        if (state.studentId == studentId && state.term == term && state.progress != null) return
        state = AcademicUiState(
            loading = true,
            studentId = studentId,
            term = term,
            selectedMonth = LocalDate.now().monthValue,
        )
        loadAll()
    }

    fun refresh() {
        if (state.studentId.isBlank() || state.term.isBlank()) return
        state = state.copy(refreshing = true, error = null)
        loadAll()
    }

    fun selectMonth(month: Int) {
        if (month !in 1..12 || month == state.selectedMonth && state.calendar != null) return
        state = state.copy(selectedMonth = month, refreshing = true, error = null)
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            runRequest("获取校历失败") {
                state = state.copy(
                    calendar = repository.getCalendar(state.term, month),
                    refreshing = false,
                )
                sessionStore.saveCurrentSession()
            }
        }
    }

    fun loadNoticePage(page: Int) {
        val current = state.notices ?: return
        val maxPage = ((current.total + current.pageSize - 1) / current.pageSize).coerceAtLeast(1)
        if (page !in 1..maxPage || page == current.page) return
        state = state.copy(refreshing = true, error = null)
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            runRequest("获取通知失败") {
                state = state.copy(
                    notices = repository.getNotices(page, current.pageSize),
                    refreshing = false,
                )
                sessionStore.saveCurrentSession()
            }
        }
    }

    fun dismissError() {
        state = state.copy(error = null)
    }

    fun clearState() {
        loadJob?.cancel()
        state = AcademicUiState()
    }

    private fun loadAll() {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            runRequest("获取教务扩展信息失败") {
                val snapshot = state
                val result = coroutineScope {
                    val notices = async { repository.getNotices() }
                    val calendar = async { repository.getCalendar(snapshot.term, snapshot.selectedMonth) }
                    val progress = async { repository.getProgress(snapshot.studentId, snapshot.term) }
                    Triple(notices.await(), calendar.await(), progress.await())
                }
                state = state.copy(
                    loading = false,
                    refreshing = false,
                    notices = result.first,
                    calendar = result.second,
                    progress = result.third,
                )
                sessionStore.saveCurrentSession()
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
                    sessionExpired = true,
                    error = "学校登录状态已过期",
                )
            } else {
                state = state.copy(
                    loading = false,
                    refreshing = false,
                    error = error.message?.takeIf { it.isNotBlank() } ?: fallback,
                )
            }
        }
    }
}
