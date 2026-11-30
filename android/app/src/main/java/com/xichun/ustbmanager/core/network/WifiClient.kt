package com.xichun.ustbmanager.core.network

import com.xichun.ustbmanager.core.model.WifiAccountInfo
import com.xichun.ustbmanager.core.model.WifiBoundDevice
import com.xichun.ustbmanager.core.model.WifiDashboardSnapshot
import com.xichun.ustbmanager.core.model.WifiMonthlyBill
import com.xichun.ustbmanager.core.model.WifiOnlineDevice
import com.xichun.ustbmanager.core.model.WifiPaymentRecord
import com.xichun.ustbmanager.core.security.SecureSessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.jsoup.Jsoup
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit

sealed class WifiException(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class SessionExpired(message: String = "校园网登录已失效，请重新登录") : WifiException(message)
    class Unavailable(message: String = "无法连接校园网自助服务，请检查网络", cause: Throwable? = null) :
        WifiException(message, cause)
    class Upstream(message: String) : WifiException(message)
}

/**
 * Direct-connect Campus WiFi client using HTTPS WebVPN (`https://elib.ustb.edu.cn/...`)
 * so it works both on-campus and off-campus while keeping `usesCleartextTraffic=false`.
 */
class WifiClient(
    private val sessionStore: SecureSessionStore,
    private val baseUrl: String = WEBVPN_WIFI_BASE_URL,
    private val includeWebVpnQueryParam: Boolean = true,
    private val okHttpClient: OkHttpClient = defaultOkHttpClient(),
    private val json: Json = ByytClient.DefaultJson,
) {
    suspend fun fetchDashboard(year: Int = LocalDate.now().year): WifiDashboardSnapshot {
        val dashboardHtml = fetchText("/Self/dashboard", acceptJson = false)
        val account = WifiParsers.parseWifiAccount(dashboardHtml)
            ?: throw WifiException.SessionExpired()

        val nowSec = String.format(Locale.US, "%.3f", System.currentTimeMillis() / 1000.0)
        val nowMs = System.currentTimeMillis().toString()

        val onlineDevices = runCatching {
            val raw = fetchText(
                path = "/Self/dashboard/getOnlineList",
                queryParams = listOf("t" to nowSec, "order" to "asc", "_" to nowMs),
                acceptJson = true,
            )
            WifiParsers.parseOnlineDevices(json.parseToJsonElement(raw))
        }.getOrDefault(emptyList())

        val boundDevices = runCatching {
            val raw = fetchText(
                path = "/Self/service/getMacList",
                queryParams = listOf(
                    "pageSize" to "100",
                    "pageNumber" to "1",
                    "sortName" to "2",
                    "sortOrder" to "DESC",
                    "_" to nowMs,
                ),
                acceptJson = true,
            )
            WifiParsers.parseBoundDevices(json.parseToJsonElement(raw))
        }.getOrDefault(emptyList())

        val monthlyBills = runCatching {
            val raw = fetchText(
                path = "/Self/bill/getMonthPay",
                queryParams = listOf(
                    "pageSize" to "100",
                    "pageNumber" to "1",
                    "sortName" to "0",
                    "sortOrder" to "DESC",
                    "year" to year.toString(),
                    "_" to nowMs,
                ),
                acceptJson = true,
            )
            WifiParsers.parseMonthlyBills(json.parseToJsonElement(raw))
        }.getOrDefault(emptyList())

        val endDate = LocalDate.now()
        val startDate = endDate.minusYears(1)
        val payments = runCatching {
            val raw = fetchText(
                path = "/Self/bill/getPayMent",
                queryParams = listOf(
                    "pageSize" to "100",
                    "pageNumber" to "1",
                    "sortName" to "0",
                    "sortOrder" to "DESC",
                    "startTime" to startDate.toString(),
                    "endTime" to endDate.toString(),
                    "_" to nowMs,
                ),
                acceptJson = true,
            )
            WifiParsers.parsePayments(json.parseToJsonElement(raw))
        }.getOrDefault(emptyList())

        return WifiDashboardSnapshot(
            account = account,
            onlineDevices = onlineDevices,
            boundDevices = boundDevices,
            monthlyBills = monthlyBills,
            payments = payments,
        )
    }

    suspend fun unbindMacDevice(rawMac: String) {
        val normalizedMac = rawMac.replace(Regex("[^0-9A-Fa-f]"), "").uppercase(Locale.US)
        if (normalizedMac.length != 12) {
            throw WifiException.Upstream("无效的设备 MAC 地址")
        }
        val myMacHtml = fetchText("/Self/service/myMac", acceptJson = false)
        val csrfToken = WifiParsers.extractAjaxCsrfToken(myMacHtml)
            ?: throw WifiException.Upstream("未能获取解绑安全校验令牌，请刷新后重试")

        fetchText(
            path = "/Self/service/unbindmac",
            queryParams = listOf(
                "mac" to normalizedMac,
                "ajaxCsrfToken" to csrfToken,
            ),
            acceptJson = true,
        )
    }

    private suspend fun fetchText(
        path: String,
        queryParams: List<Pair<String, String>> = emptyList(),
        acceptJson: Boolean,
    ): String = withContext(Dispatchers.IO) {
        val cookieHeader = sessionStore.currentWifiCookieHeader()
            ?: throw WifiException.SessionExpired()

        val normalizedBase = baseUrl.trimEnd('/')
        val normalizedPath = if (path.startsWith('/')) path else "/$path"
        val urlBuilder = "$normalizedBase$normalizedPath".toHttpUrl().newBuilder()
        if (includeWebVpnQueryParam) {
            urlBuilder.addQueryParameter(WEBVPN_QUERY_KEY, "")
        }
        for ((k, v) in queryParams) {
            urlBuilder.addQueryParameter(k, v)
        }

        val reqBuilder = Request.Builder()
            .url(urlBuilder.build())
            .header("Cookie", cookieHeader)
            .header("Referer", normalizedBase)

        if (acceptJson) {
            reqBuilder
                .header("Accept", "application/json, text/javascript, */*; q=0.01")
                .header("X-Requested-With", "XMLHttpRequest")
        } else {
            reqBuilder.header("Accept", "text/html,application/xhtml+xml,*/*;q=0.8")
        }

        val response = try {
            okHttpClient.newCall(reqBuilder.build()).execute()
        } catch (io: IOException) {
            throw WifiException.Unavailable("无法连接校园网自助服务，请检查网络后重试", io)
        }

        response.use { res ->
            val setCookies = collectSetCookiesChronologically(res)
            if (res.code in 200..299 && setCookies.isNotEmpty()) {
                sessionStore.updateWifiFromSetCookieHeaders(setCookies)
            }
            val finalUrl = res.request.url.toString()
            if (res.code == 401 ||
                finalUrl.contains("/Self/login", ignoreCase = true) ||
                finalUrl.contains("wengine-vpn/failed", ignoreCase = true) ||
                finalUrl.contains("sso.ustb.edu.cn", ignoreCase = true)
            ) {
                throw WifiException.SessionExpired()
            }
            if (res.code >= 500) {
                throw WifiException.Unavailable("校园网自助服务暂时不可用（HTTP ${res.code}）")
            }
            if (res.code !in 200..299) {
                throw WifiException.Upstream("校园网服务返回异常（HTTP ${res.code}）")
            }
            res.body.string()
        }
    }

    private fun collectSetCookiesChronologically(response: okhttp3.Response): List<String> {
        val chain = ArrayList<okhttp3.Response>()
        var cursor: okhttp3.Response? = response
        while (cursor != null) {
            chain.add(cursor)
            cursor = cursor.priorResponse
        }
        val headers = ArrayList<String>()
        for (i in chain.indices.reversed()) {
            headers.addAll(chain[i].headers("Set-Cookie"))
        }
        return headers
    }

    companion object {
        const val WEBVPN_WIFI_BASE_URL =
            "https://elib.ustb.edu.cn/https/77726476706e69737468656265737421eafe4789302526456d1c8be29d51367b8ada"
        const val WEBVPN_LOGIN_URL = "$WEBVPN_WIFI_BASE_URL/Self/login/"
        private const val WEBVPN_QUERY_KEY = "vpn-12-o2-zifuwu.ustb.edu.cn"

        fun defaultOkHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .followRedirects(true)
            .followSslRedirects(true)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build()
    }
}

object WifiParsers {
    private val zoneId = ZoneId.of("Asia/Shanghai")
    private val dateFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.US)
    private val dateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.US)
    private val csrfRegex = Regex("""ajaxCsrfToken="\s*\+\s*'([^']+)'""")

    fun extractAjaxCsrfToken(html: String): String? =
        csrfRegex.find(html)?.groupValues?.getOrNull(1)?.takeIf { it.isNotBlank() }

    fun parseWifiAccount(html: String, json: Json = ByytClient.DefaultJson): WifiAccountInfo? {
        if (html.contains("/Self/login/verify", ignoreCase = true) && !html.contains("window.user")) {
            return null
        }

        // Primary: parse balanced-brace JSON inside window.user IIFE (handles `}` inside string values)
        val userJson = extractWindowUserJson(html)
        if (userJson != null) {
            val parsed = runCatching { json.parseToJsonElement(userJson) as? JsonObject }.getOrNull()
            if (parsed != null) {
                val account = parsed["userName"].asStringOrNull().orEmpty()
                if (account.isNotBlank()) {
                    val balance = parsed["leftMoney"].asDoubleOrNull() ?: 0.0
                    val usedFlow = parsed["useFlow"].asDoubleOrNull() ?: 0.0
                    val availableFlow = parsed["leftFlow"].asDoubleOrNull()
                    val useFlag = parsed["useFlag"].asIntOrNull()
                    val isNormal = useFlag == null || useFlag == 1
                    val packageName = parsed["serviceDefault"]
                        .asObjectOrNull()
                        ?.get("defaultName")
                        .asStringOrNull()
                        .orEmpty()
                    val expireDate = parsed["invalidDate"]
                        .asStringOrNull()
                        ?.toLongOrNull()
                        ?.takeIf { it > 0L }
                        ?.let { formatEpochDate(it) }
                        ?: parsed["invalidDate"].asStringOrNull().orEmpty()

                    return WifiAccountInfo(
                        account = account,
                        balanceYuan = balance,
                        usedFlowMb = usedFlow,
                        availableFlowMb = availableFlow,
                        statusText = if (isNormal) "正常" else "异常",
                        isNormal = isNormal,
                        packageName = packageName.ifBlank { "校园网套餐" },
                        expireDate = expireDate,
                    )
                }
            }
        }

        // Fallback: parse `.user-info1 dl` summary cards
        val doc = Jsoup.parse(html)
        val metrics = LinkedHashMap<String, String>()
        doc.select(".user-info1 dl").forEach { dl ->
            val label = dl.selectFirst("dd")?.text()?.trim().orEmpty()
            val value = dl.selectFirst("dt")?.text()?.trim().orEmpty()
            if (label.isNotEmpty() && value.isNotEmpty()) {
                metrics[label] = value
            }
        }
        if (metrics.isEmpty()) return null

        val balance = extractFirstNumber(metrics["账户余额"]) ?: 0.0
        val usedFlow = extractFirstNumber(metrics["已用流量"]) ?: 0.0
        val availableFlow = extractFirstNumber(metrics["可用流量"])
        val statusText = doc.selectFirst(".label-success")?.text()?.trim().orEmpty().ifBlank { "正常" }

        return WifiAccountInfo(
            account = doc.selectFirst(".user-name, .username")?.text()?.trim().orEmpty().ifBlank { "校园网账户" },
            balanceYuan = balance,
            usedFlowMb = usedFlow,
            availableFlowMb = availableFlow,
            statusText = statusText,
            isNormal = statusText.contains("正常"),
            packageName = "校园网",
            expireDate = "",
        )
    }

    /**
     * Balanced-brace extractor for `window.user = (function(){...})({...})` that properly skips
     * string literals and escape sequences so `}` inside strings never truncates the JSON object.
     */
    fun extractWindowUserJson(html: String): String? {
        val anchor = html.indexOf("window.user")
        if (anchor < 0) return null
        val iifeClose = html.indexOf("})(", anchor)
        val searchFrom = if (iifeClose >= 0) iifeClose + 3 else html.indexOf('{', anchor)
        if (searchFrom < 0) return null
        val start = html.indexOf('{', searchFrom)
        if (start < 0) return null

        var depth = 0
        var inString = false
        var stringQuote = '"'
        var escaped = false

        for (i in start until html.length) {
            val ch = html[i]
            if (inString) {
                if (escaped) {
                    escaped = false
                } else if (ch == '\\') {
                    escaped = true
                } else if (ch == stringQuote) {
                    inString = false
                }
            } else {
                when (ch) {
                    '"', '\'' -> {
                        inString = true
                        stringQuote = ch
                    }
                    '{' -> depth++
                    '}' -> {
                        depth--
                        if (depth == 0) {
                            return html.substring(start, i + 1)
                        }
                    }
                }
            }
        }
        return null
    }

    fun parseOnlineDevices(element: JsonElement): List<WifiOnlineDevice> {
        val arr = element.asArrayOrEmpty()
        return arr.mapNotNull { item ->
            when (item) {
                is JsonObject -> {
                    val down = item["downFlow"].asDoubleOrNull() ?: 0.0
                    val up = item["upFlow"].asDoubleOrNull() ?: 0.0
                    val total = item["useFlow"].asDoubleOrNull() ?: (down + up)
                    val loginRaw = item["loginTime"].asStringOrNull().orEmpty()
                    val loginFormatted = loginRaw.toLongOrNull()?.let { formatEpochDateTime(it) } ?: loginRaw
                    WifiOnlineDevice(
                        loginTime = loginFormatted,
                        ip = item["ip"].asStringOrNull().orEmpty(),
                        mac = formatMac(item["mac"].asStringOrNull().orEmpty()),
                        durationMinutes = item["useTime"].asIntOrNull() ?: 0,
                        usedFlowMb = total,
                        deviceType = item["terminalType"].asStringOrNull().orEmpty().removePrefix("#").ifBlank { "终端设备" },
                    )
                }
                is JsonArray -> {
                    if (item.size < 6) return@mapNotNull null
                    val loginMs = item.getOrNull(0).asStringOrNull()?.toLongOrNull()
                    WifiOnlineDevice(
                        loginTime = loginMs?.let { formatEpochDateTime(it) }
                            ?: item.getOrNull(0).asStringOrNull().orEmpty(),
                        ip = item.getOrNull(2).asStringOrNull().orEmpty(),
                        mac = formatMac(item.getOrNull(3).asStringOrNull().orEmpty()),
                        durationMinutes = item.getOrNull(4).asIntOrNull() ?: 0,
                        usedFlowMb = item.getOrNull(5).asDoubleOrNull() ?: 0.0,
                        deviceType = item.getOrNull(10).asStringOrNull().orEmpty().removePrefix("#").ifBlank { "终端设备" },
                    )
                }
                else -> null
            }
        }
    }

    fun parseBoundDevices(element: JsonElement): List<WifiBoundDevice> {
        val rows = element.asObjectOrNull()?.get("rows").asArrayOrEmpty()
        return rows.mapNotNull { row ->
            val arr = row as? JsonArray ?: return@mapNotNull null
            if (arr.size < 5) return@mapNotNull null
            val rawMac = arr.getOrNull(1).asStringOrNull().orEmpty()
            if (rawMac.isBlank()) return@mapNotNull null
            WifiBoundDevice(
                isOnline = arr.getOrNull(0).asStringOrNull() == "1",
                rawMac = rawMac.replace(Regex("[^0-9A-Fa-f]"), "").uppercase(Locale.US),
                displayMac = formatMac(rawMac),
                terminalInfo = arr.getOrNull(2).asStringOrNull().orEmpty().removePrefix("#"),
                lastLoginTime = arr.getOrNull(3).asStringOrNull().orEmpty(),
                lastLoginIp = arr.getOrNull(4).asStringOrNull().orEmpty(),
                terminalName = arr.getOrNull(6).asStringOrNull().orEmpty().removePrefix("#"),
            )
        }
    }

    fun parseMonthlyBills(element: JsonElement): List<WifiMonthlyBill> {
        val rows = element.asObjectOrNull()?.get("rows").asArrayOrEmpty()
        return rows.mapNotNull { row ->
            val arr = row as? JsonArray ?: return@mapNotNull null
            if (arr.size < 8) return@mapNotNull null
            WifiMonthlyBill(
                startDate = formatMaybeEpochDate(arr.getOrNull(0).asStringOrNull()),
                endDate = formatMaybeEpochDate(arr.getOrNull(1).asStringOrNull()),
                packageName = arr.getOrNull(2).asStringOrNull().orEmpty(),
                baseFee = arr.getOrNull(3).asDoubleOrNull() ?: 0.0,
                usageFee = arr.getOrNull(4).asDoubleOrNull() ?: 0.0,
                durationMinutes = arr.getOrNull(5).asIntOrNull() ?: 0,
                usedFlowMb = arr.getOrNull(6).asDoubleOrNull() ?: 0.0,
                billTime = formatMaybeEpochDateTime(arr.getOrNull(7).asStringOrNull()),
            )
        }
    }

    fun parsePayments(element: JsonElement): List<WifiPaymentRecord> {
        val rows = element.asObjectOrNull()?.get("rows").asArrayOrEmpty()
        return rows.mapNotNull { row ->
            val arr = row as? JsonArray ?: return@mapNotNull null
            if (arr.size < 5) return@mapNotNull null
            WifiPaymentRecord(
                payTime = formatMaybeEpochDateTime(arr.getOrNull(0).asStringOrNull()),
                amount = arr.getOrNull(1).asDoubleOrNull() ?: 0.0,
                payType = arr.getOrNull(2).asStringOrNull().orEmpty(),
                terminal = arr.getOrNull(3).asStringOrNull().orEmpty(),
                remark = arr.getOrNull(4).asStringOrNull().orEmpty(),
            )
        }
    }

    fun formatMac(raw: String): String {
        val clean = raw.replace(Regex("[^0-9A-Fa-f]"), "").uppercase(Locale.US)
        if (clean.length != 12) return raw
        return clean.chunked(2).joinToString("-")
    }

    fun formatFlow(mb: Double): String {
        if (mb >= 1024.0) {
            return String.format(Locale.US, "%.2f GB", mb / 1024.0)
        }
        return String.format(Locale.US, "%.1f MB", mb)
    }

    private fun extractFirstNumber(text: String?): Double? {
        if (text.isNullOrBlank()) return null
        val cleaned = text.replace(",", "")
        return Regex("""-?\d+(?:\.\d+)?""").find(cleaned)?.value?.toDoubleOrNull()
    }

    private fun formatEpochDate(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(zoneId).toLocalDate().format(dateFormatter)

    private fun formatEpochDateTime(epochMs: Long): String =
        Instant.ofEpochMilli(epochMs).atZone(zoneId).toLocalDateTime().format(dateTimeFormatter)

    private fun formatMaybeEpochDate(raw: String?): String =
        raw?.toLongOrNull()?.takeIf { it > 0L }?.let { formatEpochDate(it) } ?: raw.orEmpty()

    private fun formatMaybeEpochDateTime(raw: String?): String =
        raw?.toLongOrNull()?.takeIf { it > 0L }?.let { formatEpochDateTime(it) } ?: raw.orEmpty()
}
