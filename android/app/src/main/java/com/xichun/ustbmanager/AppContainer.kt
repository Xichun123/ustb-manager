package com.xichun.ustbmanager

import android.content.Context
import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.network.MemoryTrimPolicy
import com.xichun.ustbmanager.core.network.WifiClient
import com.xichun.ustbmanager.core.security.AndroidKeystoreCipherBox
import com.xichun.ustbmanager.core.security.AndroidWebViewCookieBridge
import com.xichun.ustbmanager.core.security.SecureSessionStore
import com.xichun.ustbmanager.core.security.SharedPrefsSessionBackend
import com.xichun.ustbmanager.core.storage.AppearanceStore
import com.xichun.ustbmanager.core.storage.OfflineSnapshotStore
import com.xichun.ustbmanager.core.storage.UstbDatabase
import com.xichun.ustbmanager.data.academic.AcademicRepository
import com.xichun.ustbmanager.data.course.CourseSelectionRepository
import com.xichun.ustbmanager.data.wifi.WifiRepository
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

/**
 * Lightweight manual dependency container keeping APK size small,
 * sharing a single OkHttp connection/thread pool, and supporting system trimMemory().
 */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext

    private val baseOkHttpLazy = lazy {
        OkHttpClient.Builder()
            .connectionPool(ConnectionPool(5, 3, TimeUnit.MINUTES))
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()
    }
    private val baseOkHttpClient: OkHttpClient by baseOkHttpLazy

    val appearanceStore: AppearanceStore by lazy { AppearanceStore(appContext) }

    val database: UstbDatabase by lazy { UstbDatabase.create(appContext) }

    val snapshotStore: OfflineSnapshotStore by lazy { OfflineSnapshotStore(database.snapshotDao()) }

    val sessionStore: SecureSessionStore by lazy {
        SecureSessionStore(
            cipherBox = AndroidKeystoreCipherBox(),
            backend = SharedPrefsSessionBackend(appContext),
            webViewCookieBridge = AndroidWebViewCookieBridge,
        )
    }

    private val byytClientLazy = lazy {
        ByytClient(
            sessionStore = sessionStore,
            okHttpClient = baseOkHttpClient.newBuilder()
                .followRedirects(false)
                .followSslRedirects(false)
                .build(),
        )
    }
    val byytClient: ByytClient by byytClientLazy

    val wifiClient: WifiClient by lazy {
        WifiClient(
            sessionStore = sessionStore,
            okHttpClient = baseOkHttpClient.newBuilder()
                .followRedirects(true)
                .followSslRedirects(true)
                .build(),
        )
    }

    val academicRepository: AcademicRepository by lazy {
        AcademicRepository(client = byytClient, cache = snapshotStore)
    }

    private val courseSelectionRepositoryLazy = lazy {
        CourseSelectionRepository(client = byytClient)
    }
    val courseSelectionRepository: CourseSelectionRepository by courseSelectionRepositoryLazy

    val wifiRepository: WifiRepository by lazy {
        WifiRepository(client = wifiClient, cache = snapshotStore)
    }

    /**
     * Releases transient in-memory caches and (optionally) idle network sockets under memory pressure
     * without instantiating any lazy component that has not yet been used.
     *
     * Socket eviction is always routed through [MemoryTrimPolicy.evictConnectionsAsync] so it never
     * closes TLS sockets synchronously on the Android Main thread.
     */
    fun trimMemory(evictConnections: Boolean = false) {
        if (byytClientLazy.isInitialized()) {
            byytClient.evictShortCacheNow()
        }
        if (courseSelectionRepositoryLazy.isInitialized()) {
            courseSelectionRepository.clearMemoryCache()
        }
        if (evictConnections && baseOkHttpLazy.isInitialized()) {
            MemoryTrimPolicy.evictConnectionsAsync(baseOkHttpClient)
        }
    }
}
