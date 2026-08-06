package com.xichun.ustbmanager.data

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class WifiRepository(private val client: WifiClient = WifiClient()) {
    suspend fun loadData(year: Int, startDate: String, endDate: String): WifiData = coroutineScope {
        val account = async { getAccount() }
        val online = async { getOnlineDevices() }
        val history = async { getLoginHistory() }
        val devices = async { getBoundDevices() }
        val bills = async { getBills(year) }
        val payments = async { getPayments(startDate, endDate) }
        WifiData(
            account = account.await(),
            onlineDevices = online.await(),
            recentHistory = history.await(),
            boundDevices = devices.await(),
            bills = bills.await(),
            payments = payments.await(),
        )
    }

    suspend fun getAccount(): WifiAccount {
        val html = client.getText("/Self/dashboard")
        return parseWifiAccount(html) ?: throw WifiSessionExpiredException()
    }

    suspend fun getOnlineDevices(): List<WifiOnlineDevice> {
        val response = client.getJson("/Self/dashboard/getOnlineList", timestampParams()) as? JSONArray
            ?: return emptyList()
        return response.values().mapNotNull { value ->
            when (value) {
                is JSONObject -> {
                    val rawMac = value.optString("mac")
                    WifiOnlineDevice(
                        loginTime = value.optString("loginTime"),
                        ipAddress = value.optString("ip"),
                        macAddress = formatMac(rawMac),
                        durationMinutes = value.optionalInt("useTime") ?: 0,
                        usedFlowMb = (value.optionalDouble("downFlow") ?: 0.0) +
                            (value.optionalDouble("upFlow") ?: 0.0),
                        deviceType = value.optString("terminalType").trimStart('#').ifBlank { "未知设备" },
                    )
                }
                is JSONArray -> value.takeIf { it.length() >= 11 }?.let { row ->
                    WifiOnlineDevice(
                        loginTime = row.optLong(0).formatTimestamp(),
                        ipAddress = row.optString(2),
                        macAddress = formatMac(row.optString(3)),
                        durationMinutes = row.optInt(4),
                        usedFlowMb = row.optionalDouble(5) ?: 0.0,
                        deviceType = row.optString(10),
                    )
                }
                else -> null
            }
        }
    }

    suspend fun getLoginHistory(limit: Int = 5): List<WifiLoginHistory> {
        val response = client.getJson("/Self/dashboard/getLoginHistory", timestampParams()) as? JSONArray
            ?: return emptyList()
        return response.values().filterIsInstance<JSONArray>().take(limit).mapNotNull { row ->
            if (row.length() < 11) return@mapNotNull null
            WifiLoginHistory(
                loginTime = row.optLong(0).formatTimestamp(),
                logoutTime = row.optLong(1).takeIf { it > 0 }?.formatTimestamp(),
                ipAddress = row.optString(2),
                macAddress = formatMac(row.optString(3)),
                durationMinutes = row.optInt(4),
                usedFlowMb = row.optionalDouble(5) ?: 0.0,
                cost = row.optionalDouble(7) ?: 0.0,
                deviceType = row.optString(10),
            )
        }
    }

    suspend fun getBoundDevices(): List<WifiBoundDevice> {
        val response = client.getJson(
            "/Self/service/getMacList",
            mapOf(
                "pageSize" to "100",
                "pageNumber" to "1",
                "sortName" to "2",
                "sortOrder" to "DESC",
                "_" to System.currentTimeMillis().toString(),
            ),
        ) as? JSONObject ?: return emptyList()
        return response.optJSONArray("rows").values().filterIsInstance<JSONArray>().mapNotNull { row ->
            if (row.length() < 7) return@mapNotNull null
            WifiBoundDevice(
                online = row.optString(0) == "1",
                macAddress = formatMac(row.optString(1)),
                terminalInfo = row.optString(2),
                lastLoginTime = row.optString(3),
                lastLoginIp = row.optString(4),
                isDumbTerminal = row.optString(5) == "是",
                terminalName = row.optString(6),
            )
        }
    }

    suspend fun getBills(year: Int): WifiBills {
        val response = client.getJson(
            "/Self/bill/getMonthPay",
            mapOf(
                "pageSize" to "100",
                "pageNumber" to "1",
                "sortName" to "0",
                "sortOrder" to "DESC",
                "year" to year.toString(),
                "_" to System.currentTimeMillis().toString(),
            ),
        ) as? JSONObject ?: JSONObject()
        val summary = response.optJSONObject("summary") ?: JSONObject()
        val items = response.optJSONArray("rows").values().filterIsInstance<JSONArray>().mapNotNull { row ->
            if (row.length() < 8) return@mapNotNull null
            WifiBill(
                startDate = row.optLong(0).formatDate(),
                endDate = row.optLong(1).formatDate(),
                packageName = row.optString(2),
                baseFee = row.optionalDouble(3) ?: 0.0,
                usageFee = row.optionalDouble(4) ?: 0.0,
                durationMinutes = row.optionalDouble(5)?.toInt() ?: 0,
                usedFlowMb = row.optionalDouble(6) ?: 0.0,
                billedAt = row.optLong(7).formatTimestamp(),
            )
        }
        return WifiBills(
            year = year,
            summary = WifiBillSummary(
                totalMinutes = summary.optionalDouble("USETIME")?.toInt() ?: 0,
                totalFlowMb = summary.optionalDouble("USEFLOW") ?: 0.0,
                baseFee = summary.optionalDouble("USEBASEMONEY") ?: 0.0,
                usageFee = summary.optionalDouble("USEDMONEY") ?: 0.0,
            ),
            items = items,
        )
    }

    suspend fun getPayments(startDate: String, endDate: String): WifiPayments {
        val response = client.getJson(
            "/Self/bill/getPayMent",
            mapOf(
                "pageSize" to "100",
                "pageNumber" to "1",
                "sortName" to "0",
                "sortOrder" to "DESC",
                "startTime" to startDate,
                "endTime" to endDate,
                "_" to System.currentTimeMillis().toString(),
            ),
        ) as? JSONObject ?: JSONObject()
        val summary = response.optJSONObject("summary") ?: JSONObject()
        val items = response.optJSONArray("rows").values().filterIsInstance<JSONArray>().mapNotNull { row ->
            if (row.length() < 5) return@mapNotNull null
            WifiPayment(
                paidAt = row.optLong(0).takeIf { it > 0 }?.formatTimestamp().orEmpty(),
                amount = row.opt(1)?.toString().orEmpty(),
                paymentType = row.opt(2)?.toString().orEmpty(),
                terminal = row.opt(3)?.toString().orEmpty(),
                remark = row.opt(4)?.toString().orEmpty(),
            )
        }
        return WifiPayments(
            startDate = startDate,
            endDate = endDate,
            totalAmount = summary.optionalDouble("MONEY") ?: 0.0,
            items = items,
        )
    }

    suspend fun unbindMac(macAddress: String): Boolean {
        val html = client.getText("/Self/service/myMac")
        val token = Jsoup.parse(html).select("script").asSequence()
            .map { it.data() }
            .mapNotNull { script -> AJAX_CSRF.find(script)?.groupValues?.getOrNull(1) }
            .firstOrNull() ?: throw UpstreamException("无法读取设备解绑令牌")
        client.getText(
            "/Self/service/unbindmac",
            mapOf(
                "mac" to macAddress.filter(Char::isLetterOrDigit).uppercase(),
                "ajaxCsrfToken" to token,
            ),
        )
        return true
    }

    suspend fun clearSession() = client.clearSession()
}

internal fun parseWifiAccount(html: String): WifiAccount? {
    val document = Jsoup.parse(html)
    val script = document.select("script").asSequence()
        .map { it.data() }
        .firstOrNull { "window.user" in it }
    val user = script?.let(::extractUserObject)
    if (user != null) {
        val service = user.optJSONObject("serviceDefault") ?: JSONObject()
        val expireDate = user.optLong("invalidDate").takeIf { it > 0 }?.formatDate().orEmpty()
        return WifiAccount(
            account = user.optString("userName"),
            balance = user.optionalDouble("leftMoney") ?: 0.0,
            usedFlowMb = user.optionalDouble("useFlow") ?: 0.0,
            availableFlowMb = user.optionalDouble("leftFlow") ?: 0.0,
            status = if (user.optInt("useFlag") == 1) "正常" else "异常",
            packageName = service.optString("defaultName"),
            expireDate = expireDate,
        )
    }

    val values = document.select(".user-info1 dl").associate { element ->
        element.selectFirst("dd")?.text().orEmpty() to element.selectFirst("dt")?.text().orEmpty()
    }
    if (values.isEmpty()) return null
    return WifiAccount(
        account = "",
        balance = values["账户余额"].numberFromText(),
        usedFlowMb = values["已用流量"].numberFromText(),
        availableFlowMb = values["可用流量"].numberFromText(),
        status = document.selectFirst(".label-success")?.text().orEmpty(),
        packageName = "",
        expireDate = "",
    )
}

private fun extractUserObject(script: String): JSONObject? {
    val userIndex = script.indexOf("window.user")
    val invocation = script.indexOf("})(", startIndex = userIndex.coerceAtLeast(0))
    val start = script.indexOf('{', startIndex = (invocation + 3).coerceAtLeast(0))
    if (start < 0) return null
    var depth = 0
    var inString = false
    var escaped = false
    for (index in start until script.length) {
        val char = script[index]
        if (inString) {
            when {
                escaped -> escaped = false
                char == '\\' -> escaped = true
                char == '"' -> inString = false
            }
            continue
        }
        when (char) {
            '"' -> inString = true
            '{' -> depth += 1
            '}' -> {
                depth -= 1
                if (depth == 0) return runCatching {
                    JSONObject(script.substring(start, index + 1))
                }.getOrNull()
            }
        }
    }
    return null
}

private fun timestampParams(): Map<String, String> = mapOf(
    "t" to (System.currentTimeMillis() / 1000.0).toString(),
    "order" to "asc",
    "_" to System.currentTimeMillis().toString(),
)

private fun JSONArray?.values(): List<Any> = buildList {
    if (this@values == null) return@buildList
    for (index in 0 until length()) opt(index)?.takeUnless { it == JSONObject.NULL }?.let(::add)
}

private fun JSONObject.optionalDouble(key: String): Double? =
    opt(key)?.takeUnless { it == JSONObject.NULL }?.toString()?.toDoubleOrNull()

private fun JSONObject.optionalInt(key: String): Int? = optionalDouble(key)?.toInt()
private fun JSONArray.optionalDouble(index: Int): Double? =
    opt(index)?.takeUnless { it == JSONObject.NULL }?.toString()?.toDoubleOrNull()

private fun formatMac(value: String): String {
    val raw = value.filter(Char::isLetterOrDigit).uppercase()
    return if (raw.length == 12) raw.chunked(2).joinToString("-") else value
}

private fun String?.numberFromText(): Double = this
    ?.replace(",", "")
    ?.let { NUMBER.find(it)?.value?.toDoubleOrNull() }
    ?: 0.0

private fun Long.formatTimestamp(): String = if (this <= 0) "" else TIMESTAMP_FORMAT.format(
    Instant.ofEpochMilli(this).atZone(ZoneId.systemDefault()),
)

private fun Long.formatDate(): String = if (this <= 0) "" else DATE_FORMAT.format(
    Instant.ofEpochMilli(this).atZone(ZoneId.systemDefault()),
)

private val AJAX_CSRF = Regex("ajaxCsrfToken=\\\" \\+ '([^']+)'")
private val NUMBER = Regex("-?\\d+(?:\\.\\d+)?")
private val TIMESTAMP_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
private val DATE_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd")
