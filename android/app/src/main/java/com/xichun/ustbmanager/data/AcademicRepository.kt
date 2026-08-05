package com.xichun.ustbmanager.data

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

class AcademicRepository(private val client: ByytClient = ByytClient()) {
    suspend fun getNotices(page: Int = 1, pageSize: Int = 20): NoticePage {
        val result = client.postForm(
            "/component/queryTongZhiGongGaoPage",
            mapOf("pageNum" to page.toString(), "pageSize" to pageSize.toString()),
        ) as? JSONObject ?: JSONObject()
        return parseNoticePage(result, page, pageSize)
    }

    suspend fun getCalendar(term: String, month: Int): CalendarMonth {
        require(month in 1..12)
        val (year, semester) = splitTerm(term)
        val result = client.postForm(
            "/Xiaoli/queryMonthList",
            mapOf("xn" to year, "xq" to semester, "yf" to month.toString()),
            headers = mapOf("RoleCode" to "01"),
        ) as? JSONObject ?: JSONObject()
        return parseCalendar(result, term, month)
    }

    suspend fun getProgress(studentId: String, term: String): AcademicProgressData = coroutineScope {
        val profile = getAcademicProfile(studentId)
        val summary = async { getProgressSummary(profile, studentId, term) }
        val modules = async { getProgressModules(profile) }
        val courses = async { getProgressCourses(profile) }
        val warning = async { getAcademicWarning(term) }
        val (categories, progressCourses) = courses.await()
        AcademicProgressData(
            summary = summary.await(),
            modules = modules.await(),
            categories = categories,
            courses = progressCourses,
            warning = warning.await(),
        )
    }

    private suspend fun getAcademicProfile(studentId: String): JSONObject {
        val response = client.postJson(
            "/cjgl/cjzhtjcx/cjcx/getXs",
            JSONObject().apply {
                put("xjidorxh", studentId)
                put("pylx", "1")
            },
        )
        val profile = when (response) {
            is JSONArray -> response.optJSONObject(0)
            is JSONObject -> response.optJSONArray("content")?.optJSONObject(0)
                ?: response.contentObject()
            else -> null
        }
        return profile ?: throw UpstreamException("无法读取培养方案信息")
    }

    private suspend fun getProgressSummary(
        profile: JSONObject,
        studentId: String,
        term: String,
    ): AcademicProgressSummary {
        val response = client.postJson(
            "/cjgl/cjzhtjcx/cjcx/queryBxkqk",
            JSONObject().apply {
                put("xh", profile.text("xh").ifBlank { studentId })
                put("pylx", profile.text("pylx").ifBlank { "1" })
                put("nj", profile.text("nj"))
                put("jzxnxq", term.replaceLast("-", ""))
                put("xjid", profile.firstText("xjid", "id"))
                put("zyfxdm", profile.text("zyfxdm"))
                put("fah", profile.text("fah"))
            },
        )
        val status = response.unwrapObject()
        val requirements = status.optJSONObject("yqmsxf") ?: JSONObject()
        return AcademicProgressSummary(
            requiredCourses = requirements.optionalInt("YQMS"),
            completedCourses = status.optionalInt("ywcms"),
            remainingCourses = status.optionalInt("wwcms"),
            requiredCredits = requirements.optionalDouble("YQXF"),
            completedCredits = status.optionalDouble("ywcxf"),
            remainingCredits = status.optionalDouble("wwcxf"),
            creditScore = requirements.optionalDouble("XFJ"),
            majorRank = requirements.optionalInt("PM"),
            majorStudentCount = requirements.optionalInt("ZYRS"),
        )
    }

    private suspend fun getProgressModules(profile: JSONObject): List<AcademicProgressModule> {
        val response = client.postJson(
            "/cjgl/cjzhtjcx/cjcx/queryMkyq",
            profileRequest(profile),
        )
        return response.unwrapArray().objects().map(::parseProgressModule)
    }

    private suspend fun getProgressCourses(
        profile: JSONObject,
    ): Pair<List<AcademicProgressCategory>, List<AcademicProgressCourse>> {
        val request = profileRequest(profile).apply {
            put("current", 1)
            put("pageSize", 500)
        }
        val visibility = client.postJson(
            "/cjgl/cjzhtjcx/cjcx/querysfxsxflbyq",
            request,
        ).unwrapPrimitiveDouble()
        if (visibility == null || visibility <= 0) return emptyList<AcademicProgressCategory>() to emptyList()

        val response = client.postJson(
            "/cjgl/cjzhtjcx/cjcx/queryXflbyq1",
            request,
        ).unwrapObject()
        val categories = response.optJSONArray("xflbyq").objects().map(::parseProgressCategory)
        val courses = response.optJSONArray("xflbyqkc").objects()
            .filter { it.text("kcdm").isNotBlank() || it.text("kcmc").isNotBlank() }
            .map(::parseProgressCourse)
        return categories to courses
    }

    private suspend fun getAcademicWarning(requestedTerm: String): AcademicWarning {
        val term = if (requestedTerm.isNotBlank()) {
            requestedTerm
        } else {
            val current = client.postEmpty("/xjgl/xyyj/queryXnxq").unwrapObject()
            listOf(current.text("XN"), current.text("XQ")).filter { it.isNotBlank() }.joinToString("-")
        }
        val (year, semester) = splitTerm(term)
        val response = client.postForm(
            "/xjgl/xyyj/queryxsXxcj_xs",
            mapOf("xn" to year, "xq" to semester),
        ).unwrapObject()
        return AcademicWarning(
            term = term,
            hasWarning = response.text("sfyyj") == "1",
            isPublished = response.text("sffb") == "1",
            isAcknowledged = response.text("sfyhd") == "1",
            acknowledgedAt = response.nullableText("hdsj"),
            countedCredits = response.optionalDouble("xf_count"),
            earnedCourses = response.optJSONArray("data_yhd").objects().map(::parseWarningCourse),
            unearnedCourses = response.optJSONArray("data_whd").objects().map(::parseWarningCourse),
        )
    }

    private fun profileRequest(profile: JSONObject): JSONObject = JSONObject().apply {
        put("xjid", profile.firstText("xjid", "id"))
        put("zyfxdm", profile.text("zyfxdm"))
        put("pylx", profile.text("pylx").ifBlank { "1" })
        put("fah", profile.text("fah"))
    }
}

internal fun parseNoticePage(result: JSONObject, page: Int, pageSize: Int): NoticePage = NoticePage(
    items = result.optJSONArray("list").objects().map { item ->
        Notice(
            id = item.text("id"),
            title = item.text("bt"),
            sender = item.text("fsr"),
            sentAt = item.text("fssj"),
            content = item.text("nr"),
            isRead = item.text("sfck") == "1",
            isPinned = item.text("sfzd") == "1",
            hasAttachment = item.opt("fj")?.let { it != JSONObject.NULL && it.toString().isNotBlank() } == true,
            externalUrl = item.nullableText("wburl") ?: item.nullableText("url"),
        )
    },
    page = result.optionalInt("pageNum") ?: page,
    pageSize = result.optionalInt("pageSize") ?: pageSize,
    total = result.optionalInt("total") ?: 0,
)

internal fun parseCalendar(result: JSONObject, term: String, month: Int): CalendarMonth {
    val metadata = result.optJSONArray("monlist").objects()
        .firstOrNull { it.text("mm") == month.toString() } ?: JSONObject()
    val year = metadata.optionalInt("yy")
    val dates = result.optJSONArray("xlList").objects().mapNotNull { item ->
        val date = runCatching { LocalDate.parse(item.text("RQ")) }.getOrNull() ?: return@mapNotNull null
        if (date.monthValue != month || year != null && date.year != year) return@mapNotNull null
        CalendarDate(date.toString(), item.optionalInt("ZC"))
    }
    return CalendarMonth(
        term = term,
        year = year,
        month = month,
        label = metadata.text("ywrq"),
        daysInMonth = metadata.optionalInt("dayInMonth"),
        dates = dates,
    )
}

internal fun parseProgressModule(item: JSONObject): AcademicProgressModule = AcademicProgressModule(
    id = item.text("kzid"),
    parentId = item.text("fkzid"),
    name = item.text("title").ifBlank { item.text("kzmc") },
    requiredCourses = item.optionalInt("yqxdms"),
    completedCourses = item.optionalInt("wc_ms"),
    requiredCredits = item.optionalDouble("yqxdxf"),
    completedCredits = item.optionalDouble("wc_xf"),
    passed = item.optionalFlag("sftg"),
    isRequired = item.optionalFlag("sfbx"),
    remark = item.text("bz"),
    children = item.optJSONArray("children").objects().map(::parseProgressModule),
)

private fun parseProgressCategory(item: JSONObject) = AcademicProgressCategory(
    code = item.text("kclbdm"),
    name = item.text("kclbmc"),
    requiredCredits = item.optionalDouble("yqwcxf"),
    completedCredits = item.optionalDouble("ywcxf"),
    remainingCredits = item.optionalDouble("wwcxf"),
    remark = item.text("bz"),
)

private fun parseProgressCourse(item: JSONObject) = AcademicProgressCourse(
    id = item.firstText("id", "kcid", "kcdm"),
    courseCode = item.text("kcdm"),
    courseName = item.text("kcmc"),
    term = item.firstText("xnxqmc", "tjkkxnxq"),
    credits = item.optionalDouble("xf"),
    score = item.firstText("xscj", "zzcj", "cj"),
    passed = item.optionalFlag("sftg"),
    isRequired = item.optionalFlag("sfbx"),
    courseNature = item.text("kcxzmc"),
    courseCategory = item.text("kclbmc"),
    moduleName = item.text("kzmc"),
)

private fun parseWarningCourse(item: JSONObject) = AcademicWarningCourse(
    courseCode = item.text("kcdm"),
    courseName = item.text("kcmc"),
    credits = item.optionalDouble("xf"),
    term = item.text("xnxqmc"),
    score = item.text("zzzscj"),
    courseCategory = item.text("kclbmc"),
    courseNature = item.text("kcxzmc"),
)

private fun splitTerm(term: String): Pair<String, String> {
    val separator = term.lastIndexOf('-')
    if (separator <= 0 || separator == term.lastIndex) throw UpstreamException("学期信息无效")
    return term.substring(0, separator) to term.substring(separator + 1)
}

private fun String.replaceLast(old: String, new: String): String {
    val index = lastIndexOf(old)
    return if (index < 0) this else substring(0, index) + new + substring(index + old.length)
}

private fun JSONArray?.objects(): List<JSONObject> = buildList {
    if (this@objects == null) return@buildList
    for (index in 0 until length()) optJSONObject(index)?.let(::add)
}

private fun Any?.unwrapObject(): JSONObject = when (this) {
    is JSONObject -> contentObject() ?: this
    else -> JSONObject()
}

private fun Any?.unwrapArray(): JSONArray = when (this) {
    is JSONArray -> this
    is JSONObject -> optJSONArray("content") ?: JSONArray()
    else -> JSONArray()
}

private fun Any?.unwrapPrimitiveDouble(): Double? = when (this) {
    is Number -> toDouble()
    is String -> toDoubleOrNull()
    is JSONObject -> opt("content")?.let { value ->
        when (value) {
            is Number -> value.toDouble()
            else -> value.toString().toDoubleOrNull()
        }
    }
    else -> null
}

private fun JSONObject.optionalDouble(key: String): Double? = text(key).toDoubleOrNull()
private fun JSONObject.optionalInt(key: String): Int? = optionalDouble(key)?.toInt()
private fun JSONObject.optionalFlag(key: String): Boolean? = when (text(key)) {
    "1" -> true
    "0" -> false
    else -> null
}

private fun JSONObject.firstText(vararg keys: String): String =
    keys.firstNotNullOfOrNull { key -> text(key).takeIf(String::isNotBlank) }.orEmpty()
