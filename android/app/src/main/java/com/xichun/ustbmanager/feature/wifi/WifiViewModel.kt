package com.xichun.ustbmanager.feature.wifi

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.xichun.ustbmanager.AppContainer
import com.xichun.ustbmanager.core.model.WifiDashboardSnapshot
import com.xichun.ustbmanager.core.network.WifiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class WifiUiState(
    val snapshot: WifiDashboardSnapshot? = null,
    val updatedAtMs: Long? = null,
    val isLoading: Boolean = false,
    val needsLogin: Boolean = false,
    val errorMessage: String? = null,
    val actionMessage: String? = null,
    val unbindingMac: String? = null,
)

class WifiViewModel(
    private val container: AppContainer,
) : ViewModel() {

    private val _uiState = MutableStateFlow(WifiUiState())
    val uiState: StateFlow<WifiUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            container.wifiRepository.observeDashboard()?.collectLatest { cached ->
                if (cached != null) {
                    _uiState.update {
                        it.copy(snapshot = cached.data, updatedAtMs = cached.updatedAtEpochMs)
                    }
                }
            }
        }
        viewModelScope.launch {
            val hasWifiCookie = withContext(Dispatchers.IO) {
                container.sessionStore.currentWifiCookieHeader() != null
            }
            if (hasWifiCookie) {
                refresh()
            } else {
                _uiState.update { it.copy(needsLogin = true) }
            }
        }
    }

    fun refresh() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, errorMessage = null, actionMessage = null) }
            try {
                val data = container.wifiRepository.fetchAndCacheDashboard()
                _uiState.update {
                    it.copy(
                        snapshot = data,
                        isLoading = false,
                        needsLogin = false,
                        errorMessage = null,
                    )
                }
            } catch (expired: WifiException.SessionExpired) {
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        needsLogin = true,
                        errorMessage = expired.message,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        errorMessage = e.message ?: "刷新校园网数据失败",
                    )
                }
            }
        }
    }

    fun openLogin() {
        _uiState.update { it.copy(needsLogin = true, errorMessage = null) }
    }

    fun dismissLogin() {
        _uiState.update { it.copy(needsLogin = false) }
    }

    fun onWebViewLoginComplete() {
        container.sessionStore.captureWifiFromWebView()
        _uiState.update { it.copy(needsLogin = false, errorMessage = null) }
        refresh()
    }

    fun unbindDevice(rawMac: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(unbindingMac = rawMac, errorMessage = null, actionMessage = null) }
            try {
                val updated = container.wifiRepository.unbindDevice(rawMac)
                _uiState.update {
                    it.copy(
                        snapshot = updated,
                        unbindingMac = null,
                        actionMessage = "已解绑该设备",
                    )
                }
            } catch (expired: WifiException.SessionExpired) {
                _uiState.update {
                    it.copy(
                        unbindingMac = null,
                        needsLogin = true,
                        errorMessage = expired.message,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        unbindingMac = null,
                        errorMessage = e.message ?: "解绑设备失败",
                    )
                }
            }
        }
    }

    fun logoutWifi() {
        viewModelScope.launch {
            container.sessionStore.clearWifiSession()
            container.wifiRepository.clearCache()
            _uiState.value = WifiUiState(needsLogin = true)
        }
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory =
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T =
                    WifiViewModel(container) as T
            }
    }
}
