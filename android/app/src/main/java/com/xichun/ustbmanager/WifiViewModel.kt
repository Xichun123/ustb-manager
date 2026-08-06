package com.xichun.ustbmanager

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.data.UpstreamException
import com.xichun.ustbmanager.data.WifiClient
import com.xichun.ustbmanager.data.WifiData
import com.xichun.ustbmanager.data.WifiRepository
import com.xichun.ustbmanager.data.WifiSessionExpiredException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.time.LocalDate

private val defaultPaymentEnd: LocalDate = LocalDate.now()
private val defaultPaymentStart: LocalDate = defaultPaymentEnd.minusYears(1)

data class WifiUiState(
    val loading: Boolean = false,
    val refreshing: Boolean = false,
    val loginChecking: Boolean = false,
    val needLogin: Boolean = false,
    val data: WifiData? = null,
    val selectedYear: Int = LocalDate.now().year,
    val paymentStart: LocalDate = defaultPaymentStart,
    val paymentEnd: LocalDate = defaultPaymentEnd,
    val unbindingMac: String? = null,
    val error: String? = null,
)

class WifiViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = WifiRepository(WifiClient())
    private var loadJob: Job? = null
    private var queryJob: Job? = null
    private var unbindJob: Job? = null

    var state by mutableStateOf(WifiUiState())
        private set

    fun load() {
        if (state.data != null || state.loading) return
        loadAll(loading = true)
    }

    fun refresh() {
        if (state.needLogin) return
        loadAll(refreshing = true)
    }

    fun confirmWebLogin() {
        state = state.copy(loginChecking = true, error = null)
        loadAll(loginChecking = true)
    }

    fun selectBillYear(year: Int) {
        if (year !in 2000..LocalDate.now().year || year == state.selectedYear) return
        state = state.copy(selectedYear = year, refreshing = true, error = null)
        queryJob?.cancel()
        queryJob = viewModelScope.launch {
            runRequest("获取校园网账单失败") {
                val bills = repository.getBills(year)
                val current = state.data ?: return@runRequest
                state = state.copy(
                    refreshing = false,
                    data = current.copy(bills = bills),
                )
            }
        }
    }

    fun selectPaymentRange(start: LocalDate, end: LocalDate) {
        if (start.isAfter(end)) {
            state = state.copy(error = "充值明细的开始日期不能晚于结束日期")
            return
        }
        state = state.copy(
            paymentStart = start,
            paymentEnd = end,
            refreshing = true,
            error = null,
        )
        queryJob?.cancel()
        queryJob = viewModelScope.launch {
            runRequest("获取校园网充值明细失败") {
                val payments = repository.getPayments(start.toString(), end.toString())
                val current = state.data ?: return@runRequest
                state = state.copy(
                    refreshing = false,
                    data = current.copy(payments = payments),
                )
            }
        }
    }

    fun unbindDevice(macAddress: String) {
        if (state.unbindingMac != null) return
        state = state.copy(unbindingMac = macAddress, error = null)
        unbindJob?.cancel()
        unbindJob = viewModelScope.launch {
            runRequest("解绑设备失败") {
                repository.unbindMac(macAddress)
                val devices = repository.getBoundDevices()
                val current = state.data ?: return@runRequest
                state = state.copy(
                    unbindingMac = null,
                    data = current.copy(boundDevices = devices),
                )
            }
        }
    }

    fun logout() {
        loadJob?.cancel()
        queryJob?.cancel()
        unbindJob?.cancel()
        loadJob = viewModelScope.launch {
            repository.clearSession()
            state = WifiUiState(needLogin = true)
        }
    }

    fun dismissError() {
        state = state.copy(error = null)
    }

    fun clearState() {
        loadJob?.cancel()
        queryJob?.cancel()
        unbindJob?.cancel()
        state = WifiUiState()
    }

    private fun loadAll(
        loading: Boolean = false,
        refreshing: Boolean = false,
        loginChecking: Boolean = false,
    ) {
        loadJob?.cancel()
        state = state.copy(
            loading = loading,
            refreshing = refreshing,
            loginChecking = loginChecking,
            error = null,
        )
        loadJob = viewModelScope.launch {
            runRequest("获取校园网信息失败") {
                val snapshot = state
                val data = repository.loadData(
                    snapshot.selectedYear,
                    snapshot.paymentStart.toString(),
                    snapshot.paymentEnd.toString(),
                )
                state = state.copy(
                    loading = false,
                    refreshing = false,
                    loginChecking = false,
                    needLogin = false,
                    data = data,
                )
            }
        }
    }

    private suspend fun runRequest(fallback: String, block: suspend () -> Unit) {
        try {
            block()
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            when (error) {
                is WifiSessionExpiredException -> {
                    repository.clearSession()
                    state = state.copy(
                        loading = false,
                        refreshing = false,
                        loginChecking = false,
                        needLogin = true,
                        data = null,
                        unbindingMac = null,
                        error = if (state.loginChecking) "校园网登录未完成，请检查账号、密码和验证码" else null,
                    )
                }
                else -> state = state.copy(
                    loading = false,
                    refreshing = false,
                    loginChecking = false,
                    unbindingMac = null,
                    error = error.message
                        ?.takeIf(String::isNotBlank)
                        ?.takeUnless { error is UpstreamException && it.contains("无法识别") }
                        ?: fallback,
                )
            }
        }
    }
}
