package com.xichun.ustbmanager.core.network

import okhttp3.OkHttpClient

/**
 * Single authoritative policy & off-thread entry point for `Application.onTrimMemory`.
 *
 * `OkHttpClient.connectionPool.evictAll()` closes live TLS sockets synchronously and triggers
 * `NetworkOnMainThreadException` if executed on the Android Main thread. All socket eviction
 * must therefore route through [evictConnectionsAsync].
 */
object MemoryTrimPolicy {
    // Values mirror android.content.ComponentCallbacks2 constants so JVM unit tests need no stubbing.
    const val TRIM_MEMORY_RUNNING_MODERATE = 5
    const val TRIM_MEMORY_RUNNING_LOW = 10
    const val TRIM_MEMORY_RUNNING_CRITICAL = 15
    const val TRIM_MEMORY_UI_HIDDEN = 20
    const val TRIM_MEMORY_BACKGROUND = 40
    const val TRIM_MEMORY_MODERATE = 60
    const val TRIM_MEMORY_COMPLETE = 80

    fun shouldClearTransientCaches(level: Int): Boolean =
        level >= TRIM_MEMORY_RUNNING_LOW

    /**
     * Routine app switch (`TRIM_MEMORY_UI_HIDDEN` = 20) keeps warm connections alive so returning
     * is instant and avoids unnecessary TLS tear-down; true background/low-memory signals evict
     * connections asynchronously.
     */
    fun shouldEvictConnections(level: Int): Boolean =
        level >= TRIM_MEMORY_BACKGROUND ||
            (level in TRIM_MEMORY_RUNNING_LOW until TRIM_MEMORY_UI_HIDDEN)

    fun evictConnectionsAsync(
        client: OkHttpClient,
        onCompleted: (() -> Unit)? = null,
    ) {
        runCatching {
            client.dispatcher.executorService.execute {
                try {
                    runCatching { client.connectionPool.evictAll() }
                } finally {
                    onCompleted?.invoke()
                }
            }
        }
    }
}
