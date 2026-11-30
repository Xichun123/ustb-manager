package com.xichun.ustbmanager

import android.app.Application
import com.xichun.ustbmanager.core.network.MemoryTrimPolicy

class UstbApplication : Application() {
    private val containerLazy = lazy { AppContainer(this) }
    val container: AppContainer by containerLazy

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (!containerLazy.isInitialized()) return
        if (MemoryTrimPolicy.shouldClearTransientCaches(level)) {
            container.trimMemory(evictConnections = MemoryTrimPolicy.shouldEvictConnections(level))
        }
    }
}
