package com.xichun.ustbmanager.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class WifiRepositoryTest {
    @Test
    fun `parses dashboard user json`() {
        val account = parseWifiAccount(
            """
            <html>
              <body>
                <script>
                  (function (user) { window.user = user || {}; })({
                    "userName": "42000000",
                    "leftMoney": 12.5,
                    "useFlow": 2048,
                    "leftFlow": 10240,
                    "useFlag": 1,
                    "invalidDate": 1767139200000,
                    "serviceDefault": {"defaultName": "校园网基础套餐"}
                  });
                </script>
              </body>
            </html>
            """.trimIndent(),
        )

        assertNotNull(account)
        assertEquals("42000000", account?.account)
        assertEquals(12.5, account?.balance ?: 0.0, 0.001)
        assertEquals(2048.0, account?.usedFlowMb ?: 0.0, 0.001)
        assertEquals(10240.0, account?.availableFlowMb ?: 0.0, 0.001)
        assertEquals("正常", account?.status)
        assertEquals("校园网基础套餐", account?.packageName)
        assertEquals("2025-12-31", account?.expireDate)
    }

    @Test
    fun `falls back to semantic dashboard markup`() {
        val account = parseWifiAccount(
            """
            <html>
              <body>
                <div class="user-info1">
                  <dl><dt>1,024.5 M</dt><dd>已用流量</dd></dl>
                  <dl><dt>8,192 M</dt><dd>可用流量</dd></dl>
                  <dl><dt>35.60 元</dt><dd>账户余额</dd></dl>
                </div>
                <span class="label-success">正常</span>
              </body>
            </html>
            """.trimIndent(),
        )

        assertNotNull(account)
        assertEquals(1024.5, account?.usedFlowMb ?: 0.0, 0.001)
        assertEquals(8192.0, account?.availableFlowMb ?: 0.0, 0.001)
        assertEquals(35.6, account?.balance ?: 0.0, 0.001)
        assertEquals("正常", account?.status)
    }
}
