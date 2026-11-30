package com.xichun.ustbmanager.data.academic

import com.xichun.ustbmanager.core.model.AcademicContext
import com.xichun.ustbmanager.core.model.AcademicWarningItem
import com.xichun.ustbmanager.core.model.AcademicWarningSummary
import com.xichun.ustbmanager.core.model.CachedSnapshot
import com.xichun.ustbmanager.core.model.CalendarDayItem
import com.xichun.ustbmanager.core.model.CalendarMonthSnapshot
import com.xichun.ustbmanager.core.model.CreditCategoryRequirement
import com.xichun.ustbmanager.core.model.ExamItem
import com.xichun.ustbmanager.core.model.GradeComponent
import com.xichun.ustbmanager.core.model.GradeItem
import com.xichun.ustbmanager.core.model.GradesSnapshot
import com.xichun.ustbmanager.core.model.NoticeItem
import com.xichun.ustbmanager.core.model.NoticePage
import com.xichun.ustbmanager.core.model.OfficialGpaSummary
import com.xichun.ustbmanager.core.model.ProgressCourseItem
import com.xichun.ustbmanager.core.model.ProgressModuleNode
import com.xichun.ustbmanager.core.model.ProgressOverview
import com.xichun.ustbmanager.core.model.ProgressSnapshot
import com.xichun.ustbmanager.core.model.ScheduleCourse
import com.xichun.ustbmanager.core.model.ScheduleSnapshot
import com.xichun.ustbmanager.core.model.StudentAcademicIdentity
import com.xichun.ustbmanager.core.model.StudentProfile
import com.xichun.ustbmanager.core.model.TermOption
import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.network.ByytException
import com.xichun.ustbmanager.core.network.asArrayOrEmpty
import com.xichun.ustbmanager.core.network.asDoubleOrNull
import com.xichun.ustbmanager.core.network.asIntOrNull
import com.xichun.ustbmanager.core.network.asObjectOrNull
import com.xichun.ustbmanager.core.network.asStringOrNull
import com.xichun.ustbmanager.core.network.unwrapContent
import com.xichun.ustbmanager.core.storage.OfflineSnapshotStore
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.jsoup.Jsoup
import java.time.LocalDate
import java.time.YearMonth

class AcademicRepository(
    private val client: ByytClient,
    private val cache: OfflineSnapshotStore? = null,
) {
    fun observeProfile(): Flow<CachedSnapshot<StudentProfile>?>? =
        cache?.observe(KEY_PROFILE, StudentProfile.serializer())

    fun observeAcademicContext(): Flow<CachedSnapshot<AcademicContext>?>? =
        cache?.observe(KEY_CONTEXT, AcademicContext.serializer())

    fun observeTerms(): Flow<CachedSnapshot<List<TermOption>>?>? =
        cache?.observe(KEY_TERMS, ListSerializer(TermOption.serializer()))

    fun observeSchedule(termCode: String): Flow<CachedSnapshot<ScheduleSnapshot>?>? =
        cache?.observe("$KEY_SCHEDULE_PREFIX$termCode", ScheduleSnapshot.serializer())

    fun observeGrades(): Flow<CachedSnapshot<GradesSnapshot>?>? =
        cache?.observe(KEY_GRADES, GradesSnapshot.serializer())

    fun observeExams(termCode: String): Flow<CachedSnapshot<List<ExamItem>>?>? =
        cache?.observe("$KEY_EXAMS_PREFIX$termCode", ListSerializer(ExamItem.serializer()))

    fun observeNotices(): Flow<CachedSnapshot<NoticePage>?>? =
        cache?.observe(KEY_NOTICES_PAGE1, NoticePage.serializer())

    fun observeProgress(): Flow<CachedSnapshot<ProgressSnapshot>?>? =
        cache?.observe(KEY_PROGRESS, ProgressSnapshot.serializer())

    suspend fun fetchAndCacheProfile(): StudentProfile {
        val studentRaw = client.postEmpty("/UserManager/queryxsxx", retryOnTransient = true)
        val userMeRaw = runCatching {
            client.postEmpty("/user/me", retryOnTransient = true)
        }.getOrNull()

        val profile = AcademicParsers.parseProfile(studentRaw, userMeRaw)
            ?: throw ByytException.SessionExpired()
        cache?.save(KEY_PROFILE, NS_ACADEMIC, profile, StudentProfile.serializer())
        return profile
    }

    suspend fun fetchAndCacheAcademicContext(date: LocalDate = LocalDate.now()): AcademicContext {
        val dateStr = date.toString()
        val byDateRaw = runCatching {
            client.get("/component/getXnxqByRq", queryParams = listOf("rq" to dateStr), retryOnTransient = true)
        }.getOrNull()
        val adminRaw = runCatching {
            client.postEmpty("/component/querydangqianxnxq", retryOnTransient = true)
        }.getOrNull()

        val parsed = AcademicParsers.parseAcademicContext(dateStr, byDateRaw, adminRaw)
        val weeks = if (parsed.teachingYear.isNotBlank() && parsed.teachingSemester.isNotBlank()) {
            runCatching {
                val raw = client.postForm(
                    "/component/queryzclist",
                    formParams = listOf("xn" to parsed.teachingYear, "xq" to parsed.teachingSemester),
                    retryOnTransient = true,
                )
                AcademicParsers.parseWeekList(raw)
            }.getOrDefault(emptyList())
        } else {
            emptyList()
        }

        val full = parsed.copy(availableWeeks = weeks)
        cache?.save(KEY_CONTEXT, NS_ACADEMIC, full, AcademicContext.serializer())
        return full
    }

    suspend fun fetchAndCacheTerms(): List<TermOption> {
        val raw = client.postEmpty("/component/queryXnxq", retryOnTransient = true)
        val terms = AcademicParsers.parseTerms(raw)
        cache?.save(KEY_TERMS, NS_ACADEMIC, terms, ListSerializer(TermOption.serializer()))
        return terms
    }

    suspend fun fetchAndCacheSchedule(year: String, semester: String): ScheduleSnapshot {
        val termCode = AcademicParsers.normalizeTermCode("$year-$semester")
        val raw = client.postForm(
            path = "/Xskbcx/queryXskbcxList",
            formParams = listOf(
                "sfmrdqxq" to "true",
                "xn" to year,
                "xq" to semester,
                "bs" to "2",
                "xskb" to "1",
                "bjkb" to "0",
                "gwckb" to "0",
                "tabs" to "1",
                "sfxsgwc" to "1",
                "sxbj" to "",
            ),
            retryOnTransient = true,
        )
        val courses = AcademicParsers.parseSchedule(raw)
        val weeks = runCatching {
            val wRaw = client.postForm(
                "/component/queryzclist",
                formParams = listOf("xn" to year, "xq" to semester),
                retryOnTransient = true,
            )
            AcademicParsers.parseWeekList(wRaw).maxOrNull() ?: 20
        }.getOrDefault(20)
        val snapshot = ScheduleSnapshot(
            termCode = termCode,
            courses = courses,
            totalWeeks = maxOf(weeks, courses.flatMap { it.weeks }.maxOrNull() ?: 16),
        )
        cache?.save("$KEY_SCHEDULE_PREFIX$termCode", NS_ACADEMIC, snapshot, ScheduleSnapshot.serializer())
        return snapshot
    }

    suspend fun fetchAndCacheGrades(): GradesSnapshot {
        val body = buildJsonObject {
            put("xn", JsonNull)
            put("xq", JsonNull)
            put("kcmc", JsonNull)
            put("cxbj", JsonPrimitive("-1"))
            put("pylx", JsonPrimitive("1"))
            put("current", JsonPrimitive(1))
            put("pageSize", JsonPrimitive(1000))
            put("xscjlb", JsonNull)
            put("sffx", JsonNull)
            put("yhdm", JsonPrimitive("")) // Mandatory field: omitting causes BYYT code=500
        }.toString()

        val gradesRaw = client.postJson("/cjgl/grcjcx/grcjcx", body, retryOnTransient = true)
        val items = AcademicParsers.parseGrades(gradesRaw)

        val gpaRaw = runCatching {
            client.postEmpty("/cjgl/grcjcx/getgpa", retryOnTransient = true)
        }.getOrNull()
        val summary = AcademicParsers.parseOfficialGpa(gpaRaw, items)

        val snapshot = GradesSnapshot(summary = summary, items = items)
        cache?.save(KEY_GRADES, NS_ACADEMIC, snapshot, GradesSnapshot.serializer())
        return snapshot
    }

    suspend fun fetchGradeComponents(grade: GradeItem): Result<List<GradeComponent>> {
        if (grade.id.isBlank() || grade.taskId.isBlank()) {
            return Result.success(emptyList())
        }
        return try {
            val raw = client.postForm(
                path = "/cjgl/grcjcx/seeFx",
                formParams = listOf(
                    "rwid" to grade.taskId,
                    "cjid" to grade.id,
                ),
                extraHeaders = mapOf(
                    "Origin" to ByytClient.DEFAULT_BASE_URL,
                    "Referer" to "${ByytClient.DEFAULT_BASE_URL}/cjgl/grcjcx/cjxqList",
                ),
                retryOnTransient = false,
            )
            Result.success(AcademicParsers.parseGradeComponents(raw))
        } catch (e: ByytException.Upstream) {
            if (e.statusCode == 403) {
                Result.failure(IllegalStateException("学校教务系统暂未开放该课程的评分组成明细"))
            } else {
                Result.failure(e)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun fetchAndCacheExams(year: String, semester: String): List<ExamItem> {
        val termCode = AcademicParsers.normalizeTermCode("$year-$semester")
        val raw = client.postForm(
            path = "/kscxtj/queryXsksByxhList",
            formParams = listOf(
                "ppylx" to "1",
                "pxn" to year,
                "pxq" to semester,
                "pkssjdm" to "",
                "pkkyx" to "",
                "pageNum" to "1",
                "pageSize" to "100",
            ),
            retryOnTransient = true,
        )
        val exams = AcademicParsers.parseExams(raw)
        cache?.save("$KEY_EXAMS_PREFIX$termCode", NS_ACADEMIC, exams, ListSerializer(ExamItem.serializer()))
        return exams
    }

    suspend fun fetchNotices(pageNum: Int = 1, pageSize: Int = 20): NoticePage {
        val raw = client.postForm(
            path = "/component/queryTongZhiGongGaoPage",
            formParams = listOf(
                "pageNum" to pageNum.toString(),
                "pageSize" to pageSize.toString(),
            ),
            retryOnTransient = true,
        )
        val page = AcademicParsers.parseNoticePage(raw, fallbackPage = pageNum, fallbackSize = pageSize)
        if (pageNum == 1) {
            cache?.save(KEY_NOTICES_PAGE1, NS_ACADEMIC, page, NoticePage.serializer())
        }
        return page
    }

    suspend fun fetchCalendarMonth(
        year: String,
        semester: String,
        month: Int,
        roleCode: String = "01",
    ): CalendarMonthSnapshot {
        val raw = client.postForm(
            path = "/Xiaoli/queryMonthList",
            formParams = listOf(
                "xn" to year,
                "xq" to semester,
                "yf" to month.toString(),
            ),
            extraHeaders = mapOf("RoleCode" to roleCode.ifBlank { "01" }),
            retryOnTransient = true,
        )
        return AcademicParsers.parseCalendarMonth(
            raw = raw,
            termCode = AcademicParsers.normalizeTermCode("$year-$semester"),
            requestedMonth = month,
        )
    }

    suspend fun fetchAndCacheProgress(
        studentId: String,
        termCode: String? = null,
    ): ProgressSnapshot {
        // Always call getXs first — never slice U-prefix studentId to infer gradeYear!
        val xsBody = buildJsonObject {
            put("xjidorxh", JsonPrimitive(studentId))
            put("pylx", JsonPrimitive("1"))
        }.toString()
        val xsRaw = client.postJson("/cjgl/cjzhtjcx/cjcx/getXs", xsBody, retryOnTransient = true)
        val identity = AcademicParsers.parseAcademicIdentity(xsRaw)
            ?: throw ByytException.Upstream(200, "未能获取培养方案学籍信息")

        val compactTerm = termCode?.let { AcademicParsers.toCompactTerm(it) }.orEmpty()
        val statusBody = buildJsonObject {
            put("xh", JsonPrimitive(identity.studentId))
            put("pylx", JsonPrimitive(identity.trainingType))
            put("nj", JsonPrimitive(identity.gradeYear))
            put("jzxnxq", JsonPrimitive(compactTerm))
            put("xjid", JsonPrimitive(identity.internalId))
            put("zyfxdm", JsonPrimitive(identity.directionCode))
            put("fah", JsonPrimitive(identity.planId))
        }.toString()

        val overview = runCatching {
            val raw = client.postJson("/cjgl/cjzhtjcx/cjcx/queryBxkqk", statusBody, retryOnTransient = true)
            AcademicParsers.parseProgressOverview(raw)
        }.getOrDefault(ProgressOverview())

        val modulesBody = buildJsonObject {
            put("xjid", JsonPrimitive(identity.internalId))
            put("zyfxdm", JsonPrimitive(identity.directionCode))
            put("fah", JsonPrimitive(identity.planId))
            put("pylx", JsonPrimitive(identity.trainingType))
        }.toString()
        val modules = runCatching {
            val raw = client.postJson("/cjgl/cjzhtjcx/cjcx/queryMkyq", modulesBody, retryOnTransient = true)
            AcademicParsers.parseProgressModules(raw)
        }.getOrDefault(emptyList())

        val detailBody = buildJsonObject {
            put("current", JsonPrimitive(1))
            put("pageSize", JsonPrimitive(500))
            put("xjid", JsonPrimitive(identity.internalId))
            put("zyfxdm", JsonPrimitive(identity.directionCode))
            put("pylx", JsonPrimitive(identity.trainingType))
            put("fah", JsonPrimitive(identity.planId))
        }.toString()

        val showCategoryDetails = runCatching {
            val gateRaw = client.postJson("/cjgl/cjzhtjcx/cjcx/querysfxsxflbyq", detailBody, retryOnTransient = true)
            val unwrapped = gateRaw.unwrapContent()
            (unwrapped.asIntOrNull() ?: 0) > 0
        }.getOrDefault(false)

        val (categories, courses) = if (showCategoryDetails) {
            runCatching {
                val raw = client.postJson("/cjgl/cjzhtjcx/cjcx/queryXflbyq1", detailBody, retryOnTransient = true)
                AcademicParsers.parseCategoryDetails(raw)
            }.getOrDefault(emptyList<CreditCategoryRequirement>() to emptyList())
        } else {
            emptyList<CreditCategoryRequirement>() to emptyList()
        }

        val warnings = runCatching { fetchAcademicWarnings() }.getOrNull()

        val snapshot = ProgressSnapshot(
            overview = overview,
            modules = modules,
            categories = categories,
            courses = courses,
            warnings = warnings,
        )
        cache?.save(KEY_PROGRESS, NS_ACADEMIC, snapshot, ProgressSnapshot.serializer())
        return snapshot
    }

    suspend fun fetchAcademicWarnings(): AcademicWarningSummary? {
        val termRaw = client.postEmpty("/xjgl/xyyj/queryXnxq", retryOnTransient = true).unwrapContent().asObjectOrNull()
            ?: return null
        val xn = termRaw["XN"].asStringOrNull() ?: termRaw["xn"].asStringOrNull() ?: return null
        val xq = termRaw["XQ"].asStringOrNull() ?: termRaw["xq"].asStringOrNull() ?: return null
        val raw = client.postForm(
            "/xjgl/xyyj/queryxsXxcj_xs",
            formParams = listOf("xn" to xn, "xq" to xq),
            retryOnTransient = true,
        )
        return AcademicParsers.parseAcademicWarnings(raw, AcademicParsers.normalizeTermCode("$xn-$xq"))
    }

    companion object {
        const val NS_ACADEMIC = "academic"
        const val KEY_PROFILE = "profile"
        const val KEY_CONTEXT = "academic_context"
        const val KEY_TERMS = "terms"
        const val KEY_SCHEDULE_PREFIX = "schedule_"
        const val KEY_GRADES = "grades"
        const val KEY_EXAMS_PREFIX = "exams_"
        const val KEY_NOTICES_PAGE1 = "notices_p1"
        const val KEY_PROGRESS = "progress"
    }
}

object AcademicParsers {
    private val termRegex = Regex("""^(\d{4}-\d{4})-?([123])$""")
    private val scheduleKeyRegex = Regex("""xq([1-7])_jc\d+""", RegexOption.IGNORE_CASE)
    private val campusPrefixRegex = Regex("""^【([^】]+)】(.*)$""")
    private val weekRangeRegex = Regex("""(\d+)\s*-\s*(\d+)|(\d+)""")

    fun normalizeTermCode(raw: String): String {
        val trimmed = raw.trim()
        val match = termRegex.matchEntire(trimmed) ?: return trimmed
        return "${match.groupValues[1]}-${match.groupValues[2]}"
    }

    fun toCompactTerm(termCode: String): String {
        val normalized = normalizeTermCode(termCode)
        val match = termRegex.matchEntire(normalized) ?: return normalized
        return "${match.groupValues[1]}${match.groupValues[2]}"
    }

    fun splitTermCode(termCode: String): Pair<String, String>? {
        val match = termRegex.matchEntire(termCode.trim()) ?: return null
        return match.groupValues[1] to match.groupValues[2]
    }

    fun parseProfile(studentRaw: JsonElement?, userMeRaw: JsonElement?): StudentProfile? {
        val studentPayload = studentRaw.unwrapContent()
        val studentObj = when (studentPayload) {
            is JsonObject -> studentPayload
            is JsonArray -> studentPayload.firstOrNull().asObjectOrNull()
            else -> null
        }
        val userObj = userMeRaw.unwrapContent().asObjectOrNull()

        val studentId = studentObj?.get("XH").asStringOrNull()
            ?: userObj?.get("userId").asStringOrNull()
            ?: userObj?.get("username").asStringOrNull()
            ?: return null

        val roleCode = userObj?.get("rolecode").asArrayOrEmpty().firstOrNull().asStringOrNull()
            ?: userObj?.get("role").asArrayOrEmpty().firstOrNull().asObjectOrNull()?.get("jsdm").asStringOrNull()
            ?: "01"

        return StudentProfile(
            studentId = studentId,
            internalId = studentObj?.get("ID").asStringOrNull()
                ?: userObj?.get("id").asStringOrNull().orEmpty(),
            name = studentObj?.get("XM").asStringOrNull()
                ?: userObj?.get("xm").asStringOrNull().orEmpty(),
            college = studentObj?.get("YXMC").asStringOrNull()
                ?: userObj?.get("bmmc").asStringOrNull().orEmpty(),
            major = studentObj?.get("ZYMC").asStringOrNull().orEmpty(),
            className = studentObj?.get("BJMC").asStringOrNull().orEmpty(),
            gradeLabel = studentObj?.get("NJMC").asStringOrNull().orEmpty(),
            email = studentObj?.get("DZYX").asStringOrNull().orEmpty(),
            phone = studentObj?.get("LXDH").asStringOrNull().orEmpty(),
            trainingType = studentObj?.get("PYLX").asStringOrNull()
                ?: userObj?.get("pylx").asStringOrNull()
                ?: "1",
            roleCode = roleCode,
        )
    }

    fun parseAcademicContext(
        date: String,
        byDateRaw: JsonElement?,
        adminRaw: JsonElement?,
    ): AcademicContext {
        val adminObj = adminRaw.unwrapContent().asObjectOrNull()
        val adminYear = adminObj?.get("XN").asStringOrNull()
            ?: adminObj?.get("xn").asStringOrNull().orEmpty()
        val adminSem = adminObj?.get("XQ").asStringOrNull()
            ?: adminObj?.get("xq").asStringOrNull().orEmpty()
        val adminCode = normalizeTermCode(
            adminObj?.get("XNXQ").asStringOrNull()
                ?: adminObj?.get("xnxq").asStringOrNull()
                ?: if (adminYear.isNotBlank() && adminSem.isNotBlank()) "$adminYear-$adminSem" else "",
        )

        val byDateObj = byDateRaw.unwrapContent().asObjectOrNull()?.get("rqxnxq").asObjectOrNull()
            ?: byDateRaw.unwrapContent().asObjectOrNull()
        val dateYear = byDateObj?.get("xn").asStringOrNull().orEmpty()
        val dateSem = byDateObj?.get("xq").asStringOrNull().orEmpty()
        val week = byDateObj?.get("zc").asIntOrNull()?.takeIf { it > 0 }

        val teachingYear = dateYear.ifBlank { adminYear }
        val teachingSem = if (dateYear.isNotBlank()) dateSem else adminSem
        val teachingCode = normalizeTermCode(
            byDateObj?.get("xnxq").asStringOrNull()?.takeIf { dateYear.isNotBlank() }
                ?: if (teachingYear.isNotBlank() && teachingSem.isNotBlank()) "$teachingYear-$teachingSem" else adminCode,
        )

        return AcademicContext(
            date = date,
            teachingYear = teachingYear,
            teachingSemester = teachingSem,
            teachingTermCode = teachingCode,
            administrativeYear = adminYear.ifBlank { teachingYear },
            administrativeSemester = adminSem.ifBlank { teachingSem },
            administrativeTermCode = adminCode.ifBlank { teachingCode },
            currentWeek = week,
            isInTeachingWeek = dateYear.isNotBlank() && dateSem.isNotBlank() && week != null,
        )
    }

    fun parseTerms(raw: JsonElement?): List<TermOption> {
        val arr = raw.unwrapContent().asArrayOrEmpty()
        return arr.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val year = obj["xn"].asStringOrNull() ?: obj["XN"].asStringOrNull() ?: return@mapNotNull null
            val sem = obj["xq"].asStringOrNull() ?: obj["XQ"].asStringOrNull() ?: return@mapNotNull null
            val rawCode = obj["xnxq"].asStringOrNull() ?: "$year-$sem"
            TermOption(
                year = year,
                semester = sem,
                termCode = normalizeTermCode(rawCode),
                name = obj["xqmc"].asStringOrNull().orEmpty(),
                isCurrent = obj["sfdqxq"].asStringOrNull() == "1",
            )
        }
    }

    fun parseWeekList(raw: JsonElement?): List<Int> =
        raw.unwrapContent().asArrayOrEmpty()
            .mapNotNull { it.asObjectOrNull()?.get("ZC").asIntOrNull() ?: it.asObjectOrNull()?.get("zc").asIntOrNull() }
            .filter { it > 0 }
            .distinct()
            .sorted()

    fun parseWeeks(weekText: String): List<Int> {
        if (weekText.isBlank()) return emptyList()
        val oddOnly = weekText.contains("单")
        val evenOnly = weekText.contains("双")
        val weeks = LinkedHashSet<Int>()
        for (match in weekRangeRegex.findAll(weekText)) {
            val start = match.groupValues[1].toIntOrNull()
            val end = match.groupValues[2].toIntOrNull()
            val single = match.groupValues[3].toIntOrNull()
            if (start != null && end != null && start <= end) {
                for (w in start..end) {
                    if (matchesParity(w, oddOnly, evenOnly)) weeks.add(w)
                }
            } else if (single != null) {
                if (matchesParity(single, oddOnly, evenOnly)) weeks.add(single)
            }
        }
        return weeks.sorted()
    }

    private fun matchesParity(week: Int, oddOnly: Boolean, evenOnly: Boolean): Boolean = when {
        oddOnly && !evenOnly -> week % 2 == 1
        evenOnly && !oddOnly -> week % 2 == 0
        else -> true
    }

    fun parseSchedule(raw: JsonElement?): List<ScheduleCourse> {
        val arr = raw.unwrapContent().asArrayOrEmpty()
        val seenKeys = LinkedHashSet<String>()
        val result = ArrayList<ScheduleCourse>()

        for (elem in arr) {
            val obj = elem.asObjectOrNull() ?: continue
            val key = obj["key"].asStringOrNull().orEmpty()
            val weekday = scheduleKeyRegex.find(key)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
            val startPeriod = obj["ksjc"].asIntOrNull() ?: 0
            val endPeriod = obj["jsjc"].asIntOrNull() ?: 0
            if (weekday !in 1..7 || startPeriod <= 0 || endPeriod < startPeriod) continue

            val kbxx = obj["kbxx"].asStringOrNull().orEmpty()
            val lines = kbxx.split('\n').map { it.trim() }
            val courseName = lines.getOrNull(0).orEmpty()
            if (courseName.isBlank()) continue
            val teacher = lines.getOrNull(1).orEmpty()
            val weekText = lines.getOrNull(2).orEmpty()
            val rawLocation = lines.getOrNull(3).orEmpty()
            val periodText = lines.getOrNull(4).orEmpty().ifBlank { "第${startPeriod}-${endPeriod}节" }

            val campusMatch = campusPrefixRegex.matchEntire(rawLocation)
            val campus = campusMatch?.groupValues?.getOrNull(1)?.trim().orEmpty()
            val location = campusMatch?.groupValues?.getOrNull(2)?.trim() ?: rawLocation

            val courseCode = obj["kcdm"].asStringOrNull().orEmpty()
            val dedupKey = listOf(
                courseCode,
                courseName,
                teacher,
                weekday.toString(),
                startPeriod.toString(),
                endPeriod.toString(),
                weekText,
                location,
            ).joinToString("|")

            if (!seenKeys.add(dedupKey)) continue

            result.add(
                ScheduleCourse(
                    id = obj["id"].asStringOrNull() ?: dedupKey,
                    courseCode = courseCode,
                    courseName = courseName,
                    teacher = teacher,
                    weekday = weekday,
                    startPeriod = startPeriod,
                    endPeriod = endPeriod,
                    weeks = parseWeeks(weekText),
                    weekText = weekText,
                    campus = campus,
                    location = location,
                    periodText = periodText,
                ),
            )
        }
        return result.sortedWith(compareBy<ScheduleCourse> { it.weekday }.thenBy { it.startPeriod }.thenBy { it.courseName })
    }

    fun parseGrades(raw: JsonElement?): List<GradeItem> {
        val unwrapped = raw.unwrapContent()
        val list = when (unwrapped) {
            is JsonObject -> unwrapped["list"].asArrayOrEmpty()
            is JsonArray -> unwrapped
            else -> JsonArray(emptyList())
        }
        return list.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val courseName = obj["kcmc"].asStringOrNull().orEmpty()
            if (courseName.isBlank()) return@mapNotNull null
            val score = obj["xscj"].asStringOrNull() ?: obj["xscjen"].asStringOrNull().orEmpty()
            val passed = inferPassed(obj["sfjg"].asStringOrNull(), score)
            val rawTerm = obj["xnxq"].asStringOrNull() ?: obj["xnxqmc"].asStringOrNull().orEmpty()
            GradeItem(
                id = obj["id"].asStringOrNull().orEmpty(),
                taskId = obj["rwid"].asStringOrNull().orEmpty(),
                termCode = normalizeTermCode(rawTerm),
                courseCode = obj["kcdm"].asStringOrNull().orEmpty(),
                courseName = courseName,
                credit = obj["xf"].asDoubleOrNull(),
                hours = obj["xs"].asDoubleOrNull(),
                score = score,
                nature = obj["kcxz"].asStringOrNull().orEmpty(),
                category = obj["kclb"].asStringOrNull().orEmpty(),
                college = obj["yxmc"].asStringOrNull().orEmpty(),
                attempt = obj["bkcx"].asStringOrNull().orEmpty(),
                passed = passed,
                rank = obj["pm"].asIntOrNull(),
                totalStudents = obj["zrs"].asIntOrNull(),
            )
        }
    }

    fun inferPassed(sfjg: String?, score: String): Boolean? {
        if (sfjg == "1") return true
        if (sfjg == "0") return false
        val numeric = score.toDoubleOrNull()
        if (numeric != null) return numeric >= 60.0
        val trimmed = score.trim()
        return when {
            trimmed in setOf("合格", "通过", "及格", "优", "良", "中", "优秀", "良好", "中等", "Pass") -> true
            trimmed in setOf("不合格", "不通过", "不及格", "差", "缺考", "旷考", "Fail") -> false
            else -> null
        }
    }

    fun parseOfficialGpa(raw: JsonElement?, fallbackItems: List<GradeItem> = emptyList()): OfficialGpaSummary {
        val obj = raw.unwrapContent().asObjectOrNull()
        val passedItems = fallbackItems.filter { it.passed == true }
        val fallbackCredits = passedItems.mapNotNull { it.credit }.sum()
            .takeIf { passedItems.isNotEmpty() }
            ?.let { String.format(java.util.Locale.US, "%.1f", it) }

        return OfficialGpaSummary(
            officialGpa = obj?.get("GPA").asStringOrNull()
                ?: obj?.get("gpa").asStringOrNull()
                ?: obj?.get("PJXFJD").asStringOrNull()
                ?: obj?.get("ZPJXFJD").asStringOrNull(),
            earnedCredits = obj?.get("HDXF").asStringOrNull() ?: fallbackCredits,
            passedCourses = obj?.get("TGKC").asIntOrNull() ?: passedItems.size.takeIf { fallbackItems.isNotEmpty() },
            rank = obj?.get("PM").asIntOrNull(),
            totalStudents = obj?.get("ZRS").asIntOrNull(),
            rankPercent = obj?.get("BL").asStringOrNull(),
        )
    }

    fun parseGradeComponents(raw: JsonElement?): List<GradeComponent> {
        val arr = raw.unwrapContent().asArrayOrEmpty()
        return arr.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val name = obj["FXMC"].asStringOrNull() ?: obj["fxmc"].asStringOrNull() ?: return@mapNotNull null
            GradeComponent(
                name = name,
                score = obj["DF"].asStringOrNull() ?: obj["df"].asStringOrNull() ?: "-",
                maxScore = obj["MF"].asStringOrNull() ?: obj["mf"].asStringOrNull() ?: "-",
                weightPercent = obj["LJFXBZ"].asStringOrNull() ?: obj["ljfxbz"].asStringOrNull() ?: "-",
            )
        }
    }

    fun parseExams(raw: JsonElement?): List<ExamItem> {
        val unwrapped = raw.unwrapContent()
        val list = when (unwrapped) {
            is JsonObject -> unwrapped["list"].asArrayOrEmpty()
            is JsonArray -> unwrapped
            else -> JsonArray(emptyList())
        }
        return list.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val name = obj["KCMC"].asStringOrNull() ?: return@mapNotNull null
            val xn = obj["XN"].asStringOrNull().orEmpty()
            val xq = obj["XQ"].asStringOrNull().orEmpty()
            val termCode = normalizeTermCode(
                obj["XNXQMC"].asStringOrNull() ?: if (xn.isNotBlank() && xq.isNotBlank()) "$xn-$xq" else "",
            )
            ExamItem(
                id = obj["ROW_ID"].asStringOrNull()
                    ?: obj["KSHKID"].asStringOrNull()
                    ?: obj["KSBH"].asStringOrNull()
                    ?: "$name-${obj["KSRQ"].asStringOrNull().orEmpty()}",
                termCode = termCode,
                courseCode = obj["KCDM"].asStringOrNull().orEmpty(),
                courseName = name,
                examBatch = obj["KSSJDMC"].asStringOrNull().orEmpty(),
                date = obj["KSRQ"].asStringOrNull().orEmpty(),
                dateLabel = obj["KSRQ2"].asStringOrNull() ?: obj["KSRQ"].asStringOrNull().orEmpty(),
                timeRange = obj["KSJTSJ"].asStringOrNull().orEmpty(),
                week = obj["DJZ"].asIntOrNull(),
                weekdayLabel = obj["XQJMC"].asStringOrNull().orEmpty(),
                building = obj["JXLMC"].asStringOrNull().orEmpty(),
                room = obj["CDMC"].asStringOrNull() ?: obj["JXCDMC"].asStringOrNull().orEmpty(),
                seatNumber = obj["ZWH"].asStringOrNull(),
                college = obj["KKYXMC"].asStringOrNull().orEmpty(),
                remark = obj["JKJSBZ"].asStringOrNull(),
            )
        }.sortedWith(compareBy<ExamItem> { it.date.ifBlank { "9999-99-99" } }.thenBy { it.timeRange })
    }

    fun parseNoticePage(raw: JsonElement?, fallbackPage: Int, fallbackSize: Int): NoticePage {
        val obj = raw.unwrapContent().asObjectOrNull()
        val list = obj?.get("list").asArrayOrEmpty()
        val items = list.mapNotNull { elem ->
            val item = elem.asObjectOrNull() ?: return@mapNotNull null
            val title = item["bt"].asStringOrNull() ?: return@mapNotNull null
            val html = item["nr"].asStringOrNull().orEmpty()
            val plain = Jsoup.parse(html).text().trim().take(8_000)
            NoticeItem(
                id = item["id"].asStringOrNull() ?: title,
                title = title,
                sender = item["fsr"].asStringOrNull().orEmpty().ifBlank { "教务处" },
                sentAt = item["fssj"].asStringOrNull().orEmpty(),
                plainPreview = plain,
                isRead = item["sfck"].asStringOrNull() == "1",
                isPinned = item["sfzd"].asStringOrNull() == "1",
                hasAttachment = !item["fj"].asStringOrNull().isNullOrBlank(),
                externalUrl = item["wburl"].asStringOrNull() ?: item["url"].asStringOrNull(),
            )
        }
        return NoticePage(
            pageNum = obj?.get("pageNum").asIntOrNull() ?: fallbackPage,
            pageSize = obj?.get("pageSize").asIntOrNull() ?: fallbackSize,
            total = obj?.get("total").asIntOrNull() ?: items.size,
            totalPages = obj?.get("pages").asIntOrNull() ?: 1,
            items = items,
        )
    }

    fun parseCalendarMonth(
        raw: JsonElement?,
        termCode: String,
        requestedMonth: Int,
        today: LocalDate = LocalDate.now(),
    ): CalendarMonthSnapshot {
        val obj = raw.unwrapContent().asObjectOrNull()
        val mon = obj?.get("monlist")
            .asArrayOrEmpty()
            .mapNotNull { it.asObjectOrNull() }
            .firstOrNull { it["mm"].asIntOrNull() == requestedMonth }
        val calYear = mon?.get("yy").asIntOrNull()
        val calMonth = requestedMonth.coerceIn(1, 12)

        val weekByDate = LinkedHashMap<LocalDate, Pair<Int?, Boolean>>()
        for (elem in obj?.get("xlList").asArrayOrEmpty()) {
            val row = elem.asObjectOrNull() ?: continue
            val rawDate = row["RQ"].asStringOrNull() ?: continue
            val parsedDate = runCatching { LocalDate.parse(rawDate) }.getOrNull() ?: continue
            if (parsedDate.monthValue != calMonth) continue
            if (calYear != null && parsedDate.year != calYear) continue
            val zc = row["ZC"].asIntOrNull()?.takeIf { it > 0 }
            val isToday = parsedDate == today || row["DQRQ"].asStringOrNull() == rawDate
            weekByDate[parsedDate] = zc to isToday
        }

        val resolvedYear = calYear ?: weekByDate.keys.firstOrNull()?.year ?: today.year
        val yearMonth = YearMonth.of(resolvedYear, calMonth)
        val daysInMonth = mon?.get("dayInMonth").asIntOrNull()?.takeIf { it in 28..31 } ?: yearMonth.lengthOfMonth()
        val lead = LocalDate.of(resolvedYear, calMonth, 1).dayOfWeek.value - 1

        val days = if (weekByDate.isEmpty()) {
            emptyList()
        } else {
            (1..yearMonth.lengthOfMonth()).map { dayNum ->
                val date = LocalDate.of(resolvedYear, calMonth, dayNum)
                val matched = weekByDate[date]
                CalendarDayItem(
                    date = date.toString(),
                    dayOfMonth = dayNum,
                    weekNumber = matched?.first,
                    isToday = matched?.second ?: (date == today),
                )
            }
        }

        return CalendarMonthSnapshot(
            termCode = termCode,
            year = resolvedYear,
            month = calMonth,
            leadEmptyDays = lead.coerceIn(0, 6),
            daysInMonth = daysInMonth,
            days = days,
        )
    }

    fun parseAcademicIdentity(raw: JsonElement?): StudentAcademicIdentity? {
        val unwrapped = raw.unwrapContent()
        val obj = when (unwrapped) {
            is JsonArray -> unwrapped.firstOrNull().asObjectOrNull()
            is JsonObject -> unwrapped
            else -> null
        } ?: return null
        val xh = obj["xh"].asStringOrNull() ?: return null
        val xjid = obj["xjid"].asStringOrNull() ?: obj["id"].asStringOrNull().orEmpty()
        return StudentAcademicIdentity(
            studentId = xh,
            internalId = xjid,
            gradeYear = obj["nj"].asStringOrNull().orEmpty(),
            planId = obj["fah"].asStringOrNull().orEmpty(),
            directionCode = obj["zyfxdm"].asStringOrNull() ?: "0",
            trainingType = obj["pylx"].asStringOrNull() ?: "1",
        )
    }

    fun parseProgressOverview(raw: JsonElement?): ProgressOverview {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return ProgressOverview()
        val yq = obj["yqmsxf"].asObjectOrNull()
        return ProgressOverview(
            requiredCourses = yq?.get("YQMS").asIntOrNull(),
            completedCourses = obj["ywcms"].asIntOrNull(),
            remainingCourses = obj["wwcms"].asIntOrNull(),
            requiredCredits = yq?.get("YQXF").asDoubleOrNull(),
            completedCredits = obj["ywcxf"].asDoubleOrNull(),
            remainingCredits = obj["wwcxf"].asDoubleOrNull(),
            creditScore = yq?.get("XFJ").asStringOrNull(),
            majorRank = yq?.get("PM").asIntOrNull(),
            majorTotal = yq?.get("ZYRS").asIntOrNull(),
        )
    }

    fun parseProgressModules(raw: JsonElement?): List<ProgressModuleNode> =
        raw.unwrapContent().asArrayOrEmpty()
            .mapNotNull { parseProgressNode(it.asObjectOrNull()) }
            .flatMap { node ->
                if (node.title.trim() == "无" && node.children.isNotEmpty()) {
                    node.children
                } else {
                    listOf(node)
                }
            }

    private fun parseProgressNode(obj: JsonObject?): ProgressModuleNode? {
        if (obj == null) return null
        val title = obj["title"].asStringOrNull() ?: obj["kzmc"].asStringOrNull() ?: return null
        val children = obj["children"].asArrayOrEmpty().mapNotNull { parseProgressNode(it.asObjectOrNull()) }
        return ProgressModuleNode(
            id = obj["kzid"].asStringOrNull() ?: title,
            parentId = obj["fkzid"].asStringOrNull().orEmpty(),
            title = title,
            requiredCredits = obj["yqxdxf"].asDoubleOrNull(),
            completedCredits = obj["wc_xf"].asDoubleOrNull(),
            requiredCourses = obj["yqxdms"].asIntOrNull(),
            completedCourses = obj["wc_ms"].asIntOrNull(),
            passed = obj["sftg"].asStringOrNull() == "1",
            required = obj["sfbx"].asStringOrNull() == "1",
            remark = obj["bz"].asStringOrNull().orEmpty(),
            children = children,
        )
    }

    fun parseCategoryDetails(raw: JsonElement?): Pair<List<CreditCategoryRequirement>, List<ProgressCourseItem>> {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return emptyList<CreditCategoryRequirement>() to emptyList()
        val categories = obj["xflbyq"].asArrayOrEmpty().mapNotNull { elem ->
            val row = elem.asObjectOrNull() ?: return@mapNotNull null
            val name = row["kclbmc"].asStringOrNull() ?: row["kclbdm"].asStringOrNull() ?: return@mapNotNull null
            CreditCategoryRequirement(
                categoryCode = row["kclbdm"].asStringOrNull().orEmpty(),
                categoryName = name,
                requiredCredits = row["yqwcxf"].asDoubleOrNull(),
                completedCredits = row["ywcxf"].asDoubleOrNull(),
                remainingCredits = row["wwcxf"].asDoubleOrNull(),
            )
        }
        val courses = obj["xflbyqkc"].asArrayOrEmpty().mapNotNull { elem ->
            val row = elem.asObjectOrNull() ?: return@mapNotNull null
            val code = row["kcdm"].asStringOrNull().orEmpty()
            val name = row["kcmc"].asStringOrNull().orEmpty()
            // Filter out blank placeholder rows emitted by BYYT
            if (code.isBlank() && name.isBlank()) return@mapNotNull null
            ProgressCourseItem(
                id = row["id"].asStringOrNull() ?: row["kcid"].asStringOrNull() ?: "$code-$name",
                courseCode = code,
                courseName = name,
                termCode = normalizeTermCode(
                    row["xnxqmc"].asStringOrNull() ?: row["tjkkxnxq"].asStringOrNull().orEmpty(),
                ),
                credit = row["xf"].asDoubleOrNull(),
                score = row["xscj"].asStringOrNull()
                    ?: row["zzcj"].asStringOrNull()
                    ?: row["cj"].asStringOrNull().orEmpty(),
                passed = row["sftg"].asStringOrNull() == "1",
                categoryName = row["kclbmc"].asStringOrNull().orEmpty(),
                moduleName = row["kzmc"].asStringOrNull().orEmpty(),
            )
        }
        return categories to courses
    }

    fun parseAcademicWarnings(raw: JsonElement?, termCode: String): AcademicWarningSummary? {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return null
        fun parseList(key: String): List<AcademicWarningItem> =
            obj[key].asArrayOrEmpty().mapNotNull { elem ->
                val row = elem.asObjectOrNull() ?: return@mapNotNull null
                val name = row["kcmc"].asStringOrNull() ?: return@mapNotNull null
                AcademicWarningItem(
                    courseCode = row["kcdm"].asStringOrNull().orEmpty(),
                    courseName = name,
                    credit = row["xf"].asDoubleOrNull(),
                    termCode = normalizeTermCode(row["xnxqmc"].asStringOrNull().orEmpty()),
                    score = row["zzzscj"].asStringOrNull().orEmpty(),
                    category = row["kclbmc"].asStringOrNull().orEmpty(),
                    nature = row["kcxzmc"].asStringOrNull().orEmpty(),
                )
            }

        return AcademicWarningSummary(
            termCode = termCode,
            hasWarning = obj["sfyyj"].asStringOrNull() == "1",
            published = obj["sffb"].asStringOrNull() == "1",
            acknowledged = obj["sfyhd"].asStringOrNull() == "1",
            creditCount = obj["xf_count"].asStringOrNull().orEmpty(),
            resolvedCourses = parseList("data_yhd"),
            pendingCourses = parseList("data_whd"),
        )
    }
}
