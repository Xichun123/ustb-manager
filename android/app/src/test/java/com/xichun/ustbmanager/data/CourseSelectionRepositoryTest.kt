package com.xichun.ustbmanager.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CourseSelectionRepositoryTest {
    private val term = CourseSelectionTerm(
        year = "2025-2026",
        semester = "2",
        code = "2025-2026-2",
        currentYear = "2025-2026",
        currentSemester = "2",
        currentCode = "2025-20262",
    )

    @Test
    fun `builds the upstream selection form with overrides`() {
        val form = buildCourseQueryForm(
            term,
            method = "zytzk-b-b",
            overrides = mapOf(
                "p_id" to "internal-1",
                "p_xktjz" to "rwtjzyx",
                "pageNum" to "2",
            ),
        )

        assertEquals("2025-2026", form["p_xn"])
        assertEquals("2", form["p_xq"])
        assertEquals("2025-20262", form["p_xnxq"])
        assertEquals("zytzk-b-b", form["p_xkfsdm"])
        assertEquals("internal-1", form["p_id"])
        assertEquals("rwtjzyx", form["p_xktjz"])
        assertEquals("2", form["pageNum"])
    }

    @Test
    fun `available course keeps task and internal identifiers`() {
        val course = parseCourseSelectionRecord(
            JSONObject(
                """
                {
                  "rwh": "task-1",
                  "id": "internal-1",
                  "kcdm": "CS101",
                  "kcmc": "程序设计",
                  "xf": "3",
                  "zrl": "100",
                  "yxzrs": "80",
                  "yxzrlrs": "85",
                  "dnrl": "50",
                  "dnyxrlrs": "35",
                  "dwrl": "50",
                  "dwyxrlrs": "50",
                  "xkzt": "未选"
                }
                """.trimIndent(),
            ),
            available = true,
        )

        assertEquals("task-1", course.courseId)
        assertEquals("internal-1", course.selectionId)
        assertEquals(85, course.selectedCount)
        assertEquals(35, course.internalSelectedCount)
        assertEquals(50, course.externalSelectedCount)
        assertFalse(course.isSelected)
    }

    @Test
    fun `selected course normalizes lottery status`() {
        val pending = parseCourseSelectionRecord(
            JSONObject("""{"rwh":"task-1","id":"selected-1","cqzt":"0"}"""),
            available = false,
        )
        val selected = parseCourseSelectionRecord(
            JSONObject("""{"rwh":"task-2","id":"selected-2","cqzt":"1"}"""),
            available = false,
        )

        assertEquals("待抽签", pending.lotteryStatus)
        assertEquals("已中签", selected.lotteryStatus)
        assertEquals("selected-1", pending.selectionId)
    }

    @Test
    fun `classifies retryable and terminal selection failures`() {
        assertEquals("conflict", classifySelectionFailure("上课时间冲突"))
        assertEquals("full", classifySelectionFailure("该课程容量已满"))
        assertEquals("not_open", classifySelectionFailure("当前未到选课时间"))
        assertEquals("not_eligible", classifySelectionFailure("课程不面向当前专业"))
        assertEquals("already_selected", classifySelectionFailure("您已经选过该课程"))
        assertEquals("unknown", classifySelectionFailure("操作失败"))
    }

    @Test
    fun `scheduled task state round trips`() {
        val stored = StoredCourseSnatchTask(
            term = term,
            task = CourseSnatchTask(
                taskId = "task-id",
                status = "running",
                startAtMillis = 1000,
                retryIntervalMillis = 1000,
                createdAtMillis = 500,
                startedAtMillis = 1000,
                items = listOf(
                    CourseSnatchItem(
                        courseId = "course-1",
                        selectionId = null,
                        courseCode = "CS101",
                        courseName = "程序设计",
                        method = "zytzk-b-b",
                        status = "retrying",
                        attempts = 3,
                        message = "容量已满",
                        errorType = "full",
                    ),
                ),
            ),
        )

        val decoded = decodeStoredSnatchTask(encodeStoredSnatchTask(stored))

        assertEquals(stored, decoded)
        assertNull(decoded.task.finishedAtMillis)
        assertTrue(decoded.task.items.single().attempts == 3)
    }
}
