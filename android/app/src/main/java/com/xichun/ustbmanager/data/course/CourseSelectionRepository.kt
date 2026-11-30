package com.xichun.ustbmanager.data.course

import com.xichun.ustbmanager.core.model.CourseAnnouncement
import com.xichun.ustbmanager.core.model.CourseMethodOption
import com.xichun.ustbmanager.core.model.CourseSelectionLog
import com.xichun.ustbmanager.core.model.CourseSelectionRecord
import com.xichun.ustbmanager.core.model.CourseTermInfo
import com.xichun.ustbmanager.core.model.FilterOption
import com.xichun.ustbmanager.core.model.PreflightResult
import com.xichun.ustbmanager.core.model.PreflightStatus
import com.xichun.ustbmanager.core.model.SelectionActionResult
import com.xichun.ustbmanager.core.model.SelectionFailureType
import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.network.asArrayOrEmpty
import com.xichun.ustbmanager.core.network.asIntOrNull
import com.xichun.ustbmanager.core.network.asObjectOrNull
import com.xichun.ustbmanager.core.network.asStringOrNull
import com.xichun.ustbmanager.core.network.unwrapContent
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import org.jsoup.Jsoup

data class CourseSelectionContext(
    val term: CourseTermInfo,
    val methods: List<CourseMethodOption>,
    val selectedCourses: List<CourseSelectionRecord>,
    val colleges: List<FilterOption>,
    val categories: List<FilterOption>,
    val campuses: List<FilterOption>,
    val announcements: List<CourseAnnouncement>,
)

data class AvailableCoursesPage(
    val items: List<CourseSelectionRecord>,
    val total: Int,
)

class CourseSelectionRepository(
    private val client: ByytClient,
) {
    @Volatile
    private var cachedColleges: List<FilterOption>? = null

    @Volatile
    private var cachedCategories: List<FilterOption>? = null

    @Volatile
    private var cachedCampuses: List<FilterOption>? = null

    fun clearMemoryCache() {
        cachedColleges = null
        cachedCategories = null
        cachedCampuses = null
    }

    suspend fun fetchContext(): CourseSelectionContext {
        val termRaw = client.postForm(
            path = "/Xsxk/queryXkdqXnxq",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = null,
                methodCode = "",
                overrides = mapOf("cxsfmt" to "0"),
            ),
            retryOnTransient = true,
        )
        val term = CourseSelectionParsers.parseTermInfo(termRaw)

        val yxRaw = client.postForm(
            path = "/Xsxk/queryYxkc",
            formParams = CourseSelectionParsers.buildBaseForm(term = term, methodCode = "yixuan"),
            retryOnTransient = true,
        )
        val (methods, selected) = CourseSelectionParsers.parseSelectedAndMethods(yxRaw)

        val colleges = cachedColleges ?: runCatching {
            val raw = client.postForm("/component/queryKkyx", listOf("nodataqx" to "1"), retryOnTransient = true)
            CourseSelectionParsers.parseFilterOptions(raw, codeKeys = listOf("YXDM", "DM", "dm"), nameKeys = listOf("YXMC", "MC", "mc"))
        }.getOrDefault(emptyList()).also { if (it.isNotEmpty()) cachedColleges = it }

        val categories = cachedCategories ?: runCatching {
            val raw = client.postForm("/component/queryKclb", listOf("pylb" to "1"), retryOnTransient = true)
            CourseSelectionParsers.parseFilterOptions(raw, codeKeys = listOf("dm", "DM"), nameKeys = listOf("mc", "MC"))
        }.getOrDefault(emptyList()).also { if (it.isNotEmpty()) cachedCategories = it }

        val campuses = cachedCampuses ?: runCatching {
            val raw = client.postEmpty("/component/queryXiaoqu", queryParams = listOf("pylx" to "3"), retryOnTransient = true)
            CourseSelectionParsers.parseFilterOptions(raw, codeKeys = listOf("dm", "DM"), nameKeys = listOf("mc", "MC"))
        }.getOrDefault(emptyList()).also { if (it.isNotEmpty()) cachedCampuses = it }

        val announcements = runCatching {
            val raw = client.postForm(
                path = "/Xsxk/queryXkggZx",
                formParams = listOf("xn" to term.year, "xq" to term.semester),
                allowEmpty = true, // HTTP 200 empty body means no announcements
                retryOnTransient = true,
            )
            CourseSelectionParsers.parseAnnouncements(raw)
        }.getOrDefault(emptyList())

        return CourseSelectionContext(
            term = term,
            methods = methods,
            selectedCourses = selected,
            colleges = colleges,
            categories = categories,
            campuses = campuses,
            announcements = announcements,
        )
    }

    suspend fun searchAvailableCourses(
        term: CourseTermInfo,
        methodCode: String,
        keyword: String = "",
        collegeCode: String = "",
        categoryCode: String = "",
        campusCode: String = "",
        facingFilter: String = "",
        pageNum: Int = 1,
        pageSize: Int = 30,
    ): AvailableCoursesPage {
        val trimmedKeyword = keyword.trim()
        val form = CourseSelectionParsers.buildBaseForm(
            term = term,
            methodCode = methodCode,
            overrides = mapOf(
                "p_gjz" to trimmedKeyword,
                "p_kc_gjz" to trimmedKeyword,
                "p_kkyx" to collegeCode,
                "p_kclb" to categoryCode,
                "p_xiaoqu" to campusCode,
                "p_sfmxzj" to facingFilter,
                "pageNum" to pageNum.toString(),
                "pageSize" to pageSize.toString(),
            ),
        )
        val cacheKey = "kxrw|${term.code}|$methodCode|$trimmedKeyword|$collegeCode|$categoryCode|$campusCode|$facingFilter|$pageNum|$pageSize"
        val raw = client.postFormSingleFlight(
            cacheKey = cacheKey,
            ttlMs = 2_000L,
            path = "/Xsxk/queryKxrw",
            formParams = form,
        )
        return CourseSelectionParsers.parseAvailablePage(raw, methodCode)
    }

    suspend fun fetchCart(term: CourseTermInfo, methodCode: String): List<CourseSelectionRecord> {
        val raw = client.postForm(
            path = "/Xsxk/queryXkgwc",
            formParams = CourseSelectionParsers.buildBaseForm(term = term, methodCode = methodCode),
            retryOnTransient = true,
        )
        return CourseSelectionParsers.parseCart(raw, methodCode)
    }

    suspend fun fetchLogs(term: CourseTermInfo): List<CourseSelectionLog> {
        val raw = client.postForm(
            path = "/Xsxk/queryXsxkrzList",
            formParams = CourseSelectionParsers.buildBaseForm(term = term, methodCode = ""),
            retryOnTransient = true,
        )
        return CourseSelectionParsers.parseLogs(raw)
    }

    /**
     * Read-only conflict preflight check.
     * Official BYYT semantics: `1` = clear (allowed), `-9` = conflict, `-1` = blocked.
     */
    suspend fun preflight(
        term: CourseTermInfo,
        methodCode: String,
        actionId: String,
    ): PreflightResult {
        val raw = client.postForm(
            path = "/Xsxk/cxmtctPd",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = term,
                methodCode = methodCode,
                overrides = mapOf("p_id" to actionId),
            ),
            retryOnTransient = false,
        )
        return CourseSelectionParsers.parsePreflight(raw)
    }

    /**
     * Direct course selection with mandatory preflight check. Never auto-retries writes.
     */
    suspend fun selectCourse(
        term: CourseTermInfo,
        course: CourseSelectionRecord,
        methodCode: String,
    ): SelectionActionResult {
        val preflightResult = preflight(term, methodCode, course.actionId)
        if (!preflightResult.allowed) {
            val type = when (preflightResult.status) {
                PreflightStatus.CONFLICT -> SelectionFailureType.CONFLICT
                PreflightStatus.BLOCKED -> SelectionFailureType.NOT_ELIGIBLE
                else -> SelectionFailureType.UNKNOWN
            }
            return SelectionActionResult(
                success = false,
                message = preflightResult.message,
                failureType = type,
                preflightResult = preflightResult,
            )
        }

        val raw = client.postForm(
            path = "/Xsxk/addGouwuche",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = term,
                methodCode = methodCode,
                overrides = mapOf(
                    "p_id" to course.actionId,
                    "p_xktjz" to "rwtjzyx",
                ),
            ),
            retryOnTransient = false,
        )
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull()
            ?: obj?.get("msg").asStringOrNull()
            ?: if (jg == "1") "选课成功" else "选课未成功"

        if (jg == "1") {
            return SelectionActionResult(success = true, message = msg, preflightResult = preflightResult)
        }

        val failureType = CourseSelectionParsers.classifyFailure(msg)
        if (failureType == SelectionFailureType.ALREADY_SELECTED) {
            val confirmed = runCatching {
                val yxRaw = client.postForm(
                    "/Xsxk/queryYxkc",
                    CourseSelectionParsers.buildBaseForm(term = term, methodCode = "yixuan"),
                    retryOnTransient = false,
                )
                CourseSelectionParsers.parseSelectedAndMethods(yxRaw).second.any {
                    it.courseId == course.courseId || it.actionId == course.actionId
                }
            }.getOrDefault(false)
            if (confirmed) {
                return SelectionActionResult(success = true, message = "该课程已在已选列表中", preflightResult = preflightResult)
            }
        }

        if (failureType == SelectionFailureType.UNKNOWN && !course.selectionId.isNullOrBlank()) {
            val diagnostic = runCatching { preflight(term, methodCode, course.selectionId) }.getOrNull()
            if (diagnostic != null && diagnostic.status == PreflightStatus.CONFLICT) {
                return SelectionActionResult(
                    success = false,
                    message = diagnostic.message,
                    failureType = SelectionFailureType.CONFLICT,
                    preflightResult = diagnostic,
                )
            }
        }

        return SelectionActionResult(
            success = false,
            message = msg,
            failureType = failureType,
            preflightResult = preflightResult,
        )
    }

    suspend fun dropCourse(
        term: CourseTermInfo,
        course: CourseSelectionRecord,
    ): SelectionActionResult {
        val raw = client.postForm(
            path = "/Xsxk/tuike",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = term,
                methodCode = "yixuan",
                overrides = mapOf("p_id" to course.actionId),
            ),
            retryOnTransient = false,
        )
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull()
            ?: obj?.get("msg").asStringOrNull()
            ?: if (jg == "1") "退课成功" else "退课未成功"
        return SelectionActionResult(
            success = jg == "1",
            message = msg,
            failureType = if (jg == "1") null else CourseSelectionParsers.classifyFailure(msg),
        )
    }

    suspend fun addToCart(
        term: CourseTermInfo,
        course: CourseSelectionRecord,
        methodCode: String,
    ): SelectionActionResult {
        val preflightResult = preflight(term, methodCode, course.actionId)
        if (!preflightResult.allowed) {
            return SelectionActionResult(
                success = false,
                message = preflightResult.message,
                failureType = if (preflightResult.status == PreflightStatus.CONFLICT) {
                    SelectionFailureType.CONFLICT
                } else {
                    SelectionFailureType.NOT_ELIGIBLE
                },
                preflightResult = preflightResult,
            )
        }
        val raw = client.postForm(
            path = "/Xsxk/addGouwuche",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = term,
                methodCode = methodCode,
                overrides = mapOf(
                    "p_id" to course.actionId,
                    "p_xktjz" to "rwtjzgwc",
                ),
            ),
            retryOnTransient = false,
        )
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull()
            ?: obj?.get("msg").asStringOrNull()
            ?: if (jg == "1") "已加入备选清单" else "加入备选清单失败"
        return SelectionActionResult(
            success = jg == "1",
            message = msg,
            failureType = if (jg == "1") null else CourseSelectionParsers.classifyFailure(msg),
            preflightResult = preflightResult,
        )
    }

    suspend fun removeFromCart(
        term: CourseTermInfo,
        methodCode: String,
        actionIds: List<String>,
    ): SelectionActionResult {
        val params = CourseSelectionParsers.buildBaseForm(term = term, methodCode = methodCode).toMutableList()
        for (id in actionIds) {
            params.add("p_ids[]" to id)
        }
        val raw = client.postForm(
            path = "/Xsxk/delGouwuche",
            formParams = params,
            retryOnTransient = false,
        )
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull()
            ?: obj?.get("msg").asStringOrNull()
            ?: if (jg == "1") "已从备选清单移除" else "移除失败"
        return SelectionActionResult(success = jg == "1", message = msg)
    }

    suspend fun submitCart(
        term: CourseTermInfo,
        methodCode: String,
    ): SelectionActionResult {
        val raw = client.postForm(
            path = "/Xsxk/addXuanke",
            formParams = CourseSelectionParsers.buildBaseForm(
                term = term,
                methodCode = methodCode,
                overrides = mapOf("p_xktjz" to "gwctjzyx"),
            ),
            retryOnTransient = false,
        )
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull()
            ?: obj?.get("msg").asStringOrNull()
            ?: if (jg == "1") "提交备选清单成功" else "提交备选清单未成功"
        return SelectionActionResult(
            success = jg == "1",
            message = msg,
            failureType = if (jg == "1") null else CourseSelectionParsers.classifyFailure(msg),
        )
    }
}

object CourseSelectionParsers {
    fun buildBaseForm(
        term: CourseTermInfo?,
        methodCode: String,
        overrides: Map<String, String> = emptyMap(),
    ): List<Pair<String, String>> {
        val compactTerm = term?.let { "${it.year}${it.semester}" }.orEmpty()
        val map = LinkedHashMap<String, String>()
        map["cxsfmt"] = "1"
        map["p_pylx"] = "1"
        map["mxpylx"] = "1"
        map["p_sfgldjr"] = "0"
        map["p_sfredis"] = "0"
        map["p_sfsyxkgwc"] = "0"
        map["p_xktjz"] = ""
        map["p_chaxunxh"] = ""
        map["p_gjz"] = ""
        map["p_skjs"] = ""
        map["p_xn"] = term?.year.orEmpty()
        map["p_xq"] = term?.semester.orEmpty()
        map["p_xnxq"] = compactTerm
        map["p_dqxn"] = term?.currentYear.orEmpty()
        map["p_dqxq"] = term?.currentSemester.orEmpty()
        map["p_dqxnxq"] = term?.currentCode.orEmpty()
        map["p_xkfsdm"] = methodCode
        map["p_xiaoqu"] = ""
        map["p_kkyx"] = ""
        map["p_kclb"] = ""
        map["p_xkxs"] = ""
        map["p_dyc"] = ""
        map["p_kkxnxq"] = ""
        map["p_id"] = ""
        map["p_sfhlctkc"] = "0"
        map["p_sfhllrlkc"] = "0"
        map["p_kxsj_xqj"] = ""
        map["p_kxsj_ksjc"] = ""
        map["p_kxsj_jsjc"] = ""
        map["p_kcdm_js"] = ""
        map["p_kcdm_cxrw"] = ""
        map["p_kcdm_cxrw_zckc"] = ""
        map["p_kc_gjz"] = ""
        map["p_xzcxtjz_nj"] = ""
        map["p_xzcxtjz_yx"] = ""
        map["p_xzcxtjz_zy"] = ""
        map["p_xzcxtjz_zyfx"] = ""
        map["p_xzcxtjz_bj"] = ""
        map["p_sfxsgwckb"] = "1"
        map["p_skyy"] = ""
        map["p_sfmxzj"] = ""
        map["p_chaxunxkfsdm"] = ""

        for ((k, v) in overrides) {
            map[k] = v
        }
        return map.entries.map { it.key to it.value }
    }

    fun parseTermInfo(raw: JsonElement?): CourseTermInfo {
        val obj = raw.unwrapContent().asObjectOrNull() ?: JsonObject(emptyMap())
        val year = obj["p_xn"].asStringOrNull().orEmpty()
        val sem = obj["p_xq"].asStringOrNull().orEmpty()
        val code = obj["p_xnxq"].asStringOrNull() ?: "$year$sem"
        val curYear = obj["p_dqxn"].asStringOrNull() ?: year
        val curSem = obj["p_dqxq"].asStringOrNull() ?: sem
        val curCode = obj["p_dqxnxq"].asStringOrNull() ?: "$curYear$curSem"
        return CourseTermInfo(
            year = year,
            semester = sem,
            code = code,
            currentYear = curYear,
            currentSemester = curSem,
            currentCode = curCode,
        )
    }

    fun parseSelectedAndMethods(raw: JsonElement?): Pair<List<CourseMethodOption>, List<CourseSelectionRecord>> {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return emptyList<CourseMethodOption>() to emptyList()
        val methods = obj["xkgzszList"].asArrayOrEmpty().mapNotNull { elem ->
            val row = elem.asObjectOrNull() ?: return@mapNotNull null
            val code = row["xkfsdm"].asStringOrNull() ?: return@mapNotNull null
            CourseMethodOption(
                code = code,
                name = row["xkfsmc"].asStringOrNull() ?: code,
                mode = row["xkms"].asStringOrNull().orEmpty(),
                order = row["sxh"].asIntOrNull() ?: 99,
            )
        }.sortedBy { it.order }

        val selected = obj["yxkcList"].asArrayOrEmpty().mapNotNull {
            parseRecord(it.asObjectOrNull(), methodCode = "yixuan", isAvailableList = false)
        }
        return methods to selected
    }

    fun parseAvailablePage(raw: JsonElement?, methodCode: String): AvailableCoursesPage {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return AvailableCoursesPage(emptyList(), 0)
        val kxrw = obj["kxrwList"].asObjectOrNull()
        val list = kxrw?.get("list").asArrayOrEmpty()
        val total = kxrw?.get("total").asIntOrNull() ?: list.size
        val items = list.mapNotNull {
            parseRecord(it.asObjectOrNull(), methodCode = methodCode, isAvailableList = true)
        }
        return AvailableCoursesPage(items = items, total = total)
    }

    fun parseCart(raw: JsonElement?, methodCode: String): List<CourseSelectionRecord> {
        val obj = raw.unwrapContent().asObjectOrNull() ?: return emptyList()
        val list = obj["gwcList"].asArrayOrEmpty().ifEmpty { obj["xkgwcList"].asArrayOrEmpty() }
        return list.mapNotNull { parseRecord(it.asObjectOrNull(), methodCode = methodCode, isAvailableList = false) }
    }

    fun parseRecord(
        obj: JsonObject?,
        methodCode: String,
        isAvailableList: Boolean,
    ): CourseSelectionRecord? {
        if (obj == null) return null
        val name = obj["kcmc"].asStringOrNull() ?: return null
        val selectionId = obj["id"].asStringOrNull() ?: obj["xkid"].asStringOrNull()
        val courseId = obj["rwh"].asStringOrNull() ?: selectionId ?: obj["kcdm"].asStringOrNull() ?: name
        val lotteryStatus = when (obj["cqzt"].asStringOrNull()) {
            "0" -> "待抽签"
            "1" -> "已中签"
            else -> ""
        }
        val hours = if (isAvailableList) {
            obj["zxs"].asStringOrNull() ?: obj["xszxs"].asStringOrNull().orEmpty()
        } else {
            obj["xs"].asStringOrNull() ?: obj["xszxs"].asStringOrNull().orEmpty()
        }
        val statusText = if (isAvailableList) {
            obj["xkzt"].asStringOrNull().orEmpty()
        } else {
            obj["xkbj"].asStringOrNull() ?: obj["xkzt"].asStringOrNull().orEmpty()
        }

        val scheduleParts = listOfNotNull(
            obj["sksj"].asStringOrNull(),
            obj["skdd"].asStringOrNull(),
        )
        val scheduleText = when {
            scheduleParts.isNotEmpty() -> scheduleParts.joinToString(" · ")
            !obj["pkjgmx"].asStringOrNull().isNullOrBlank() ->
                Jsoup.parse(obj["pkjgmx"].asStringOrNull().orEmpty()).text().replace(Regex("\\s+"), " ").trim()
            else -> obj["kcsjdd"].asStringOrNull()
                ?: obj["sksjdd"].asStringOrNull()
                ?: obj["pksj"].asStringOrNull().orEmpty()
        }

        return CourseSelectionRecord(
            courseId = courseId,
            selectionId = selectionId,
            courseCode = obj["kcdm"].asStringOrNull().orEmpty(),
            courseName = name,
            teacher = obj["dgjsmc"].asStringOrNull()
                ?: obj["rkjs"].asStringOrNull()
                ?: obj["skjs"].asStringOrNull().orEmpty(),
            credit = obj["xf"].asStringOrNull().orEmpty(),
            hours = hours,
            college = obj["kkyxmc"].asStringOrNull() ?: obj["kkdwmc"].asStringOrNull().orEmpty(),
            category = obj["kclbmc"].asStringOrNull() ?: obj["kcxzmc"].asStringOrNull().orEmpty(),
            campus = obj["xiaoqumc"].asStringOrNull() ?: obj["xqmc"].asStringOrNull().orEmpty(),
            scheduleText = scheduleText,
            selectedCount = obj["yxzrlrs"].asIntOrNull() ?: obj["yxzrs"].asIntOrNull(),
            capacity = obj["zrl"].asIntOrNull(),
            internalSelected = obj["dnyxrlrs"].asIntOrNull() ?: obj["dnyxrs"].asIntOrNull(),
            internalCapacity = obj["dnrl"].asIntOrNull(),
            externalSelected = obj["dwyxrlrs"].asIntOrNull() ?: obj["dwyxrs"].asIntOrNull(),
            externalCapacity = obj["dwrl"].asIntOrNull(),
            statusText = statusText,
            lotteryStatus = lotteryStatus,
            methodCode = obj["xkfsdm"].asStringOrNull() ?: methodCode,
        )
    }

    fun parseFilterOptions(
        raw: JsonElement?,
        codeKeys: List<String>,
        nameKeys: List<String>,
    ): List<FilterOption> {
        val arr = raw.unwrapContent().asArrayOrEmpty()
        return arr.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val code = codeKeys.firstNotNullOfOrNull { obj[it].asStringOrNull() } ?: return@mapNotNull null
            val name = nameKeys.firstNotNullOfOrNull { obj[it].asStringOrNull() } ?: code
            FilterOption(code = code, name = name)
        }
    }

    fun parseAnnouncements(raw: JsonElement?): List<CourseAnnouncement> {
        if (raw == null) return emptyList()
        val unwrapped = raw.unwrapContent()
        val list = when (unwrapped) {
            is JsonArray -> unwrapped
            is JsonObject -> unwrapped["list"].asArrayOrEmpty().ifEmpty { unwrapped["content"].asArrayOrEmpty() }
            else -> JsonArray(emptyList())
        }
        return list.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val title = obj["ggbt"].asStringOrNull()
                ?: obj["ggmc"].asStringOrNull()
                ?: obj["title"].asStringOrNull()
                ?: return@mapNotNull null
            CourseAnnouncement(
                id = obj["id"].asStringOrNull() ?: obj["ggid"].asStringOrNull() ?: title,
                title = title,
                content = obj["ggnr"].asStringOrNull() ?: obj["content"].asStringOrNull().orEmpty(),
                publishedAt = obj["fbsj"].asStringOrNull() ?: obj["cjsj"].asStringOrNull().orEmpty(),
            )
        }
    }

    fun parseLogs(raw: JsonElement?): List<CourseSelectionLog> {
        val unwrapped = raw.unwrapContent()
        val list = when (unwrapped) {
            is JsonArray -> unwrapped
            is JsonObject -> unwrapped["list"].asArrayOrEmpty()
            else -> JsonArray(emptyList())
        }
        return list.mapNotNull { elem ->
            val obj = elem.asObjectOrNull() ?: return@mapNotNull null
            val name = obj["kcmc"].asStringOrNull() ?: return@mapNotNull null
            CourseSelectionLog(
                id = obj["id"].asStringOrNull() ?: "$name-${obj["czsj"].asStringOrNull().orEmpty()}",
                courseCode = obj["kcdm"].asStringOrNull().orEmpty(),
                courseName = name,
                actionName = obj["czlxmc"].asStringOrNull() ?: obj["czlx"].asStringOrNull().orEmpty(),
                operatedAt = obj["czsj"].asStringOrNull() ?: obj["cjsj"].asStringOrNull().orEmpty(),
                resultCode = obj["jg"].asStringOrNull().orEmpty(),
                message = obj["message"].asStringOrNull() ?: obj["msg"].asStringOrNull().orEmpty(),
            )
        }
    }

    /**
     * Strict BYYT preflight return-code semantics:
     * - `"1"`  -> CLEAR (`allowed = true`)
     * - `"-9"` -> CONFLICT (`allowed = false`)
     * - `"-1"` -> BLOCKED (`allowed = false`)
     */
    fun parsePreflight(raw: JsonElement?): PreflightResult {
        val obj = raw.unwrapContent().asObjectOrNull()
        val jg = obj?.get("jg").asStringOrNull().orEmpty()
        val msg = obj?.get("message").asStringOrNull() ?: obj?.get("msg").asStringOrNull()
        return when (jg) {
            "1" -> PreflightResult(
                status = PreflightStatus.CLEAR,
                allowed = true,
                rawCode = jg,
                message = msg ?: "预检通过，无时间或规则冲突",
            )
            "-9" -> PreflightResult(
                status = PreflightStatus.CONFLICT,
                allowed = false,
                rawCode = jg,
                message = msg ?: "存在课程冲突，无法选课",
            )
            "-1" -> PreflightResult(
                status = PreflightStatus.BLOCKED,
                allowed = false,
                rawCode = jg,
                message = msg ?: "当前不允许执行该选课操作",
            )
            else -> PreflightResult(
                status = PreflightStatus.UNKNOWN,
                allowed = false,
                rawCode = jg,
                message = msg ?: "预检结果未知，已中止提交以保障安全",
            )
        }
    }

    fun classifyFailure(message: String): SelectionFailureType {
        val msg = message.trim()
        return when {
            msg.contains("冲突") -> SelectionFailureType.CONFLICT
            listOf("容量已满", "人数已满", "名额已满", "已满", "无余量", "没有余量").any { msg.contains(it) } ->
                SelectionFailureType.FULL
            listOf("未开放", "未开始", "未到选课时间", "选课时间未到", "不在选课时间", "暂停选课").any { msg.contains(it) } ->
                SelectionFailureType.NOT_OPEN
            listOf("不面向", "不符合选课条件", "不在选课范围", "没有选课权限", "无选课权限", "不允许选择").any { msg.contains(it) } ->
                SelectionFailureType.NOT_ELIGIBLE
            listOf("已经选择", "已经选过", "已选该课程", "该课程已选", "重复选课", "已在已选", "您已选").any { msg.contains(it) } ->
                SelectionFailureType.ALREADY_SELECTED
            else -> SelectionFailureType.UNKNOWN
        }
    }
}
