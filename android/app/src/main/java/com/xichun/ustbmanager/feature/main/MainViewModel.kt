package com.xichun.ustbmanager.feature.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.AppContainer
import com.xichun.ustbmanager.core.designsystem.AppAppearance
import com.xichun.ustbmanager.core.designsystem.AppThemeMode
import com.xichun.ustbmanager.core.model.AcademicContext
import com.xichun.ustbmanager.core.model.ExamItem
import com.xichun.ustbmanager.core.model.GradeComponent
import com.xichun.ustbmanager.core.model.GradeItem
import com.xichun.ustbmanager.core.model.GradesSnapshot
import com.xichun.ustbmanager.core.model.NoticePage
import com.xichun.ustbmanager.core.model.ScheduleSnapshot
import com.xichun.ustbmanager.core.model.StudentProfile
import com.xichun.ustbmanager.core.model.TermOption
import com.xichun.ustbmanager.core.network.ByytException
import com.xichun.ustbmanager.data.academic.AcademicParsers
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

sealed interface AuthState {
    data object Checking : AuthState
    data class Unauthenticated(val notice: String? = null) : AuthState
    data object Authenticated : AuthState
}

data class GradeComponentsState(
    val grade: GradeItem,
    val loading: Boolean = true,
    val items: List<GradeComponent> = emptyList(),
    val error: String? = null,
)

data class MainUiState(
    val authState: AuthState = AuthState.Checking,
    val profile: StudentProfile? = null,
    val context: AcademicContext? = null,
    val terms: List<TermOption> = emptyList(),
    val selectedScheduleTerm: String = "",
    val selectedWeek: Int = 1,
    val schedule: ScheduleSnapshot? = null,
    val scheduleUpdatedAtMs: Long? = null,
    val grades: GradesSnapshot? = null,
    val gradesUpdatedAtMs: Long? = null,
    val exams: List<ExamItem> = emptyList(),
    val notices: NoticePage? = null,
    val isRefreshing: Boolean = false,
    val isOfflineFallback: Boolean = false,
    val bannerMessage: String? = null,
    val gradeComponentsState: GradeComponentsState? = null,
)

class MainViewModel(
    private val container: AppContainer,
) : ViewModel() {

    val appearance: StateFlow<AppAppearance> = container.appearanceStore.appearance
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), AppAppearance())

    private val _uiState = MutableStateFlow(MainUiState())
    val uiState: StateFlow<MainUiState> = _uiState.asStateFlow()

    private var scheduleCacheJob: Job? = null
    private var examsCacheJob: Job? = null
    private var refreshJob: Job? = null

    init {
        observeCoreCaches()
        bootstrapSession()
    }

    private fun observeCoreCaches() {
        val repo = container.academicRepository
        viewModelScope.launch {
            repo.observeProfile()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { it.copy(profile = cached.data) }
                }
            }
        }
        viewModelScope.launch {
            repo.observeAcademicContext()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { state ->
                        val term = state.selectedScheduleTerm.ifBlank { cached.data.teachingTermCode }
                        val week = if (state.selectedScheduleTerm.isBlank()) {
                            cached.data.currentWeek ?: 1
                        } else {
                            state.selectedWeek
                        }
                        state.copy(
                            context = cached.data,
                            selectedScheduleTerm = term,
                            selectedWeek = week,
                        )
                    }
                    val term = _uiState.value.selectedScheduleTerm
                    if (term.isNotBlank()) {
                        observeTermBoundCaches(term)
                    }
                }
            }
        }
        viewModelScope.launch {
            repo.observeTerms()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { it.copy(terms = cached.data) }
                }
            }
        }
        viewModelScope.launch {
            repo.observeGrades()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update {
                        it.copy(grades = cached.data, gradesUpdatedAtMs = cached.updatedAtEpochMs)
                    }
                }
            }
        }
        viewModelScope.launch {
            repo.observeNotices()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { it.copy(notices = cached.data) }
                }
            }
        }
    }

    private fun observeTermBoundCaches(termCode: String) {
        if (termCode.isBlank()) return
        scheduleCacheJob?.cancel()
        scheduleCacheJob = viewModelScope.launch {
            container.academicRepository.observeSchedule(termCode)?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update {
                        it.copy(schedule = cached.data, scheduleUpdatedAtMs = cached.updatedAtEpochMs)
                    }
                }
            }
        }
        examsCacheJob?.cancel()
        examsCacheJob = viewModelScope.launch {
            container.academicRepository.observeExams(termCode)?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update { it.copy(exams = cached.data) }
                }
            }
        }
    }

    private fun bootstrapSession() {
        viewModelScope.launch {
            val restored = withContext(Dispatchers.IO) {
                container.sessionStore.restoreSession()
            }
            if (restored.isNullOrBlank()) {
                _uiState.update { it.copy(authState = AuthState.Unauthenticated()) }
                return@launch
            }

            // Offline-first cold start: if we already have an encrypted session, open app immediately
            // and validate/sync in background so cached schedule and grades appear instantly.
            _uiState.update { it.copy(authState = AuthState.Authenticated) }
            refreshAll()
        }
    }

    suspend fun completeWebViewLogin(): Result<Unit> {
        val captured = container.sessionStore.captureByytFromWebView()
        if (captured.isNullOrBlank()) {
            return Result.failure(IllegalStateException("未检测到教务登录凭证，请重新登录"))
        }
        return try {
            container.academicRepository.fetchAndCacheProfile()
            _uiState.update {
                it.copy(
                    authState = AuthState.Authenticated,
                    isOfflineFallback = false,
                    bannerMessage = null,
                )
            }
            refreshAll()
            Result.success(Unit)
        } catch (e: ByytException.SessionExpired) {
            container.sessionStore.clearByytSession()
            Result.failure(e)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun refreshAll() {
        if (refreshJob?.isActive == true) return
        refreshJob = viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true, bannerMessage = null) }
            try {
                val repo = container.academicRepository
                val profile = repo.fetchAndCacheProfile()
                val context = repo.fetchAndCacheAcademicContext()
                val terms = runCatching { repo.fetchAndCacheTerms() }.getOrDefault(_uiState.value.terms)

                val activeTerm = _uiState.value.selectedScheduleTerm.ifBlank { context.teachingTermCode }
                val activeWeek = if (_uiState.value.selectedScheduleTerm.isBlank()) {
                    context.currentWeek ?: 1
                } else {
                    _uiState.value.selectedWeek
                }
                _uiState.update {
                    it.copy(
                        profile = profile,
                        context = context,
                        terms = terms,
                        selectedScheduleTerm = activeTerm,
                        selectedWeek = activeWeek,
                        isOfflineFallback = false,
                    )
                }
                observeTermBoundCaches(activeTerm)

                val termParts = AcademicParsers.splitTermCode(activeTerm)
                    ?: (context.teachingYear to context.teachingSemester)

                coroutineScope {
                    val scheduleDeferred = async {
                        if (termParts.first.isNotBlank() && termParts.second.isNotBlank()) {
                            runCatching { repo.fetchAndCacheSchedule(termParts.first, termParts.second) }
                        }
                    }
                    val gradesDeferred = async { runCatching { repo.fetchAndCacheGrades() } }
                    val examsDeferred = async {
                        if (termParts.first.isNotBlank() && termParts.second.isNotBlank()) {
                            runCatching { repo.fetchAndCacheExams(termParts.first, termParts.second) }
                        }
                    }
                    val noticesDeferred = async { runCatching { repo.fetchNotices(pageNum = 1, pageSize = 20) } }

                    scheduleDeferred.await()
                    gradesDeferred.await()
                    examsDeferred.await()
                    noticesDeferred.await()
                }
                _uiState.update { it.copy(isRefreshing = false, isOfflineFallback = false) }
            } catch (expired: ByytException.SessionExpired) {
                container.sessionStore.clearByytSession()
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        authState = AuthState.Unauthenticated("登录态已过期，请重新登录"),
                    )
                }
            } catch (unavailable: ByytException.Unavailable) {
                // Keep stored session & offline cache intact on network errors!
                val hasCache = _uiState.value.schedule != null || _uiState.value.grades != null
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        isOfflineFallback = true,
                        bannerMessage = if (hasCache) {
                            "当前处于离线模式，正在显示本地缓存"
                        } else {
                            unavailable.message
                        },
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        bannerMessage = e.message ?: "刷新失败，请稍后重试",
                    )
                }
            }
        }
    }

    fun selectScheduleTerm(termCode: String) {
        if (termCode.isBlank()) return
        val isTeachingTerm = termCode == _uiState.value.context?.teachingTermCode
        val defaultWeek = if (isTeachingTerm) (_uiState.value.context?.currentWeek ?: 1) else 1
        _uiState.update {
            it.copy(
                selectedScheduleTerm = termCode,
                selectedWeek = defaultWeek,
            )
        }
        observeTermBoundCaches(termCode)
        val parts = AcademicParsers.splitTermCode(termCode) ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true, bannerMessage = null) }
            try {
                container.academicRepository.fetchAndCacheSchedule(parts.first, parts.second)
                runCatching { container.academicRepository.fetchAndCacheExams(parts.first, parts.second) }
                _uiState.update { it.copy(isRefreshing = false, isOfflineFallback = false) }
            } catch (expired: ByytException.SessionExpired) {
                container.sessionStore.clearByytSession()
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        authState = AuthState.Unauthenticated("登录态已过期，请重新登录"),
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        bannerMessage = e.message ?: "切换学期失败",
                    )
                }
            }
        }
    }

    fun selectWeek(week: Int) {
        val maxWeek = _uiState.value.schedule?.totalWeeks?.coerceAtLeast(1) ?: 20
        _uiState.update { it.copy(selectedWeek = week.coerceIn(1, maxWeek)) }
    }

    fun jumpToCurrentWeek() {
        val ctx = _uiState.value.context ?: return
        if (_uiState.value.selectedScheduleTerm != ctx.teachingTermCode && ctx.teachingTermCode.isNotBlank()) {
            selectScheduleTerm(ctx.teachingTermCode)
        }
        _uiState.update { it.copy(selectedWeek = ctx.currentWeek ?: 1) }
    }

    fun openGradeComponents(grade: GradeItem) {
        _uiState.update {
            it.copy(gradeComponentsState = GradeComponentsState(grade = grade, loading = true))
        }
        viewModelScope.launch {
            val result = container.academicRepository.fetchGradeComponents(grade)
            _uiState.update { state ->
                val current = state.gradeComponentsState ?: return@update state
                if (current.grade.id != grade.id) return@update state
                result.fold(
                    onSuccess = { list ->
                        state.copy(
                            gradeComponentsState = current.copy(
                                loading = false,
                                items = list,
                                error = if (list.isEmpty()) "该课程暂无评分组成记录" else null,
                            ),
                        )
                    },
                    onFailure = { err ->
                        state.copy(
                            gradeComponentsState = current.copy(
                                loading = false,
                                error = err.message ?: "无法加载评分组成",
                            ),
                        )
                    },
                )
            }
        }
    }

    fun dismissGradeComponents() {
        _uiState.update { it.copy(gradeComponentsState = null) }
    }

    fun setThemeMode(mode: AppThemeMode) {
        viewModelScope.launch { container.appearanceStore.setThemeMode(mode) }
    }

    fun setDynamicColor(enabled: Boolean) {
        viewModelScope.launch { container.appearanceStore.setDynamicColor(enabled) }
    }

    fun clearLocalCache() {
        viewModelScope.launch {
            container.snapshotStore.clearAll()
            container.byytClient.clearShortCache()
            _uiState.update {
                it.copy(
                    schedule = null,
                    scheduleUpdatedAtMs = null,
                    grades = null,
                    gradesUpdatedAtMs = null,
                    exams = emptyList(),
                    notices = null,
                    bannerMessage = "已清理本地离线缓存",
                )
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            container.sessionStore.clearByytSession()
            container.sessionStore.clearWifiSession()
            container.snapshotStore.clearAll()
            container.byytClient.clearShortCache()
            _uiState.value = MainUiState(authState = AuthState.Unauthenticated())
        }
    }

    fun handleSessionExpiredExternally() {
        container.sessionStore.clearByytSession()
        _uiState.update {
            it.copy(authState = AuthState.Unauthenticated("登录态已过期，请重新登录"))
        }
    }

    companion object {
        private val timeFormatter = DateTimeFormatter.ofPattern("MM-dd HH:mm")
            .withZone(ZoneId.systemDefault())

        fun formatSyncTime(epochMs: Long?): String? =
            epochMs?.let { timeFormatter.format(Instant.ofEpochMilli(it)) }

        fun factory(container: AppContainer): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T =
                    MainViewModel(container) as T
            }
    }
}
