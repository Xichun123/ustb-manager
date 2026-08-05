package com.xichun.ustbmanager.data

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject

class CourseSelectionRepository(private val client: ByytClient = ByytClient()) {
    suspend fun getContext(): CourseSelectionContext = coroutineScope {
        val term = getTerm()
        val methods = async {
            val response = client.postForm(
                "/Xsxk/queryYxkc",
                buildCourseQueryForm(term, method = "yixuan"),
            ).asObject()
            response.optJSONArray("xkgzszList").objects().mapNotNull { item ->
                val code = item.text("xkfsdm")
                if (code.isBlank()) null else CourseSelectionMethod(
                    code = code,
                    name = item.text("xkfsmc").ifBlank { code },
                    mode = item.text("xkms"),
                )
            }
        }
        val colleges = async {
            val response = client.postForm("/component/queryKkyx", mapOf("nodataqx" to "1"))
            response.asArray().objects().map { item ->
                CourseReferenceOption(item.firstText("YXDM", "DM"), item.firstText("YXMC", "MC"))
            }.filter { it.code.isNotBlank() || it.name.isNotBlank() }
        }
        val categories = async {
            val response = client.postForm("/component/queryKclb", mapOf("pylb" to "1"))
            response.asArray().objects().map { item ->
                CourseReferenceOption(item.firstText("dm", "DM"), item.firstText("mc", "MC"))
            }.filter { it.code.isNotBlank() || it.name.isNotBlank() }
        }
        val campuses = async {
            val response = client.postEmptyWithParams(
                "/component/queryXiaoqu",
                mapOf("pylx" to "3"),
            )
            response.asArray().objects().map { item ->
                CourseReferenceOption(item.firstText("dm", "DM"), item.firstText("mc", "MC"))
            }.filter { it.code.isNotBlank() || it.name.isNotBlank() }
        }
        CourseSelectionContext(
            term = term,
            methods = methods.await(),
            colleges = colleges.await(),
            categories = categories.await(),
            campuses = campuses.await(),
        )
    }

    suspend fun getSelected(context: CourseSelectionContext): SelectedCoursePage {
        val response = client.postForm(
            "/Xsxk/queryYxkc",
            buildCourseQueryForm(context.term, method = "yixuan"),
        ).asObject()
        val items = response.optJSONArray("yxkcList").objects().map { parseCourseSelectionRecord(it, false) }
        return SelectedCoursePage(items, items.size, items.sumOf { it.credits })
    }

    suspend fun getAvailable(
        context: CourseSelectionContext,
        method: String,
        college: String = "",
        category: String = "",
        campus: String = "",
        keyword: String = "",
        facing: String = "0",
        page: Int = 1,
        pageSize: Int = 20,
    ): CourseSelectionPage {
        val form = buildCourseQueryForm(
            context.term,
            method = method,
            overrides = mapOf(
                "p_gjz" to keyword,
                "p_kc_gjz" to keyword,
                "p_xiaoqu" to campus,
                "p_kkyx" to college,
                "p_kclb" to category,
                "p_sfmxzj" to facing,
                "pageNum" to page.toString(),
                "pageSize" to pageSize.toString(),
            ),
        )
        val response = client.postForm("/Xsxk/queryKxrw", form).asObject()
        val pageObject = response.optJSONObject("kxrwList") ?: JSONObject()
        val items = pageObject.optJSONArray("list").objects().map { parseCourseSelectionRecord(it, true) }
        return CourseSelectionPage(
            items = items,
            page = page,
            pageSize = pageSize,
            total = pageObject.optionalInt("total") ?: items.size,
            totalCredits = items.sumOf { it.credits },
            method = method,
        )
    }

    suspend fun getCart(context: CourseSelectionContext, method: String): SelectedCoursePage {
        val response = client.postForm(
            "/Xsxk/queryXkgwc",
            buildCourseQueryForm(context.term, method),
        ).asObject()
        val items = response.optJSONArray("gwcList").objects().map { parseCourseSelectionRecord(it, false) }
        return SelectedCoursePage(items, items.size, items.sumOf { it.credits })
    }

    suspend fun getAnnouncements(context: CourseSelectionContext): List<CourseAnnouncement> {
        val response = client.postForm(
            "/Xsxk/queryXkggZx",
            mapOf("xn" to context.term.year, "xq" to context.term.semester),
        )
        val items = when (response) {
            is JSONArray -> response
            is JSONObject -> response.optJSONArray("list") ?: response.optJSONArray("content") ?: JSONArray()
            else -> JSONArray()
        }
        return items.objects().map { item ->
            CourseAnnouncement(
                id = item.firstText("id", "ggid"),
                title = item.firstText("ggbt", "ggmc", "title"),
                content = item.firstText("ggnr", "content"),
                publishedAt = item.firstText("fbsj", "cjsj"),
            )
        }
    }

    suspend fun getLogs(context: CourseSelectionContext): List<CourseSelectionLog> {
        val response = client.postForm(
            "/Xsxk/queryXsxkrzList",
            buildCourseQueryForm(context.term),
        )
        val items = when (response) {
            is JSONArray -> response
            is JSONObject -> response.optJSONArray("list") ?: JSONArray()
            else -> JSONArray()
        }
        return items.objects().map { item ->
            CourseSelectionLog(
                id = item.text("id"),
                courseCode = item.text("kcdm"),
                courseName = item.text("kcmc"),
                operation = item.firstText("czlxmc", "czlx"),
                operatedAt = item.firstText("czsj", "cjsj"),
                status = item.text("jg"),
                message = item.firstText("message", "msg"),
            )
        }
    }

    suspend fun preflight(
        context: CourseSelectionContext,
        course: CourseSelectionRecord,
        method: String,
    ): CoursePreflightResult {
        val response = client.postForm(
            "/Xsxk/cxmtctPd",
            buildCourseQueryForm(
                context.term,
                method,
                mapOf("p_id" to (course.selectionId ?: course.courseId)),
            ),
        ).asObject()
        val status = when (response.text("jg")) {
            "1" -> "clear"
            "-9" -> "conflict"
            "-1" -> "blocked"
            else -> "unknown"
        }
        return CoursePreflightResult(status == "clear", status, response.text("message"))
    }

    suspend fun select(
        context: CourseSelectionContext,
        course: CourseSelectionRecord,
        method: String,
    ): CourseWriteResult {
        val upstreamId = course.selectionId ?: course.courseId
        val result = write(
            "/Xsxk/addGouwuche",
            buildCourseQueryForm(
                context.term,
                method,
                mapOf("p_id" to upstreamId, "p_xktjz" to "rwtjzyx"),
            ),
        )
        if (result.success) return result
        if (result.errorType == "already_selected" && isSelected(context, course.courseId)) {
            return CourseWriteResult(true, result.message.ifBlank { "课程已在已选列表中" })
        }
        if (course.selectionId != null && result.errorType == "unknown") {
            val preflight = preflight(context, course, method)
            if (preflight.status == "conflict") {
                return CourseWriteResult(false, preflight.message.ifBlank { result.message }, "conflict")
            }
        }
        return result
    }

    suspend fun drop(
        context: CourseSelectionContext,
        course: CourseSelectionRecord,
    ): CourseWriteResult = write(
        "/Xsxk/tuike",
        buildCourseQueryForm(
            context.term,
            method = "yixuan",
            overrides = mapOf("p_id" to (course.selectionId ?: course.courseId)),
        ),
    )

    suspend fun addToCart(
        context: CourseSelectionContext,
        course: CourseSelectionRecord,
        method: String,
    ): CourseWriteResult {
        val preflight = preflight(context, course, method)
        if (!preflight.allowed) return CourseWriteResult(false, preflight.message, preflight.status)
        return write(
            "/Xsxk/addGouwuche",
            buildCourseQueryForm(
                context.term,
                method,
                mapOf("p_id" to (course.selectionId ?: course.courseId), "p_xktjz" to "rwtjzgwc"),
            ),
        )
    }

    suspend fun removeFromCart(
        context: CourseSelectionContext,
        itemIds: List<String>,
        method: String,
    ): CourseWriteResult {
        val fields = buildCourseQueryForm(context.term, method).toList() +
            itemIds.map { "p_ids[]" to it }
        return write("/Xsxk/delGouwuche", fields)
    }

    suspend fun submitCart(context: CourseSelectionContext, method: String): CourseWriteResult = write(
        "/Xsxk/addXuanke",
        buildCourseQueryForm(
            context.term,
            method,
            mapOf("p_xktjz" to "gwctjzyx"),
        ),
    )

    private suspend fun getTerm(): CourseSelectionTerm {
        val initial = buildCourseQueryForm(
            CourseSelectionTerm("", "", "", "", "", ""),
            overrides = mapOf("cxsfmt" to "0"),
        )
        val response = client.postForm("/Xsxk/queryXkdqXnxq", initial).asObject()
        val year = response.text("p_xn")
        val semester = response.text("p_xq")
        val currentYear = response.text("p_dqxn")
        val currentSemester = response.text("p_dqxq")
        return CourseSelectionTerm(
            year = year,
            semester = semester,
            code = if (year.isBlank() || semester.isBlank()) "" else "$year-$semester",
            currentYear = currentYear,
            currentSemester = currentSemester,
            currentCode = response.text("p_dqxnxq").ifBlank { currentYear + currentSemester },
        ).also {
            if (it.year.isBlank() || it.semester.isBlank()) throw UpstreamException("无法读取选课学期")
        }
    }

    private suspend fun isSelected(context: CourseSelectionContext, courseId: String): Boolean =
        getSelected(context).items.any { it.courseId == courseId }

    private suspend fun write(path: String, fields: Map<String, String>): CourseWriteResult =
        write(path, fields.toList())

    private suspend fun write(path: String, fields: List<Pair<String, String>>): CourseWriteResult {
        val response = client.postForm(path, fields).asObject()
        val success = response.text("jg") == "1"
        val message = response.text("message")
        return CourseWriteResult(
            success = success,
            message = message,
            errorType = if (success) null else classifySelectionFailure(message),
        )
    }
}

internal fun buildCourseQueryForm(
    term: CourseSelectionTerm,
    method: String = "",
    overrides: Map<String, String> = emptyMap(),
): Map<String, String> = linkedMapOf(
    "cxsfmt" to "1",
    "p_pylx" to "1",
    "mxpylx" to "1",
    "p_sfgldjr" to "0",
    "p_sfredis" to "0",
    "p_sfsyxkgwc" to "0",
    "p_xktjz" to "",
    "p_chaxunxh" to "",
    "p_gjz" to "",
    "p_skjs" to "",
    "p_xn" to term.year,
    "p_xq" to term.semester,
    "p_xnxq" to term.year + term.semester,
    "p_dqxn" to term.currentYear,
    "p_dqxq" to term.currentSemester,
    "p_dqxnxq" to term.currentCode,
    "p_xkfsdm" to method,
    "p_xiaoqu" to "",
    "p_kkyx" to "",
    "p_kclb" to "",
    "p_xkxs" to "",
    "p_dyc" to "",
    "p_kkxnxq" to "",
    "p_id" to "",
    "p_sfhlctkc" to "0",
    "p_sfhllrlkc" to "0",
    "p_kxsj_xqj" to "",
    "p_kxsj_ksjc" to "",
    "p_kxsj_jsjc" to "",
    "p_kcdm_js" to "",
    "p_kcdm_cxrw" to "",
    "p_kcdm_cxrw_zckc" to "",
    "p_kc_gjz" to "",
    "p_xzcxtjz_nj" to "",
    "p_xzcxtjz_yx" to "",
    "p_xzcxtjz_zy" to "",
    "p_xzcxtjz_zyfx" to "",
    "p_xzcxtjz_bj" to "",
    "p_sfxsgwckb" to "1",
    "p_skyy" to "",
    "p_sfmxzj" to "",
    "p_chaxunxkfsdm" to "",
).apply { putAll(overrides) }

internal fun parseCourseSelectionRecord(item: JSONObject, available: Boolean): CourseSelectionRecord {
    val courseId = item.firstText("rwh", "id")
    val rawLottery = item.text("cqzt")
    return CourseSelectionRecord(
        courseId = courseId,
        selectionId = item.nullableText("id"),
        courseCode = item.text("kcdm"),
        courseName = item.text("kcmc"),
        courseNameEn = item.text("kcmc_en"),
        courseNature = item.text("kcxzmc"),
        courseCategory = item.text("kclbmc"),
        credits = item.optionalDouble("xf") ?: 0.0,
        hours = item.optionalDouble(if (available) "zxs" else "xs") ?: item.optionalDouble("xszxs"),
        method = item.text("xkfsdm"),
        college = item.text("kkyxmc"),
        campus = item.text("xiaoqumc"),
        capacity = item.optionalInt("zrl"),
        selectedCount = item.optionalInt("yxzrlrs") ?: item.optionalInt("yxzrs"),
        internalCapacity = item.optionalInt("dnrl"),
        internalSelectedCount = item.optionalInt("dnyxrlrs") ?: item.optionalInt("dnyxrs"),
        externalCapacity = item.optionalInt("dwrl"),
        externalSelectedCount = item.optionalInt("dwyxrlrs") ?: item.optionalInt("dwyxrs"),
        teacher = item.text("dgjsmc"),
        scheduleTime = item.text("sksj"),
        scheduleLocation = item.text("skdd"),
        selectionStatus = if (available) item.text("xkzt") else item.text("xkbj"),
        lotteryStatus = when (rawLottery) {
            "0" -> "待抽签"
            "1" -> "已中签"
            else -> rawLottery
        },
        isSelected = available && item.text("xkzt") == "已选",
    )
}

internal fun classifySelectionFailure(message: String): String {
    val normalized = message.filterNot(Char::isWhitespace).lowercase()
    val patterns = listOf(
        "conflict" to listOf("冲突"),
        "full" to listOf("容量已满", "人数已满", "名额已满", "已满", "无余量", "没有余量"),
        "not_open" to listOf("未开放", "未开始", "未到选课时间", "选课时间未到", "不在选课时间", "暂停选课"),
        "not_eligible" to listOf("不面向", "不符合选课条件", "不在选课范围", "没有选课权限", "无选课权限", "不允许选择"),
        "already_selected" to listOf("已经选择", "已经选过", "已选该课程", "该课程已选", "重复选课", "已在已选", "您已选"),
    )
    return patterns.firstOrNull { (_, values) -> values.any { it in normalized } }?.first ?: "unknown"
}

private suspend fun ByytClient.postEmptyWithParams(path: String, params: Map<String, String>): Any? {
    val query = params.entries.joinToString("&") { (key, value) ->
        "${java.net.URLEncoder.encode(key, Charsets.UTF_8.name())}=${java.net.URLEncoder.encode(value, Charsets.UTF_8.name())}"
    }
    return postEmpty("$path?$query")
}

private fun JSONArray?.objects(): List<JSONObject> = buildList {
    if (this@objects == null) return@buildList
    for (index in 0 until length()) optJSONObject(index)?.let(::add)
}

private fun Any?.asObject(): JSONObject = when (this) {
    is JSONObject -> contentObject() ?: this
    else -> JSONObject()
}

private fun Any?.asArray(): JSONArray = when (this) {
    is JSONArray -> this
    is JSONObject -> contentArray() ?: JSONArray()
    else -> JSONArray()
}

private fun JSONObject.optionalDouble(key: String): Double? = text(key).toDoubleOrNull()
private fun JSONObject.optionalInt(key: String): Int? = optionalDouble(key)?.toInt()
private fun JSONObject.firstText(vararg keys: String): String =
    keys.firstNotNullOfOrNull { key -> text(key).takeIf(String::isNotBlank) }.orEmpty()
