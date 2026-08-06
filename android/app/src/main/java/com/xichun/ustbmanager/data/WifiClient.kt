package com.xichun.ustbmanager.data

import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONTokener
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URLEncoder
import java.net.URL

internal const val WIFI_BASE_URL = "https://elib.ustb.edu.cn/https/77726476706e69737468656265737421eafe4789302526456d1c8be29d51367b8ada"
private const val WIFI_COOKIE_ORIGIN = "https://elib.ustb.edu.cn"
private const val WIFI_VPN_COOKIE = "wengine_vpn_ticketelib_ustb_edu_cn"
private const val WIFI_VPN_QUERY = "vpn-12-o2-zifuwu.ustb.edu.cn"
internal const val WIFI_LOGIN_URL = "$WIFI_BASE_URL/Self/login/"

class WifiSessionExpiredException : IOException("校园网登录状态已过期")

class WifiClient(private val cookieManager: CookieManager = CookieManager.getInstance()) {
    suspend fun getText(
        path: String,
        params: Map<String, String> = emptyMap(),
        headers: Map<String, String> = emptyMap(),
    ): String = request(path, params, headers).toString(Charsets.UTF_8)

    suspend fun getJson(
        path: String,
        params: Map<String, String> = emptyMap(),
    ): Any? {
        val text = getText(
            path,
            params,
            mapOf(
                "Accept" to "application/json, text/javascript, */*; q=0.01",
                "X-Requested-With" to "XMLHttpRequest",
            ),
        )
        return runCatching { JSONTokener(text).nextValue() }.getOrElse {
            throw UpstreamException("校园网系统返回了无法识别的数据")
        }
    }

    suspend fun clearSession() = withContext(Dispatchers.IO) {
        cookieManager.setCookie(
            WIFI_COOKIE_ORIGIN,
            "$WIFI_VPN_COOKIE=; Max-Age=0; Path=/; Domain=elib.ustb.edu.cn; Secure; HttpOnly; SameSite=Lax",
        )
        cookieManager.flush()
    }

    private suspend fun request(
        path: String,
        params: Map<String, String>,
        headers: Map<String, String>,
    ): ByteArray = withContext(Dispatchers.IO) {
        val queryParams = params + (WIFI_VPN_QUERY to "")
        val query = queryParams.entries.joinToString("&") { (key, value) ->
            "${key.urlEncode()}=${value.urlEncode()}"
        }
        val requestUrl = if (path.startsWith("http")) path else "$WIFI_BASE_URL/${path.trimStart('/')}"
        val fullUrl = requestUrl + if (query.isBlank()) "" else "?$query"
        val connection = (URL(fullUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("Accept", "text/html,application/xhtml+xml,application/json,*/*;q=0.8")
            setRequestProperty("Referer", WIFI_BASE_URL)
            headers.forEach(::setRequestProperty)
            cookieManager.getCookie(WIFI_COOKIE_ORIGIN)?.takeIf(String::isNotBlank)?.let {
                setRequestProperty("Cookie", it)
            }
        }
        try {
            val status = connection.responseCode
            connection.headerFields.entries
                .filter { (name) -> name?.equals("Set-Cookie", ignoreCase = true) == true }
                .flatMap { (_, values) -> values.orEmpty() }
                .forEach { cookieManager.setCookie(requestUrl, it) }
            cookieManager.flush()
            if (connection.url.path.orEmpty().contains("/Self/login")) throw WifiSessionExpiredException()
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val body = stream?.use { it.readBytes() } ?: ByteArray(0)
            if (status >= 500) throw UpstreamException("校园网系统暂时不可用（$status）")
            if (status >= 400) throw UpstreamException("校园网系统请求失败（$status）")
            body
        } finally {
            connection.disconnect()
        }
    }
}

private fun String.urlEncode(): String = URLEncoder.encode(this, Charsets.UTF_8.name())
