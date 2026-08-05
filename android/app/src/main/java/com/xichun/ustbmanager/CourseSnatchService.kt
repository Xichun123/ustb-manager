package com.xichun.ustbmanager

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.xichun.ustbmanager.data.ByytClient
import com.xichun.ustbmanager.data.CourseSelectionContext
import com.xichun.ustbmanager.data.CourseSelectionRecord
import com.xichun.ustbmanager.data.CourseSelectionRepository
import com.xichun.ustbmanager.data.CourseSnatchItem
import com.xichun.ustbmanager.data.CourseSnatchStore
import com.xichun.ustbmanager.data.SessionExpiredException
import com.xichun.ustbmanager.data.SessionStore
import com.xichun.ustbmanager.data.StoredCourseSnatchTask
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.IOException

class CourseSnatchService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var store: CourseSnatchStore
    private var runner: Job? = null

    override fun onCreate() {
        super.onCreate()
        store = CourseSnatchStore(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopTask("任务已手动停止")
            return START_NOT_STICKY
        }
        val stored = store.load()
        if (stored == null || stored.task.status !in ACTIVE_STATUSES) {
            stopSelf()
            return START_NOT_STICKY
        }
        startForeground(NOTIFICATION_ID, notification(stored))
        if (runner?.isActive != true) runner = scope.launch { runTask() }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        runner?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    private suspend fun runTask() {
        val sessionStore = SessionStore(applicationContext)
        val repository = CourseSelectionRepository(ByytClient(sessionStore = sessionStore))
        try {
            var stored = store.load() ?: return
            val waitMillis = (stored.task.startAtMillis - System.currentTimeMillis()).coerceAtLeast(0)
            if (waitMillis > 0) delay(waitMillis)

            stored = update(stored) {
                copy(status = "running", startedAtMillis = startedAtMillis ?: System.currentTimeMillis())
            }
            val context = CourseSelectionContext(stored.term, emptyList(), emptyList(), emptyList(), emptyList())

            while (true) {
                stored = store.load() ?: return
                val pendingIndexes = stored.task.items.indices.filter { index ->
                    stored.task.items[index].status in setOf("pending", "retrying")
                }
                if (pendingIndexes.isEmpty()) {
                    val hasFailures = stored.task.items.any { it.status == "failed" }
                    finish(stored, if (hasFailures) "completed_with_errors" else "completed")
                    return
                }

                pendingIndexes.forEachIndexed { position, index ->
                    stored = store.load() ?: return
                    val original = stored.task.items[index]
                    val attempting = original.copy(
                        status = "retrying",
                        attempts = original.attempts + 1,
                        errorType = null,
                    )
                    stored = replaceItem(stored, index, attempting)

                    try {
                        val result = repository.select(context, attempting.asCourse(), attempting.method)
                        val updated = when {
                            result.success -> attempting.copy(
                                status = "success",
                                message = result.message.ifBlank { "选课成功" },
                                errorType = null,
                            )
                            result.errorType in FATAL_ERROR_TYPES -> attempting.copy(
                                status = "failed",
                                message = result.message.ifBlank { "课程不可选择" },
                                errorType = result.errorType,
                            )
                            else -> attempting.copy(
                                status = "retrying",
                                message = result.message.ifBlank { "暂未成功，等待重试" },
                                errorType = result.errorType ?: "unknown",
                            )
                        }
                        stored = replaceItem(store.load() ?: return, index, updated)
                        sessionStore.saveCurrentSession()
                    } catch (error: SessionExpiredException) {
                        finish(store.load() ?: return, "failed", "教务系统登录已过期，请重新登录")
                        return
                    } catch (error: IOException) {
                        val current = (store.load() ?: return).task.items[index]
                        stored = replaceItem(
                            store.load() ?: return,
                            index,
                            current.copy(message = "教务系统繁忙，正在重试", errorType = "unknown"),
                        )
                    }

                    if (position + 1 < pendingIndexes.size) {
                        delay(stored.task.retryIntervalMillis.coerceAtMost(1_000))
                    }
                }
                delay(stored.task.retryIntervalMillis.coerceAtLeast(100))
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Throwable) {
            store.load()?.let { finish(it, "failed", "抢课任务异常终止") }
        } finally {
            val task = store.load()?.task
            if (task == null || task.status !in ACTIVE_STATUSES) {
                stopForeground(STOP_FOREGROUND_DETACH)
                stopSelf()
            }
        }
    }

    private fun update(
        stored: StoredCourseSnatchTask,
        transform: com.xichun.ustbmanager.data.CourseSnatchTask.() -> com.xichun.ustbmanager.data.CourseSnatchTask,
    ): StoredCourseSnatchTask {
        val updated = stored.copy(task = stored.task.transform())
        persist(updated)
        return updated
    }

    private fun replaceItem(
        stored: StoredCourseSnatchTask,
        index: Int,
        item: CourseSnatchItem,
    ): StoredCourseSnatchTask = update(stored) {
        copy(items = items.toMutableList().apply { this[index] = item })
    }

    private fun finish(stored: StoredCourseSnatchTask, status: String, message: String = "") {
        update(stored) {
            copy(status = status, message = message, finishedAtMillis = System.currentTimeMillis())
        }
    }

    private fun persist(stored: StoredCourseSnatchTask) {
        store.save(stored)
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, notification(stored))
    }

    private fun stopTask(message: String) {
        store.load()?.let { stored ->
            update(stored) {
                copy(status = "stopped", message = message, finishedAtMillis = System.currentTimeMillis())
            }
        }
        runner?.cancel()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun notification(stored: StoredCourseSnatchTask): Notification {
        val task = stored.task
        val succeeded = task.items.count { it.status == "success" }
        val contentIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, CourseSnatchService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("USTB Manager 定时选课")
            .setContentText(notificationText(task.status, succeeded, task.items.size))
            .setContentIntent(contentIntent)
            .setOngoing(task.status in ACTIVE_STATUSES)
            .setOnlyAlertOnce(true)
            .setProgress(task.items.size, succeeded, task.status == "scheduled")
            .apply {
                if (task.status in ACTIVE_STATUSES) addAction(0, "停止任务", stopIntent)
            }
            .build()
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "定时选课任务",
            NotificationManager.IMPORTANCE_LOW,
        ).apply { description = "显示定时选课任务的运行状态" }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    private fun CourseSnatchItem.asCourse() = CourseSelectionRecord(
        courseId = courseId,
        selectionId = selectionId,
        courseCode = courseCode,
        courseName = courseName,
        courseNameEn = "",
        courseNature = "",
        courseCategory = "",
        credits = 0.0,
        hours = null,
        method = method,
        college = "",
        campus = "",
        capacity = null,
        selectedCount = null,
        internalCapacity = null,
        internalSelectedCount = null,
        externalCapacity = null,
        externalSelectedCount = null,
        teacher = "",
        scheduleTime = "",
        scheduleLocation = "",
        selectionStatus = "",
        lotteryStatus = "",
        isSelected = false,
    )

    companion object {
        private const val CHANNEL_ID = "course_snatch"
        private const val NOTIFICATION_ID = 4201
        private const val ACTION_START = "com.xichun.ustbmanager.action.START_COURSE_SNATCH"
        private const val ACTION_STOP = "com.xichun.ustbmanager.action.STOP_COURSE_SNATCH"
        private val ACTIVE_STATUSES = setOf("scheduled", "running")
        private val FATAL_ERROR_TYPES = setOf("conflict", "not_eligible")

        fun start(context: Context) {
            ContextCompat.startForegroundService(
                context,
                Intent(context, CourseSnatchService::class.java).setAction(ACTION_START),
            )
        }

        fun stop(context: Context) {
            context.startService(Intent(context, CourseSnatchService::class.java).setAction(ACTION_STOP))
        }
    }
}

private fun notificationText(status: String, succeeded: Int, total: Int): String = when (status) {
    "scheduled" -> "等待计划时间 · $total 门课程"
    "running" -> "正在尝试 · 已成功 $succeeded / $total"
    "completed" -> "全部 $total 门课程已成功"
    "completed_with_errors" -> "任务完成 · 已成功 $succeeded / $total"
    "stopped" -> "任务已停止"
    else -> "任务失败"
}
