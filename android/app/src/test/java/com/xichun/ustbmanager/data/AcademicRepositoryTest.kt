package com.xichun.ustbmanager.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AcademicRepositoryTest {
    @Test
    fun `normalizes notice metadata and pagination`() {
        val page = parseNoticePage(
            JSONObject(
                """
                {
                  "list": [{
                    "id": "notice-1",
                    "bt": "考试安排通知",
                    "fsr": "教务处",
                    "fssj": "2026-07-09 10:00:00",
                    "nr": "<p>请查看考试安排。</p>",
                    "sfck": "0",
                    "sfzd": "1",
                    "fj": "attachment.pdf"
                  }],
                  "pageNum": 2,
                  "pageSize": 20,
                  "total": 23
                }
                """.trimIndent(),
            ),
            page = 1,
            pageSize = 10,
        )

        assertEquals(2, page.page)
        assertEquals(20, page.pageSize)
        assertEquals(23, page.total)
        assertEquals("考试安排通知", page.items.single().title)
        assertFalse(page.items.single().isRead)
        assertTrue(page.items.single().isPinned)
        assertTrue(page.items.single().hasAttachment)
        assertNull(page.items.single().externalUrl)
    }

    @Test
    fun `calendar keeps only dates from the requested month`() {
        val calendar = parseCalendar(
            JSONObject(
                """
                {
                  "monlist": [{"yy": "2026", "mm": "7", "dayInMonth": "31", "ywrq": "July 2026"}],
                  "xlList": [
                    {"RQ": "2026-07-01", "ZC": "1"},
                    {"RQ": "2026-07-02", "ZC": ""},
                    {"RQ": "2026-08-01", "ZC": "2"},
                    {"RQ": "invalid", "ZC": "3"}
                  ]
                }
                """.trimIndent(),
            ),
            term = "2025-2026-3",
            month = 7,
        )

        assertEquals(2026, calendar.year)
        assertEquals(31, calendar.daysInMonth)
        assertEquals(listOf("2026-07-01", "2026-07-02"), calendar.dates.map { it.date })
        assertEquals(1, calendar.dates.first().week)
        assertNull(calendar.dates.last().week)
    }

    @Test
    fun `normalizes nested academic progress modules`() {
        val module = parseProgressModule(
            JSONObject(
                """
                {
                  "kzid": "root",
                  "title": "培养方案",
                  "yqxdxf": "120",
                  "wc_xf": "90",
                  "sftg": "0",
                  "children": [{
                    "kzid": "core",
                    "fkzid": "root",
                    "kzmc": "专业核心",
                    "yqxdms": "8",
                    "wc_ms": "5",
                    "sfbx": "1"
                  }]
                }
                """.trimIndent(),
            ),
        )

        assertEquals("培养方案", module.name)
        assertEquals(120.0, module.requiredCredits ?: 0.0, 0.0)
        assertFalse(module.passed ?: true)
        assertEquals("专业核心", module.children.single().name)
        assertEquals(8, module.children.single().requiredCourses)
        assertTrue(module.children.single().isRequired ?: false)
    }
}
