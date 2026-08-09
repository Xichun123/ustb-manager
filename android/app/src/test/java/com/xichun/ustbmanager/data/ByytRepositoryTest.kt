package com.xichun.ustbmanager.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ByytRepositoryTest {
    @Test
    fun `parses single course rank from grade record`() {
        val grade = parseGrade(
            JSONObject(
                """
                {
                  "id": "grade-1",
                  "rwid": "task-1",
                  "xnxq": "2025-20262",
                  "kcdm": "MATH001",
                  "kcmc": "高等数学",
                  "xf": "4",
                  "xscj": "92",
                  "kcxz": "必修",
                  "sfjg": "1",
                  "pm": "3",
                  "zrs": "67"
                }
                """.trimIndent(),
            ),
        )

        assertEquals("2025-2026-2", grade.term)
        assertEquals(3, grade.rank)
        assertEquals(67, grade.rankTotal)
        assertTrue(grade.passed == true)
    }

    @Test
    fun `keeps unavailable rank empty`() {
        val grade = parseGrade(
            JSONObject("""{"id":"grade-2","xscj":"合格","pm":"","zrs":null}"""),
        )

        assertNull(grade.rank)
        assertNull(grade.rankTotal)
        assertNull(grade.passed)
    }

    @Test
    fun `parses grade component score maximum and weight`() {
        val components = parseGradeComponents(
            JSONArray(
                """
                [
                  {"FXMC":"平时成绩","DF":"90","MF":"100","LJFXBZ":"30"},
                  {"FXMC":"期末考试","DF":"82.5","MF":"100","LJFXBZ":"70"}
                ]
                """.trimIndent(),
            ),
        )

        assertEquals(2, components.size)
        assertEquals("平时成绩", components[0].name)
        assertEquals(90.0, components[0].score ?: 0.0, 0.001)
        assertEquals(100.0, components[0].maxScore ?: 0.0, 0.001)
        assertEquals(30.0, components[0].weight ?: 0.0, 0.001)
        assertEquals(82.5, components[1].score ?: 0.0, 0.001)
    }
}
