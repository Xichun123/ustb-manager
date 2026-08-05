package com.xichun.ustbmanager.data

import android.content.Context
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject

private const val PREFERENCES_NAME = "course_snatch_task"
private const val TASK_KEY = "active_task"

class CourseSnatchStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE,
    )

    fun load(): StoredCourseSnatchTask? = preferences.getString(TASK_KEY, null)
        ?.let { runCatching { decodeStoredSnatchTask(JSONObject(it)) }.getOrNull() }

    fun save(value: StoredCourseSnatchTask) {
        preferences.edit(commit = true) { putString(TASK_KEY, encodeStoredSnatchTask(value).toString()) }
    }

    fun clear() {
        preferences.edit(commit = true) { remove(TASK_KEY) }
    }
}

data class StoredCourseSnatchTask(
    val task: CourseSnatchTask,
    val term: CourseSelectionTerm,
)

internal fun encodeStoredSnatchTask(value: StoredCourseSnatchTask): JSONObject = JSONObject().apply {
    put("term", JSONObject().apply {
        put("year", value.term.year)
        put("semester", value.term.semester)
        put("code", value.term.code)
        put("currentYear", value.term.currentYear)
        put("currentSemester", value.term.currentSemester)
        put("currentCode", value.term.currentCode)
    })
    put("task", JSONObject().apply {
        put("taskId", value.task.taskId)
        put("status", value.task.status)
        put("startAtMillis", value.task.startAtMillis)
        put("retryIntervalMillis", value.task.retryIntervalMillis)
        put("createdAtMillis", value.task.createdAtMillis)
        put("startedAtMillis", value.task.startedAtMillis ?: JSONObject.NULL)
        put("finishedAtMillis", value.task.finishedAtMillis ?: JSONObject.NULL)
        put("message", value.task.message)
        put("items", JSONArray().apply {
            value.task.items.forEach { item ->
                put(JSONObject().apply {
                    put("courseId", item.courseId)
                    put("selectionId", item.selectionId ?: JSONObject.NULL)
                    put("courseCode", item.courseCode)
                    put("courseName", item.courseName)
                    put("method", item.method)
                    put("status", item.status)
                    put("attempts", item.attempts)
                    put("message", item.message)
                    put("errorType", item.errorType ?: JSONObject.NULL)
                })
            }
        })
    })
}

internal fun decodeStoredSnatchTask(value: JSONObject): StoredCourseSnatchTask {
    val term = requireNotNull(value.optJSONObject("term"))
    val task = requireNotNull(value.optJSONObject("task"))
    val rawItems = task.optJSONArray("items") ?: JSONArray()
    val items = buildList {
        for (index in 0 until rawItems.length()) {
            val item = rawItems.optJSONObject(index) ?: continue
            add(
                CourseSnatchItem(
                    courseId = item.getString("courseId"),
                    selectionId = item.optStringOrNull("selectionId"),
                    courseCode = item.optString("courseCode"),
                    courseName = item.optString("courseName"),
                    method = item.getString("method"),
                    status = item.optString("status", "pending"),
                    attempts = item.optInt("attempts"),
                    message = item.optString("message"),
                    errorType = item.optStringOrNull("errorType"),
                ),
            )
        }
    }
    return StoredCourseSnatchTask(
        term = CourseSelectionTerm(
            year = term.getString("year"),
            semester = term.getString("semester"),
            code = term.getString("code"),
            currentYear = term.optString("currentYear"),
            currentSemester = term.optString("currentSemester"),
            currentCode = term.optString("currentCode"),
        ),
        task = CourseSnatchTask(
            taskId = task.getString("taskId"),
            status = task.getString("status"),
            startAtMillis = task.getLong("startAtMillis"),
            retryIntervalMillis = task.getLong("retryIntervalMillis"),
            createdAtMillis = task.getLong("createdAtMillis"),
            startedAtMillis = task.optLongOrNull("startedAtMillis"),
            finishedAtMillis = task.optLongOrNull("finishedAtMillis"),
            message = task.optString("message"),
            items = items,
        ),
    )
}

private fun JSONObject.optStringOrNull(key: String): String? =
    opt(key)?.takeUnless { it == JSONObject.NULL }?.toString()?.takeIf { it.isNotBlank() }

private fun JSONObject.optLongOrNull(key: String): Long? =
    opt(key)?.takeUnless { it == JSONObject.NULL }?.toString()?.toLongOrNull()
