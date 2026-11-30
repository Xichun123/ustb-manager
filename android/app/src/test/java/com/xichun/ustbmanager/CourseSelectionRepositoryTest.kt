package com.xichun.ustbmanager

import com.xichun.ustbmanager.core.model.CourseSelectionRecord
import com.xichun.ustbmanager.core.model.CourseTermInfo
import com.xichun.ustbmanager.core.model.PreflightStatus
import com.xichun.ustbmanager.core.model.SelectionFailureType
import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.security.CipherBox
import com.xichun.ustbmanager.core.security.InMemorySessionBackend
import com.xichun.ustbmanager.core.security.SecureSessionStore
import com.xichun.ustbmanager.data.course.CourseSelectionParsers
import com.xichun.ustbmanager.data.course.CourseSelectionRepository
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.net.URLDecoder

class CourseSelectionRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repository: CourseSelectionRepository

    private val sampleTerm = CourseTermInfo(
        year = "2025-2026",
        semester = "2",
        code = "2025-20262",
        currentYear = "2025-2026",
        currentSemester = "2",
        currentCode = "2025-20262",
    )

    private val sampleCourse = CourseSelectionRecord(
        courseId = "RWH001",
        selectionId = "SEL999",
        courseCode = "CS101",
        courseName = "程序设计",
        teacher = "张老师",
        credit = "3.0",
        hours = "48",
        college = "计通学院",
        category = "必修",
        campus = "校本部",
        scheduleText = "周一 1-2节",
        selectedCount = 40,
        capacity = 60,
        internalSelected = null,
        internalCapacity = null,
        externalSelected = null,
        externalCapacity = null,
        statusText = "未选",
        lotteryStatus = "",
        methodCode = "bx-b-b",
    )

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        val store = SecureSessionStore(
            cipherBox = object : CipherBox {
                override fun encrypt(plainText: String): String = plainText
                override fun decrypt(cipherText: String): String = cipherText
            },
            backend = InMemorySessionBackend(),
        )
        store.saveByytSession("course-session==")
        repository = CourseSelectionRepository(
            client = ByytClient(sessionStore = store, baseUrl = server.url("/").toString()),
        )
    }

    @After
    fun tearDown() {
        server.close()
    }

    @Test
    fun preflightSemanticsEnforce1ClearMinus9ConflictMinus1Blocked() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"1","message":"无冲突"}""").build())
        val clear = repository.preflight(sampleTerm, "bx-b-b", "SEL999")
        assertEquals(PreflightStatus.CLEAR, clear.status)
        assertTrue(clear.allowed)

        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"-9","message":"与高等数学时间冲突"}""").build())
        val conflict = repository.preflight(sampleTerm, "bx-b-b", "SEL999")
        assertEquals(PreflightStatus.CONFLICT, conflict.status)
        assertFalse(conflict.allowed)

        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"-1","message":"不在选课范围内"}""").build())
        val blocked = repository.preflight(sampleTerm, "bx-b-b", "SEL999")
        assertEquals(PreflightStatus.BLOCKED, blocked.status)
        assertFalse(blocked.allowed)
    }

    @Test
    fun selectCourseStopsBeforeWriteWhenPreflightReturnsConflict() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"-9","message":"时间冲突"}""").build())

        val result = repository.selectCourse(sampleTerm, sampleCourse, "bx-b-b")
        assertFalse(result.success)
        assertEquals(SelectionFailureType.CONFLICT, result.failureType)
        // Must NEVER call /Xsxk/addGouwuche when preflight fails
        assertEquals(1, server.requestCount)
        assertTrue(server.takeRequest().target.contains("/Xsxk/cxmtctPd"))
    }

    @Test
    fun selectCourseProceedsAfterClearPreflightUsingSelectionId() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"1","message":"无冲突"}""").build())
        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"1","message":"选课成功"}""").build())

        val result = repository.selectCourse(sampleTerm, sampleCourse, "bx-b-b")
        assertTrue(result.success)
        assertEquals(2, server.requestCount)
        server.takeRequest() // preflight
        val writeReq = server.takeRequest()
        assertTrue(writeReq.target.contains("/Xsxk/addGouwuche"))
        val decodedBody = URLDecoder.decode(writeReq.body?.utf8().orEmpty(), "UTF-8")
        assertTrue(decodedBody.contains("p_id=SEL999"))
        assertTrue(decodedBody.contains("p_xktjz=rwtjzyx"))
    }

    @Test
    fun removeFromCartSendsRepeatedArrayParams() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"jg":"1","message":"删除成功"}""").build())

        val res = repository.removeFromCart(sampleTerm, "bx-b-b", listOf("ID_A", "ID_B"))
        assertTrue(res.success)
        val req = server.takeRequest()
        val decoded = URLDecoder.decode(req.body?.utf8().orEmpty(), "UTF-8")
        assertTrue(decoded.contains("p_ids[]=ID_A"))
        assertTrue(decoded.contains("p_ids[]=ID_B"))
    }

    @Test
    fun fetchContextParsesDynamicMethodsAndHandlesEmptyAnnouncementsBody() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"p_xn":"2025-2026","p_xq":"2","p_xnxq":"2025-20262","p_dqxn":"2025-2026","p_dqxq":"2","p_dqxnxq":"2025-20262"}""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"xkgzszList":[{"xkfsdm":"bx-b-b","xkfsmc":"必修","xkms":"1","sxh":"1"},{"xkfsdm":"sztzk-b-b","xkfsmc":"素质拓展选课","xkms":"1","sxh":"2"}],"yxkcList":[]}""",
            ).build(),
        )
        server.enqueue(MockResponse.Builder().code(200).body("""[{"YXDM":"01","YXMC":"计通学院"}]""").build())
        server.enqueue(MockResponse.Builder().code(200).body("""{"code":200,"content":[{"dm":"01","mc":"核心课"}]}""").build())
        server.enqueue(MockResponse.Builder().code(200).body("""{"code":200,"content":[{"dm":"1","mc":"校本部"}]}""").build())
        // HTTP 200 empty body for announcements
        server.enqueue(MockResponse.Builder().code(200).body("").build())

        val ctx = repository.fetchContext()
        assertEquals(listOf("bx-b-b", "sztzk-b-b"), ctx.methods.map { it.code })
        assertEquals(1, ctx.categories.size)
        assertTrue(ctx.announcements.isEmpty())
    }

    @Test
    fun parseAvailablePageExtractsScheduleFromSksjSkddAndPkjgmxHtml() {
        val raw = ByytClient.DefaultJson.parseToJsonElement(
            """{
                "kxrwList":{
                    "total":2,
                    "list":[
                        {"id":"id1","rwh":"r1","kcdm":"CS1","kcmc":"算法设计","dgjsmc":"李老师","xf":"3.0","sksj":"周一3-4节","skdd":"逸夫楼201","yxzrlrs":"45","zrl":"60"},
                        {"id":"id2","rwh":"r2","kcdm":"CS2","kcmc":"计算机网络","dgjsmc":"王老师","xf":"3.0","pkjgmx":"<div>周三 5-6节<br/>机电楼302</div>","yxzrs":"30","zrl":"50"}
                    ]
                }
            }""",
        )
        val page = CourseSelectionParsers.parseAvailablePage(raw, "bx-b-b")
        assertEquals(2, page.items.size)
        assertEquals("周一3-4节 · 逸夫楼201", page.items[0].scheduleText)
        assertEquals(45, page.items[0].selectedCount)
        assertEquals(60, page.items[0].capacity)
        assertEquals("周三 5-6节 机电楼302", page.items[1].scheduleText)
        assertEquals(30, page.items[1].selectedCount)
    }

    @Test
    fun parseAvailablePageHandlesCourseLevelRequiredRowsWithXkidAndCategory() {
        val raw = ByytClient.DefaultJson.parseToJsonElement(
            """{
                "kxrwList":{
                    "total":1,
                    "list":[
                        {"xkid":"XK123","kcdm":"CS301","kcmc":"操作系统","xf":"3.5","kclbmc":"专业核心课","kcxzmc":"必修","xkzt":"已选"}
                    ]
                }
            }""",
        )
        val page = CourseSelectionParsers.parseAvailablePage(raw, "bx-b-b")
        assertEquals(1, page.items.size)
        val row = page.items[0]
        assertEquals("XK123", row.actionId)
        assertEquals("XK123", row.selectionId)
        assertEquals("已选", row.statusText)
        assertEquals("专业核心课", row.category)
        assertEquals("", row.teacher)
        assertEquals(null, row.capacity)
    }

    @Test
    fun classifyFailureMatchesAllExpectedCategories() {
        assertEquals(SelectionFailureType.CONFLICT, CourseSelectionParsers.classifyFailure("该课程与已选课程冲突"))
        assertEquals(SelectionFailureType.FULL, CourseSelectionParsers.classifyFailure("课程容量已满"))
        assertEquals(SelectionFailureType.NOT_OPEN, CourseSelectionParsers.classifyFailure("当前不在选课时间"))
        assertEquals(SelectionFailureType.NOT_ELIGIBLE, CourseSelectionParsers.classifyFailure("该课程不面向您的专业"))
        assertEquals(SelectionFailureType.ALREADY_SELECTED, CourseSelectionParsers.classifyFailure("您已选该课程"))
        assertEquals(SelectionFailureType.UNKNOWN, CourseSelectionParsers.classifyFailure("系统繁忙"))
    }
}
