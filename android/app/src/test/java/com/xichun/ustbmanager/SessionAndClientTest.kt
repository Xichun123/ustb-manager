package com.xichun.ustbmanager

import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.network.ByytException
import com.xichun.ustbmanager.core.security.CipherBox
import com.xichun.ustbmanager.core.security.CookieParser
import com.xichun.ustbmanager.core.security.InMemorySessionBackend
import com.xichun.ustbmanager.core.security.SecureSessionStore
import com.xichun.ustbmanager.core.security.WebViewCookieBridge
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

private class PassThroughCipherBox : CipherBox {
    override fun encrypt(plainText: String): String = "enc:$plainText"
    override fun decrypt(cipherText: String): String? = cipherText.removePrefix("enc:").takeIf { cipherText.startsWith("enc:") }
}

private class ThrowingWebViewCookieBridge : WebViewCookieBridge {
    override fun readByytCookieHeader(): String? = throw AssertionError("Cold-start/network path must never read WebView BYYT cookies")
    override fun clearByytCookies() = throw AssertionError("Cold-start/network path must never clear WebView BYYT cookies")
    override fun readWifiCookieHeader(dashboardUrl: String): String? = throw AssertionError("Cold-start/network path must never read WebView WiFi cookies")
    override fun clearWifiCookies() = throw AssertionError("Cold-start/network path must never clear WebView WiFi cookies")
}

private class RecordingWebViewCookieBridge(
    var byytHeader: String? = null,
    var wifiHeader: String? = null,
) : WebViewCookieBridge {
    var byytCleared = 0
    var wifiCleared = 0
    override fun readByytCookieHeader(): String? = byytHeader
    override fun clearByytCookies() { byytCleared += 1 }
    override fun readWifiCookieHeader(dashboardUrl: String): String? = wifiHeader
    override fun clearWifiCookies() { wifiCleared += 1 }
}

class SessionAndClientTest {
    private lateinit var server: MockWebServer
    private lateinit var sessionStore: SecureSessionStore
    private lateinit var client: ByytClient

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        sessionStore = SecureSessionStore(
            cipherBox = PassThroughCipherBox(),
            backend = InMemorySessionBackend(),
        )
        sessionStore.saveByytSession("YWJjZGVm==")
        client = ByytClient(
            sessionStore = sessionStore,
            baseUrl = server.url("/").toString(),
        )
    }

    @After
    fun tearDown() {
        server.close()
    }

    @Test
    fun cookieParserPreservesBase64PaddingAndEnforcesExactCase() {
        val header = "MYSESSION=wrong; session=lower; SESSION=YWJjZGVm==; route=abc"
        assertEquals("YWJjZGVm==", CookieParser.extractCookieValue(header, "SESSION"))
        assertNull(CookieParser.extractCookieValue("MYSESSION=wrong; session=lower", "SESSION"))
        assertTrue(CookieParser.isCookieCleared("SESSION=; Path=/; Max-Age=0", "SESSION"))
        assertTrue(CookieParser.isCookieCleared("SESSION=abc; Max-Age=0", "SESSION"))
    }

    @Test
    fun secureSessionStoreRoundTripsAndHandlesSetCookieRotation() {
        val backend = InMemorySessionBackend()
        val store1 = SecureSessionStore(PassThroughCipherBox(), backend)
        store1.saveByytSession("tokenValue==")

        val store2 = SecureSessionStore(PassThroughCipherBox(), backend)
        assertEquals("tokenValue==", store2.restoreSession())

        store2.updateByytFromSetCookieHeaders(listOf("SESSION=rotatedToken==; Path=/; HttpOnly"))
        assertEquals("rotatedToken==", store2.currentByytSession())

        store2.updateByytFromSetCookieHeaders(listOf("SESSION=; Path=/; Max-Age=0"))
        assertNull(store2.currentByytSession())
    }

    @Test
    fun coldStartAndNetworkSessionPathsNeverTouchWebViewBridge() {
        val backend = InMemorySessionBackend()
        val throwingBridge = ThrowingWebViewCookieBridge()
        val store1 = SecureSessionStore(PassThroughCipherBox(), backend, webViewCookieBridge = throwingBridge)
        store1.saveByytSession("initial==", fullCookieHeader = "route=node1; SESSION=initial==")
        store1.updateByytFromSetCookieHeaders(
            listOf(
                "SESSION=nextToken==; Path=/; HttpOnly",
                "extra=ok; Path=/",
            ),
        )
        store1.saveWifiTicket(
            "ticket123",
            fullCookieHeader = "wengine_vpn_ticketelib_ustb_edu_cn=ticket123; JSESSIONID=abc",
        )
        store1.updateWifiFromSetCookieHeaders(listOf("JSESSIONID=def; Path=/Self"))

        val store2 = SecureSessionStore(PassThroughCipherBox(), backend, webViewCookieBridge = throwingBridge)
        assertEquals("nextToken==", store2.restoreSession())
        assertEquals("nextToken==", store2.currentByytSession())
        val byytHeader = store2.currentByytCookieHeader()
        assertNotNull(byytHeader)
        assertEquals("node1", CookieParser.extractCookieValue(byytHeader, "route"))
        assertEquals("nextToken==", CookieParser.extractCookieValue(byytHeader, "SESSION"))
        assertEquals("ok", CookieParser.extractCookieValue(byytHeader, "extra"))

        val wifiHeader = store2.currentWifiCookieHeader()
        assertNotNull(wifiHeader)
        assertEquals("ticket123", CookieParser.extractCookieValue(wifiHeader, SecureSessionStore.WIFI_COOKIE_NAME))
        assertEquals("def", CookieParser.extractCookieValue(wifiHeader, "JSESSIONID"))

        // Explicit WebView login capture & logout cleanup DO route through the bridge.
        val recordingBridge = RecordingWebViewCookieBridge(
            byytHeader = "SESSION=captured==; route=node2",
            wifiHeader = "wengine_vpn_ticketelib_ustb_edu_cn=capturedTicket; JSESSIONID=xyz",
        )
        val store3 = SecureSessionStore(PassThroughCipherBox(), backend, webViewCookieBridge = recordingBridge)
        assertEquals("captured==", store3.captureByytFromWebView())
        assertEquals("capturedTicket", store3.captureWifiFromWebView())
        store3.clearByytSession()
        store3.clearWifiSession()
        assertEquals(1, recordingBridge.byytCleared)
        assertEquals(1, recordingBridge.wifiCleared)
    }

    @Test
    fun byytClientAlwaysAttachesDefaultRoleCodeHeader() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .addHeader("Content-Type", "application/json")
                .body("""{"code":200,"content":{}}""")
                .build(),
        )
        client.postEmpty("/UserManager/queryxsxx", retryOnTransient = false)
        val req = server.takeRequest()
        assertEquals("01", req.headers["RoleCode"])
    }

    @Test
    fun byytClientClassifiesSessionExpiryAndPreservesSessionOn5xx() = runTest {
        // 302 redirect to SSO -> SessionExpired without following redirects
        server.enqueue(
            MockResponse.Builder()
                .code(302)
                .addHeader("Location", "https://sso.ustb.edu.cn/idp/authCenter/authenticate")
                .build(),
        )
        try {
            client.postEmpty("/UserManager/queryxsxx", retryOnTransient = false)
            fail("Expected SessionExpired")
        } catch (_: ByytException.SessionExpired) {
            assertEquals(1, server.requestCount)
        }

        // 200 HTML login page -> SessionExpired
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .addHeader("Content-Type", "text/html; charset=utf-8")
                .body("<html><body>北京科技大学统一身份认证</body></html>")
                .build(),
        )
        try {
            client.postEmpty("/UserManager/queryxsxx", retryOnTransient = false)
            fail("Expected SessionExpired for login HTML")
        } catch (_: ByytException.SessionExpired) {
            // expected
        }

        // 503 -> Unavailable and MUST NOT clear stored session
        server.enqueue(MockResponse.Builder().code(503).body("Service Unavailable").build())
        try {
            client.postEmpty("/UserManager/queryxsxx", retryOnTransient = false)
            fail("Expected Unavailable")
        } catch (_: ByytException.Unavailable) {
            assertNotNull(sessionStore.currentByytSession())
        }
    }

    @Test
    fun byytClientClassifiesRateLimitAndAllowsEmptyBodyWhenOptedIn() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .addHeader("Content-Type", "application/json")
                .body("""{"code":500,"msg":"查询请求频率过高，请稍后重试"}""")
                .build(),
        )
        try {
            client.postForm("/Xsxk/queryKxrw", listOf("p_xkfsdm" to "bx-b-b"))
            fail("Expected RateLimited")
        } catch (_: ByytException.RateLimited) {
            // expected
        }

        server.enqueue(MockResponse.Builder().code(200).body("").build())
        val emptyResult = client.postForm("/Xsxk/queryXkggZx", emptyList(), allowEmpty = true)
        assertNull(emptyResult)
    }

    @Test
    fun singleFlightCoalescesConcurrentRequestsAndCachesBriefly() = runTest {
        server.enqueue(
            MockResponse.Builder()
                .code(200)
                .addHeader("Content-Type", "application/json")
                .body("""{"kxrwList":{"list":[],"total":0}}""")
                .build(),
        )

        val results = (1..4).map {
            async {
                client.postFormSingleFlight(
                    cacheKey = "same-query",
                    ttlMs = 2_000L,
                    path = "/Xsxk/queryKxrw",
                    formParams = listOf("p_xkfsdm" to "bx-b-b"),
                )
            }
        }.awaitAll()

        assertEquals(4, results.size)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun shortCacheRespectsUpperBoundAndEvictsOnTrimMemory() = runTest {
        repeat(24) { index ->
            server.enqueue(
                MockResponse.Builder()
                    .code(200)
                    .addHeader("Content-Type", "application/json")
                    .body("""{"kxrwList":{"list":[],"total":$index}}""")
                    .build(),
            )
            client.postFormSingleFlight(
                cacheKey = "query-$index",
                ttlMs = 60_000L,
                path = "/Xsxk/queryKxrw",
                formParams = listOf("p_gjz" to "k$index"),
            )
        }
        assertTrue("Cache must stay bounded at <= 16 entries", client.shortCacheSizeForTest() <= 16)
        client.evictShortCacheNow()
        assertEquals(0, client.shortCacheSizeForTest())
    }
}
