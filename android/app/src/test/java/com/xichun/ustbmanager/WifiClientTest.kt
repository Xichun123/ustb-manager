package com.xichun.ustbmanager

import com.xichun.ustbmanager.core.network.ByytClient
import com.xichun.ustbmanager.core.network.WifiClient
import com.xichun.ustbmanager.core.network.WifiException
import com.xichun.ustbmanager.core.network.WifiParsers
import com.xichun.ustbmanager.core.security.CipherBox
import com.xichun.ustbmanager.core.security.InMemorySessionBackend
import com.xichun.ustbmanager.core.security.SecureSessionStore
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class WifiClientTest {
    private lateinit var server: MockWebServer
    private lateinit var wifiClient: WifiClient

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        val store = SecureSessionStore(
            cipherBox = object : CipherBox {
                override fun encrypt(plainText: String): String = plainText
                override fun decrypt(cipherText: String): String = cipherText
            },
            backend = InMemorySessionBackend(),
        )
        store.saveWifiTicket("wifi-ticket-123")
        wifiClient = WifiClient(
            sessionStore = store,
            baseUrl = server.url("/").toString(),
            includeWebVpnQueryParam = true,
        )
    }

    @After
    fun tearDown() {
        server.close()
    }

    @Test
    fun parseWindowUserHandlesBracesInsideStringFieldsAndFallbackHtml() {
        val html = """
            <html><script>
            window.user = (function(){return arguments[0];})({
                "userName": "U000000000",
                "leftMoney": 42.5,
                "useFlow": 2048.0,
                "leftFlow": 8192.0,
                "useFlag": 1,
                "note": "contains } closing brace inside string",
                "serviceDefault": {"defaultName": "本科生套餐"},
                "invalidDate": 1798646400000
            });
            </script></html>
        """.trimIndent()

        val account = WifiParsers.parseWifiAccount(html)
        assertNotNull(account)
        assertEquals("U000000000", account?.account)
        assertEquals(42.5, account?.balanceYuan ?: 0.0, 0.001)
        assertEquals(2048.0, account?.usedFlowMb ?: 0.0, 0.001)
        assertEquals("本科生套餐", account?.packageName)
        assertTrue(account?.isNormal == true)

        val fallbackHtml = """
            <div class="user-info1">
              <dl><dt>18.60 元</dt><dd>账户余额</dd></dl>
              <dl><dt>1,024.5 M</dt><dd>已用流量</dd></dl>
              <dl><dt>512.0 M</dt><dd>可用流量</dd></dl>
            </div>
            <span class="label-success">正常</span>
        """.trimIndent()
        val fallback = WifiParsers.parseWifiAccount(fallbackHtml)
        assertNotNull(fallback)
        assertEquals(18.60, fallback?.balanceYuan ?: 0.0, 0.001)
        assertEquals(1024.5, fallback?.usedFlowMb ?: 0.0, 0.001)
    }

    @Test
    fun parseOnlineDevicesAcceptsBothObjectAndPositionalArrayRows() {
        val json = ByytClient.DefaultJson.parseToJsonElement(
            """[
                {"loginTime":"2026-11-30 10:00","ip":"10.0.0.1","mac":"aabbccddeeff","useTime":45,"downFlow":100.5,"upFlow":20.0,"terminalType":"#Android"},
                [1796000000000,0,"10.0.0.2","112233445566",30,50.5,0,0,0,0,"#Windows"]
            ]""",
        )
        val devices = WifiParsers.parseOnlineDevices(json)
        assertEquals(2, devices.size)
        assertEquals("AA-BB-CC-DD-EE-FF", devices[0].mac)
        assertEquals("Android", devices[0].deviceType)
        assertEquals(120.5, devices[0].usedFlowMb, 0.01)
        assertEquals("11-22-33-44-55-66", devices[1].mac)
        assertEquals("Windows", devices[1].deviceType)
    }

    @Test
    fun unbindMacDeviceExtractsCsrfAndNormalizesMac() = runTest {
        server.enqueue(
            MockResponse.Builder().code(200).body(
                """<html><script>var url = "/Self/service/unbindmac?ajaxCsrfToken=" + 'csrf_token_abc';</script></html>""",
            ).build(),
        )
        server.enqueue(MockResponse.Builder().code(200).body("""{"success":true}""").build())

        wifiClient.unbindMacDevice("aa:bb:cc:dd:ee:ff")
        val step1 = server.takeRequest()
        val step2 = server.takeRequest()
        assertTrue(step1.target.contains("/Self/service/myMac"))
        assertTrue(step1.target.contains("vpn-12-o2-zifuwu.ustb.edu.cn="))
        assertTrue(step2.target.contains("/Self/service/unbindmac"))
        assertTrue(step2.target.contains("mac=AABBCCDDEEFF"))
        assertTrue(step2.target.contains("ajaxCsrfToken=csrf_token_abc"))
    }

    @Test
    fun redirectToLoginRaisesWifiSessionExpired() = runTest {
        server.enqueue(
            MockResponse.Builder().code(302).addHeader("Location", "/Self/login/").build(),
        )
        server.enqueue(MockResponse.Builder().code(200).body("<html>Login</html>").build())

        try {
            wifiClient.fetchDashboard(2026)
            fail("Expected WifiException.SessionExpired")
        } catch (_: WifiException.SessionExpired) {
            // expected
        }
    }
}
