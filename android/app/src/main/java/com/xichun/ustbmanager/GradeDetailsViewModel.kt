package com.xichun.ustbmanager

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.data.ByytClient
import com.xichun.ustbmanager.data.Grade
import com.xichun.ustbmanager.data.GradeComponent
import com.xichun.ustbmanager.data.ByytRepository
import com.xichun.ustbmanager.data.SessionExpiredException
import com.xichun.ustbmanager.data.SessionStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

data class GradeDetailsUiState(
    val selected: Grade? = null,
    val components: List<GradeComponent> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
    val sessionExpired: Boolean = false,
)

class GradeDetailsViewModel(application: Application) : AndroidViewModel(application) {
    private val sessionStore = SessionStore(application)
    private val repository = ByytRepository(ByytClient(sessionStore = sessionStore))
    private var loadJob: Job? = null

    var state by mutableStateOf(GradeDetailsUiState())
        private set

    fun open(grade: Grade) {
        loadJob?.cancel()
        state = GradeDetailsUiState(
            selected = grade,
            loading = grade.taskId.isNotBlank() && grade.id.isNotBlank(),
        )
        if (grade.taskId.isBlank() || grade.id.isBlank()) return
        loadJob = viewModelScope.launch {
            try {
                state = state.copy(components = repository.getGradeComponents(grade), loading = false)
            } catch (error: Throwable) {
                if (error is CancellationException) throw error
                if (error is SessionExpiredException) {
                    sessionStore.clearSession()
                    state = state.copy(
                        loading = false,
                        sessionExpired = true,
                        error = "学校登录状态已过期",
                    )
                } else {
                    val message = error.message?.takeIf(String::isNotBlank)
                    val friendlyError = if (message?.contains("403") == true || message?.contains("请求失败") == true) {
                        "学校教务系统暂未开放该课程的评分组成明细"
                    } else {
                        message ?: "获取评分组成失败"
                    }
                    state = state.copy(
                        loading = false,
                        error = friendlyError,
                    )
                }
            }
        }
    }

    fun dismiss() {
        loadJob?.cancel()
        state = GradeDetailsUiState()
    }

    fun clearState() {
        loadJob?.cancel()
        state = GradeDetailsUiState()
    }
}
