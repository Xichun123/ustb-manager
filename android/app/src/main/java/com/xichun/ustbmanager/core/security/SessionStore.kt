package com.xichun.ustbmanager.core.security

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit

object CookieParser {
    /**
     * Extracts an exact, case-sensitive cookie value from a `Cookie` or `Set-Cookie` header.
     * Splits on the first `=` so Base64 padding (`==`) is never truncated.
     */
    fun extractCookieValue(cookieHeader: String?, name: String): String? {
        if (cookieHeader.isNullOrBlank() || name.isBlank()) return null
        return cookieHeader
            .split(';')
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .mapNotNull { pair ->
                val eq = pair.indexOf('=')
                if (eq <= 0) null else pair.substring(0, eq).trim() to pair.substring(eq + 1).trim()
            }
            .firstOrNull { (k, _) -> k == name }
            ?.second
            ?.takeIf { it.isNotBlank() }
    }

    fun isCookieCleared(setCookieHeader: String, name: String): Boolean {
        val segments = setCookieHeader.split(';').map { it.trim() }
        if (segments.isEmpty()) return false
        val first = segments.first()
        val eq = first.indexOf('=')
        if (eq <= 0) return false
        val cookieName = first.substring(0, eq).trim()
        if (cookieName != name) return false
        val value = first.substring(eq + 1).trim()
        if (value.isBlank()) return true
        return segments.drop(1).any { attr ->
            attr.equals("Max-Age=0", ignoreCase = true) ||
                attr.startsWith("Max-Age=-", ignoreCase = true)
        }
    }

    fun parseCookieMap(cookieHeader: String?): LinkedHashMap<String, String> {
        val result = LinkedHashMap<String, String>()
        if (cookieHeader.isNullOrBlank()) return result
        cookieHeader
            .split(';')
            .asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .forEach { pair ->
                val eq = pair.indexOf('=')
                if (eq > 0) {
                    val key = pair.substring(0, eq).trim()
                    val value = pair.substring(eq + 1).trim()
                    if (key.isNotEmpty() && value.isNotEmpty()) {
                        result[key] = value
                    }
                }
            }
        return result
    }

    fun formatCookieHeader(cookies: Map<String, String>): String? {
        if (cookies.isEmpty()) return null
        return cookies.entries
            .filter { (k, v) -> k.isNotBlank() && v.isNotBlank() }
            .joinToString("; ") { (k, v) -> "$k=$v" }
            .takeIf { it.isNotBlank() }
    }

    fun mergeCookieHeaders(vararg headers: String?): String? {
        val merged = LinkedHashMap<String, String>()
        for (header in headers) {
            merged.putAll(parseCookieMap(header))
        }
        return formatCookieHeader(merged)
    }

    fun upsertCookie(existingHeader: String?, name: String, value: String): String {
        val map = parseCookieMap(existingHeader)
        map[name] = value
        return formatCookieHeader(map) ?: "$name=$value"
    }

    fun mergeSetCookieHeader(existingHeader: String?, setCookieHeader: String): String? {
        val firstSegment = setCookieHeader.substringBefore(';').trim()
        val eq = firstSegment.indexOf('=')
        if (eq <= 0) return existingHeader
        val name = firstSegment.substring(0, eq).trim()
        if (name.isEmpty()) return existingHeader
        val map = parseCookieMap(existingHeader)
        if (isCookieCleared(setCookieHeader, name)) {
            map.remove(name)
        } else {
            val value = firstSegment.substring(eq + 1).trim()
            if (value.isNotEmpty()) {
                map[name] = value
            }
        }
        return formatCookieHeader(map)
    }
}

interface SessionStorageBackend {
    fun read(key: String): String?
    fun writeSync(key: String, value: String)
    fun removeSync(key: String)
}

class SharedPrefsSessionBackend(context: Context) : SessionStorageBackend {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun read(key: String): String? = prefs.getString(key, null)

    override fun writeSync(key: String, value: String) {
        prefs.edit(commit = true) { putString(key, value) }
    }

    override fun removeSync(key: String) {
        prefs.edit(commit = true) { remove(key) }
    }

    companion object {
        private const val PREFS_NAME = "ustb_secure_session_store"
    }
}

class InMemorySessionBackend : SessionStorageBackend {
    private val map = LinkedHashMap<String, String>()
    override fun read(key: String): String? = synchronized(map) { map[key] }
    override fun writeSync(key: String, value: String) = synchronized(map) { map[key] = value }
    override fun removeSync(key: String) {
        synchronized(map) { map.remove(key) }
    }
}

/**
 * Hardware-encrypted persistence for BYYT `SESSION` and Campus WiFi WebVPN cookies.
 *
 * Important memory optimization: `CookieManager.getInstance()` initializes the full Chromium
 * WebView engine (~45-60 MB PSS + ~300 ms startup cost). This class intentionally has NO
 * dependency on `android.webkit.CookieManager`; all explicit WebView cookie capture/cleanup
 * flows through the narrow [WebViewCookieBridge] boundary.
 */
class SecureSessionStore(
    private val cipherBox: CipherBox,
    private val backend: SessionStorageBackend,
    private val webViewCookieBridge: WebViewCookieBridge = NoOpWebViewCookieBridge,
) {
    @Volatile
    private var cachedByytSession: String? = null

    @Volatile
    private var cachedByytCookieHeader: String? = null

    @Volatile
    private var cachedWifiTicket: String? = null

    @Volatile
    private var cachedWifiCookieHeader: String? = null

    @Volatile
    private var initialized: Boolean = false

    @Synchronized
    fun restoreSession(): String? {
        if (!initialized) {
            cachedByytSession = readDecrypted(KEY_BYYT_SESSION)
            cachedByytCookieHeader = readDecrypted(KEY_BYYT_COOKIE_HEADER)
            cachedWifiTicket = readDecrypted(KEY_WIFI_TICKET)
            cachedWifiCookieHeader = readDecrypted(KEY_WIFI_COOKIE_HEADER)
            initialized = true
        }
        return cachedByytSession
    }

    fun currentByytSession(): String? {
        if (!initialized) restoreSession()
        return cachedByytSession?.takeIf { it.isNotBlank() }
    }

    fun currentByytCookieHeader(): String? {
        if (!initialized) restoreSession()
        val full = cachedByytCookieHeader
        if (!full.isNullOrBlank() && CookieParser.extractCookieValue(full, BYYT_COOKIE_NAME) != null) {
            return full
        }
        val session = cachedByytSession?.takeIf { it.isNotBlank() } ?: return null
        return "$BYYT_COOKIE_NAME=$session"
    }

    @Synchronized
    fun saveByytSession(sessionValue: String, fullCookieHeader: String? = null) {
        val trimmed = sessionValue.trim()
        if (trimmed.isEmpty()) return
        if (!initialized) restoreSession()
        val effectiveHeader = CookieParser.upsertCookie(
            existingHeader = fullCookieHeader ?: cachedByytCookieHeader,
            name = BYYT_COOKIE_NAME,
            value = trimmed,
        )
        cachedByytSession = trimmed
        cachedByytCookieHeader = effectiveHeader
        initialized = true
        backend.writeSync(KEY_BYYT_SESSION, cipherBox.encrypt(trimmed))
        backend.writeSync(KEY_BYYT_COOKIE_HEADER, cipherBox.encrypt(effectiveHeader))
    }

    @Synchronized
    fun captureByytFromWebView(): String? {
        val raw = webViewCookieBridge.readByytCookieHeader()
        val session = CookieParser.extractCookieValue(raw, BYYT_COOKIE_NAME)
        if (!session.isNullOrBlank()) {
            saveByytSession(session, fullCookieHeader = raw)
            return session
        }
        return cachedByytSession
    }

    @Synchronized
    fun updateByytFromSetCookieHeaders(headers: List<String>) {
        if (headers.isEmpty()) return
        if (!initialized) restoreSession()
        var mergedHeader = cachedByytCookieHeader
            ?: cachedByytSession?.let { "$BYYT_COOKIE_NAME=$it" }
        var updatedSession = cachedByytSession
        var headerChanged = false
        var sessionChanged = false

        for (header in headers) {
            if (CookieParser.isCookieCleared(header, BYYT_COOKIE_NAME)) {
                clearByytSession()
                return
            }
            val nextHeader = CookieParser.mergeSetCookieHeader(mergedHeader, header)
            if (nextHeader != mergedHeader) {
                mergedHeader = nextHeader
                headerChanged = true
            }
            val rotatedSession = CookieParser.extractCookieValue(header, BYYT_COOKIE_NAME)
            if (!rotatedSession.isNullOrBlank() && rotatedSession != updatedSession) {
                updatedSession = rotatedSession
                sessionChanged = true
            }
        }

        if (sessionChanged && !updatedSession.isNullOrBlank()) {
            cachedByytSession = updatedSession
            backend.writeSync(KEY_BYYT_SESSION, cipherBox.encrypt(updatedSession))
        }
        if (headerChanged && !mergedHeader.isNullOrBlank()) {
            cachedByytCookieHeader = mergedHeader
            backend.writeSync(KEY_BYYT_COOKIE_HEADER, cipherBox.encrypt(mergedHeader))
        }
    }

    @Synchronized
    fun clearByytSession() {
        cachedByytSession = null
        cachedByytCookieHeader = null
        backend.removeSync(KEY_BYYT_SESSION)
        backend.removeSync(KEY_BYYT_COOKIE_HEADER)
        webViewCookieBridge.clearByytCookies()
    }

    fun currentWifiCookieHeader(): String? {
        if (!initialized) restoreSession()
        val full = cachedWifiCookieHeader
        if (!full.isNullOrBlank()) {
            return full
        }
        val ticket = cachedWifiTicket?.takeIf { it.isNotBlank() } ?: return null
        return "$WIFI_COOKIE_NAME=$ticket"
    }

    @Synchronized
    fun saveWifiTicket(ticketValue: String, fullCookieHeader: String? = null) {
        val trimmed = ticketValue.trim()
        if (trimmed.isEmpty()) return
        if (!initialized) restoreSession()
        val effectiveHeader = CookieParser.upsertCookie(
            existingHeader = fullCookieHeader ?: cachedWifiCookieHeader,
            name = WIFI_COOKIE_NAME,
            value = trimmed,
        )
        cachedWifiTicket = trimmed
        cachedWifiCookieHeader = effectiveHeader
        initialized = true
        backend.writeSync(KEY_WIFI_TICKET, cipherBox.encrypt(trimmed))
        backend.writeSync(KEY_WIFI_COOKIE_HEADER, cipherBox.encrypt(effectiveHeader))
    }

    @Synchronized
    fun captureWifiFromWebView(dashboardUrl: String = WIFI_DASHBOARD_URL): String? {
        val mergedRaw = webViewCookieBridge.readWifiCookieHeader(dashboardUrl)
        val ticket = CookieParser.extractCookieValue(mergedRaw, WIFI_COOKIE_NAME)
        if (!ticket.isNullOrBlank()) {
            saveWifiTicket(ticket, fullCookieHeader = mergedRaw)
            return ticket
        } else if (!mergedRaw.isNullOrBlank()) {
            cachedWifiCookieHeader = mergedRaw
            initialized = true
            backend.writeSync(KEY_WIFI_COOKIE_HEADER, cipherBox.encrypt(mergedRaw))
            return null
        }
        return cachedWifiTicket
    }

    @Synchronized
    fun updateWifiFromSetCookieHeaders(headers: List<String>) {
        if (headers.isEmpty()) return
        if (!initialized) restoreSession()
        var mergedHeader = cachedWifiCookieHeader
            ?: cachedWifiTicket?.let { "$WIFI_COOKIE_NAME=$it" }
        var updatedTicket = cachedWifiTicket
        var headerChanged = false
        var ticketChanged = false

        for (header in headers) {
            if (CookieParser.isCookieCleared(header, WIFI_COOKIE_NAME)) {
                clearWifiSession()
                return
            }
            val nextHeader = CookieParser.mergeSetCookieHeader(mergedHeader, header)
            if (nextHeader != mergedHeader) {
                mergedHeader = nextHeader
                headerChanged = true
            }
            val rotatedTicket = CookieParser.extractCookieValue(header, WIFI_COOKIE_NAME)
            if (!rotatedTicket.isNullOrBlank() && rotatedTicket != updatedTicket) {
                updatedTicket = rotatedTicket
                ticketChanged = true
            }
        }

        if (ticketChanged && !updatedTicket.isNullOrBlank()) {
            cachedWifiTicket = updatedTicket
            backend.writeSync(KEY_WIFI_TICKET, cipherBox.encrypt(updatedTicket))
        }
        if (headerChanged && !mergedHeader.isNullOrBlank()) {
            cachedWifiCookieHeader = mergedHeader
            backend.writeSync(KEY_WIFI_COOKIE_HEADER, cipherBox.encrypt(mergedHeader))
        }
    }

    @Synchronized
    fun clearWifiSession() {
        cachedWifiTicket = null
        cachedWifiCookieHeader = null
        backend.removeSync(KEY_WIFI_TICKET)
        backend.removeSync(KEY_WIFI_COOKIE_HEADER)
        webViewCookieBridge.clearWifiCookies()
    }

    private fun readDecrypted(key: String): String? {
        val raw = backend.read(key) ?: return null
        return cipherBox.decrypt(raw)?.takeIf { it.isNotBlank() }
    }

    companion object {
        const val BYYT_ORIGIN = "https://byyt.ustb.edu.cn"
        const val BYYT_COOKIE_NAME = "SESSION"
        const val WIFI_ORIGIN = "https://elib.ustb.edu.cn"
        const val WIFI_DASHBOARD_URL =
            "https://elib.ustb.edu.cn/https/77726476706e69737468656265737421eafe4789302526456d1c8be29d51367b8ada/Self/dashboard"
        const val WIFI_COOKIE_NAME = "wengine_vpn_ticketelib_ustb_edu_cn"

        private const val KEY_BYYT_SESSION = "byyt_session_enc"
        private const val KEY_BYYT_COOKIE_HEADER = "byyt_cookie_header_enc"
        private const val KEY_WIFI_TICKET = "wifi_ticket_enc"
        private const val KEY_WIFI_COOKIE_HEADER = "wifi_cookie_header_enc"
    }
}
