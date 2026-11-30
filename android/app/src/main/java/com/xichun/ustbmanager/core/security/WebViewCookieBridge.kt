package com.xichun.ustbmanager.core.security

import android.webkit.CookieManager

/**
 * Narrow boundary isolating Android's system [CookieManager] (which initializes the full
 * Chromium WebView engine) from [SecureSessionStore]'s cold-start and OkHttp request paths.
 */
interface WebViewCookieBridge {
    fun readByytCookieHeader(): String?
    fun clearByytCookies()
    fun readWifiCookieHeader(dashboardUrl: String): String?
    fun clearWifiCookies()
}

object NoOpWebViewCookieBridge : WebViewCookieBridge {
    override fun readByytCookieHeader(): String? = null
    override fun clearByytCookies() = Unit
    override fun readWifiCookieHeader(dashboardUrl: String): String? = null
    override fun clearWifiCookies() = Unit
}

object AndroidWebViewCookieBridge : WebViewCookieBridge {
    override fun readByytCookieHeader(): String? = runCatching {
        val manager = CookieManager.getInstance()
        manager.flush()
        manager.getCookie(SecureSessionStore.BYYT_ORIGIN)
    }.getOrNull()

    override fun clearByytCookies() {
        runCatching {
            val manager = CookieManager.getInstance()
            manager.setCookie(
                SecureSessionStore.BYYT_ORIGIN,
                "${SecureSessionStore.BYYT_COOKIE_NAME}=; Path=/; Max-Age=0; Secure; HttpOnly",
            )
            manager.removeAllCookies(null)
            manager.flush()
        }
    }

    override fun readWifiCookieHeader(dashboardUrl: String): String? = runCatching {
        val manager = CookieManager.getInstance()
        manager.flush()
        val originCookies = manager.getCookie(SecureSessionStore.WIFI_ORIGIN)
        val dashboardCookies = manager.getCookie(dashboardUrl)
        CookieParser.mergeCookieHeaders(originCookies, dashboardCookies)
    }.getOrNull()

    override fun clearWifiCookies() {
        runCatching {
            val manager = CookieManager.getInstance()
            manager.setCookie(
                SecureSessionStore.WIFI_ORIGIN,
                "${SecureSessionStore.WIFI_COOKIE_NAME}=; Max-Age=0; Path=/; Domain=elib.ustb.edu.cn; Secure; HttpOnly; SameSite=Lax",
            )
            manager.flush()
        }
    }
}
