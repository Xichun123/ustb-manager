package com.xichun.ustbmanager

import com.xichun.ustbmanager.core.network.MemoryTrimPolicy
import okhttp3.OkHttpClient
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class MemoryTrimPolicyTest {
    @Test
    fun trimPolicyKeepsConnectionsOnUiHiddenAndEvictsOnBackgroundOrLowMemory() {
        assertFalse(MemoryTrimPolicy.shouldClearTransientCaches(MemoryTrimPolicy.TRIM_MEMORY_RUNNING_MODERATE))
        assertTrue(MemoryTrimPolicy.shouldClearTransientCaches(MemoryTrimPolicy.TRIM_MEMORY_RUNNING_LOW))
        assertTrue(MemoryTrimPolicy.shouldClearTransientCaches(MemoryTrimPolicy.TRIM_MEMORY_UI_HIDDEN))
        assertTrue(MemoryTrimPolicy.shouldClearTransientCaches(MemoryTrimPolicy.TRIM_MEMORY_BACKGROUND))

        assertFalse(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_RUNNING_MODERATE))
        assertFalse(
            "Routine app switch (TRIM_MEMORY_UI_HIDDEN) must not close warm sockets",
            MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_UI_HIDDEN),
        )
        assertTrue(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_RUNNING_LOW))
        assertTrue(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_RUNNING_CRITICAL))
        assertTrue(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_BACKGROUND))
        assertTrue(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_MODERATE))
        assertTrue(MemoryTrimPolicy.shouldEvictConnections(MemoryTrimPolicy.TRIM_MEMORY_COMPLETE))
    }

    @Test
    fun evictConnectionsAsyncRunsStrictlyOffCallerThread() {
        val client = OkHttpClient.Builder().build()
        val callerThread = Thread.currentThread()
        val workerThread = AtomicReference<Thread?>(null)
        val latch = CountDownLatch(1)

        try {
            MemoryTrimPolicy.evictConnectionsAsync(client) {
                workerThread.set(Thread.currentThread())
                latch.countDown()
            }
            assertTrue("Async eviction must complete promptly", latch.await(5, TimeUnit.SECONDS))
            assertNotNull("Worker thread must be recorded", workerThread.get())
            assertNotSame(
                "Connection eviction MUST NOT run synchronously on the caller thread",
                callerThread,
                workerThread.get(),
            )
        } finally {
            client.dispatcher.executorService.shutdown()
            client.connectionPool.evictAll()
        }
    }
}
