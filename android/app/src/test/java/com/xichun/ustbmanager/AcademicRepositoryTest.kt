package com.xichun.ustbmanager

import com.xichun.ustbmanager.core.model.GradeItem
import com.xichun.ustbmanager.core.model.TermOption
import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.security.CipherBox
import com.xichun.ustbmanager.core.security.InMemorySessionBackend
import com.xichun.ustbmanager.core.security.SecureSessionStore
import com.xichun.ustbmanager.data.academic.AcademicParsers
import com.xichun.ustbmanager.data.academic.AcademicRepository
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.LocalDate

class AcademicRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repository: AcademicRepository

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
        store.saveByytSession("test-session==")
        repository = AcademicRepository(
            client = ByytClient(sessionStore = store, baseUrl = server.url("/").toString()),
            cache = null,
        )
    }

    @After
    fun tearDown() {
        server.close()
    }

    @Test
    fun summerTermContextPrefersDateAwareTeachingTermOverAdministrativeTerm() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"code":200,"content":{"rqxnxq":{"xn":"2025-2026","xq":"3","zc":"1"}}}""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"XN":"2025-2026","XQ":"2","XNXQ":"2025-2026-2"}""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body("""[{"ZC":1},{"ZC":2},{"ZC":3},{"ZC":4}]""").build(),
        )

        val ctx = repository.fetchAndCacheAcademicContext(LocalDate.of(2026, 7, 10))
        assertTrue(ctx.isSummerTerm)
        assertEquals("2025-2026-3", ctx.teachingTermCode)
        assertEquals("2025-2026-2", ctx.administrativeTermCode)
        assertEquals(1, ctx.currentWeek)
        assertTrue(ctx.isInTeachingWeek)
        assertEquals(listOf(1, 2, 3, 4), ctx.availableWeeks)
    }

    @Test
    fun scheduleParserDeduplicatesCrossPeriodRowsAndHandlesOddEvenWeeks() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """[
                    {"id":"s1","key":"xq1_jc5","ksjc":"9","jsjc":"12","kcdm":"CS201","kbxx":"实验课\n张老师\n1-8周(单)\n【校本部】实验楼301\n第9-12节"},
                    {"id":"s2","key":"xq1_jc6","ksjc":"9","jsjc":"12","kcdm":"CS201","kbxx":"实验课\n张老师\n1-8周(单)\n【校本部】实验楼301\n第9-12节"},
                    {"id":"s3","key":"xq2_jc2","ksjc":"3","jsjc":"4","kcdm":"MATH002","kbxx":"线性代数\n王老师\n2-8周(双)\n【管庄校区】综合楼201\n第3-4节"}
                ]""",
            ).build(),
        )
        server.enqueue(MockResponse.Builder().code(200).body("""[{"ZC":16}]""").build())

        val snapshot = repository.fetchAndCacheSchedule("2025-2026", "2")
        assertEquals(2, snapshot.courses.size)
        val lab = snapshot.courses[0]
        assertEquals(1, lab.weekday)
        assertEquals(9, lab.startPeriod)
        assertEquals(12, lab.endPeriod)
        assertEquals(listOf(1, 3, 5, 7), lab.weeks)
        assertEquals("校本部", lab.campus)
        assertEquals("实验楼301", lab.location)

        val math = snapshot.courses[1]
        assertEquals(listOf(2, 4, 6, 8), math.weeks)
        assertEquals("管庄校区", math.campus)
    }

    @Test
    fun gradesRequestAlwaysSendsYhdmAndParsesOfficialGpaAndRank() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{
                    "code":200,
                    "content":{
                        "pageNum":1,"pageSize":20,"total":2,
                        "list":[
                            {"id":"g1","rwid":"t1","xnxq":"2025-20262","kcdm":"MATH001","kcmc":"高等数学","xf":"4.0","xs":"64","xscj":"92","kcxz":"必修","kclb":"专业基础课","yxmc":"理学院","bkcx":"正考","pm":"3","zrs":"67"},
                            {"id":"g2","rwid":"t2","xnxq":"2025-2026-2","kcdm":"PE001","kcmc":"体育","xf":"1.0","xs":"32","xscj":"合格","kcxz":"必修","kclb":"公共基础课","yxmc":"体育部","bkcx":"正考","pm":null,"zrs":null}
                        ]
                    }
                }""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"HDXF":"118.5","GPA":"3.42","TGKC":"42","PM":"8","ZRS":"120","BL":"6.67"}""",
            ).build(),
        )

        val snapshot = repository.fetchAndCacheGrades()
        val gradesRequest = server.takeRequest()
        val gradesBody = gradesRequest.body?.utf8().orEmpty()
        assertTrue("Expected yhdm field in $gradesBody", gradesBody.contains("\"yhdm\":\"\""))

        assertEquals("3.42", snapshot.summary.officialGpa)
        assertEquals("118.5", snapshot.summary.earnedCredits)
        assertEquals(42, snapshot.summary.passedCourses)
        assertEquals(2, snapshot.items.size)
        assertEquals("2025-2026-2", snapshot.items[0].termCode)
        assertEquals(3, snapshot.items[0].rank)
        assertEquals(67, snapshot.items[0].totalStudents)
        assertEquals(true, snapshot.items[0].passed)
        assertEquals(true, snapshot.items[1].passed)
        assertNull(snapshot.items[1].rank)
    }

    @Test
    fun gradeComponentsHandles403GracefullyAndSendsOriginReferer() = runTest {
        server.enqueue(MockResponse.Builder().code(403).body("Forbidden").build())

        val grade = GradeItem(
            id = "g1", taskId = "t1", termCode = "2025-2026-2", courseCode = "CS101",
            courseName = "程序设计", credit = 3.0, hours = 48.0, score = "90",
            nature = "必修", category = "", college = "", attempt = "正考", passed = true,
        )
        val result = repository.fetchGradeComponents(grade)
        val req = server.takeRequest()
        assertEquals("https://byyt.ustb.edu.cn", req.headers["Origin"])
        assertEquals("https://byyt.ustb.edu.cn/cjgl/grcjcx/cjxqList", req.headers["Referer"])
        assertTrue(result.isFailure)
        assertTrue(result.exceptionOrNull()?.message.orEmpty().contains("暂未开放"))
    }

    @Test
    fun calendarSendsRoleCodeHeaderAndMatchesRequestedMonthFromMultiMonthList() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{
                    "monlist":[
                        {"yy":"2026","mm":"6","dayInMonth":30,"lead":0},
                        {"yy":"2026","mm":"7","dayInMonth":31,"lead":2}
                    ],
                    "xlList":[
                        {"RQ":"2026-06-30","ZC":18,"XNXQ":"2025-20262"},
                        {"RQ":"2026-07-01","ZC":"","XNXQ":"2025-20263"},
                        {"RQ":"2026-07-02","ZC":1,"XNXQ":"2025-20263","DQRQ":"2026-07-02"}
                    ]
                }""",
            ).build(),
        )

        val cal = repository.fetchCalendarMonth("2025-2026", "3", 7, roleCode = "01")
        val req = server.takeRequest()
        assertEquals("01", req.headers["RoleCode"])
        assertEquals(2026, cal.year)
        assertEquals(7, cal.month)
        assertEquals(2, cal.leadEmptyDays) // 2026-07-01 is Wednesday -> 2 leading empty slots (Mon, Tue)
        assertEquals(31, cal.days.size)
        assertNull(cal.days[0].weekNumber)
        assertEquals(1, cal.days[1].weekNumber)
        assertTrue(cal.days[1].isToday)
    }

    @Test
    fun progressUsesGetXsForUPrefixStudentIdAndRespectsCategoryGate() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"code":200,"content":[{"xh":"U000000000","xjid":"student-internal-1","nj":"2024","fah":"plan-1","zyfxdm":"0","pylx":"1"}]}""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"code":200,"content":{"yqmsxf":{"YQMS":"40","YQXF":"120.0","XFJ":"3.5","PM":"12","ZYRS":"100"},"ywcms":"30","ywcxf":"90.0","wwcms":"10","wwcxf":"30.0"}}""",
            ).build(),
        )
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"code":200,"content":[{"kzid":"m1","fkzid":"","title":"专业核心","yqxdxf":"25.0","wc_xf":"15.0","sftg":"0","children":[]}]}""",
            ).build(),
        )
        // Visibility gate returns 0 -> MUST NOT call queryXflbyq1
        server.enqueue(MockResponse.Builder().code(200).body("""{"code":200,"content":0}""").build())
        // Warnings term + warning detail
        server.enqueue(MockResponse.Builder().code(200).body("""{"XN":"2025-2026","XQ":"2"}""").build())
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"sfyyj":"0","sffb":"1","sfyhd":"0","xf_count":"0","data_yhd":[],"data_whd":[]}""",
            ).build(),
        )

        val snapshot = repository.fetchAndCacheProgress("U000000000", "2025-2026-2")
        val xsReq = server.takeRequest() // getXs
        assertEquals("01", xsReq.headers["RoleCode"])
        val bxkReq = server.takeRequest() // queryBxkqk
        val bxkBody = bxkReq.body?.utf8().orEmpty()
        assertTrue("Expected nj=2024 in $bxkBody", bxkBody.contains("\"nj\":\"2024\""))
        assertFalse("Must never derive nj from U-prefix studentId", bxkBody.contains("\"nj\":\"U000\""))
        assertTrue("Expected compact jzxnxq in $bxkBody", bxkBody.contains("\"jzxnxq\":\"2025-20262\""))

        assertEquals(90.0, snapshot.overview.completedCredits ?: 0.0, 0.01)
        assertEquals(1, snapshot.modules.size)
        assertTrue(snapshot.categories.isEmpty())
        assertEquals(false, snapshot.warnings?.hasWarning)
    }

    @Test
    fun inferPassedCoversNumericAndChineseScores() {
        assertEquals(true, AcademicParsers.inferPassed(null, "60"))
        assertEquals(false, AcademicParsers.inferPassed(null, "59.5"))
        assertEquals(true, AcademicParsers.inferPassed(null, "合格"))
        assertEquals(false, AcademicParsers.inferPassed(null, "不及格"))
        assertEquals(false, AcademicParsers.inferPassed("0", "90"))
    }

    @Test
    fun gradesKeepsOfficialGpaNullWhenServerOmitsGpaAndPreservesRank() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"code":200,"content":{"pageNum":1,"pageSize":20,"total":1,"list":[{"id":"g1","rwid":"t1","xnxq":"2025-20262","kcdm":"MATH001","kcmc":"高等数学","xf":"4.0","xs":"64","xscj":"92","kcxz":"必修","kclb":"专业基础课","yxmc":"理学院","bkcx":"正考"}]}}""",
            ).build(),
        )
        // Live USTB /getgpa response when school config omits GPA field
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """{"HDXF":"118.5","TGKC":"42","PM":"8","ZRS":"120","BL":"6.67","PJXFJ_PM":"8","PJXFJ_PM_FW":"120"}""",
            ).build(),
        )

        val snapshot = repository.fetchAndCacheGrades()
        assertNull("Must never fabricate GPA when BYYT omits official GPA field", snapshot.summary.officialGpa)
        assertEquals(8, snapshot.summary.rank)
        assertEquals(120, snapshot.summary.totalStudents)
        assertEquals("118.5", snapshot.summary.earnedCredits)
        assertEquals(42, snapshot.summary.passedCourses)
    }

    @Test
    fun progressModulesUnwrapsDummyWuRootNodeAndPreservesRegularRoots() {
        val raw = ByytClient.DefaultJson.parseToJsonElement(
            """{"code":200,"content":[
                {"kzid":"root","fkzid":"","title":"无","sftg":"0","children":[
                    {"kzid":"m1","fkzid":"root","title":"公共基础","yqxdxf":"30.0","wc_xf":"30.0","sftg":"1","children":[]},
                    {"kzid":"m2","fkzid":"root","title":"专业核心","yqxdxf":"40.0","wc_xf":"20.0","sftg":"0","children":[]}
                ]},
                {"kzid":"m3","fkzid":"","title":"通识选修","yqxdxf":"10.0","wc_xf":"8.0","sftg":"0","children":[]}
            ]}""",
        )
        val modules = AcademicParsers.parseProgressModules(raw)
        assertEquals(listOf("公共基础", "专业核心", "通识选修"), modules.map { it.title })
    }

    @Test
    fun termOptionDisplayNameFormatsChineseSemesterWithoutRawDashOne() {
        assertEquals("2026-2027 第一学期", TermOption("2026-2027", "1", "2026-2027-1", "-1").displayName)
        assertEquals("2025-2026 第二学期", TermOption("2025-2026", "2", "2025-2026-2", "第二学期").displayName)
        assertEquals("2025-2026 夏季学期", TermOption("2025-2026", "3", "2025-2026-3", "").displayName)
    }
}
