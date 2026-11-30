package com.xichun.ustbmanager.data.wifi

import com.xichun.ustbmanager.core.model.CachedSnapshot
import com.xichun.ustbmanager.core.model.WifiDashboardSnapshot
import com.xichun.ustbmanager.core.network.WifiClient
import com.xichun.ustbmanager.core.storage.OfflineSnapshotStore
import kotlinx.coroutines.flow.Flow
import java.time.LocalDate

class WifiRepository(
    private val client: WifiClient,
    private val cache: OfflineSnapshotStore? = null,
) {
    fun observeDashboard(): Flow<CachedSnapshot<WifiDashboardSnapshot>?>? =
        cache?.observe(KEY_WIFI_DASHBOARD, WifiDashboardSnapshot.serializer())

    suspend fun fetchAndCacheDashboard(year: Int = LocalDate.now().year): WifiDashboardSnapshot {
        val snapshot = client.fetchDashboard(year)
        cache?.save(KEY_WIFI_DASHBOARD, NS_WIFI, snapshot, WifiDashboardSnapshot.serializer())
        return snapshot
    }

    suspend fun unbindDevice(rawMac: String, year: Int = LocalDate.now().year): WifiDashboardSnapshot {
        client.unbindMacDevice(rawMac)
        return fetchAndCacheDashboard(year)
    }

    suspend fun clearCache() {
        cache?.deleteByNamespace(NS_WIFI)
    }

    companion object {
        const val NS_WIFI = "wifi"
        const val KEY_WIFI_DASHBOARD = "wifi_dashboard"
    }
}
