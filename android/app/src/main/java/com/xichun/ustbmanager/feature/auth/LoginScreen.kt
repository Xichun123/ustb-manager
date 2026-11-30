package com.xichun.ustbmanager.feature.auth

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.Uri
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalErrorBanner
import kotlinx.coroutines.launch

enum class SsoLoginMode(val label: String, val jsKey: String) {
    SMS("短信登录", "sms"),
    QR("扫码登录", "qr"),
}

private const val SSO_AUTH_URL =
    "https://sso.ustb.edu.cn/idp/authCenter/authenticate" +
        "?client_id=YW2025006" +
        "&redirect_uri=https%3A%2F%2Fbyyt.ustb.edu.cn%2Foauth%2Flogin%2Fcode" +
        "&login_return=true&state=null&response_type=code"

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun LoginScreen(
    statusHint: String? = null,
    onVerifyAndCompleteLogin: suspend () -> Result<Unit>,
) {
    var mode by remember { mutableStateOf(SsoLoginMode.SMS) }
    var isPageLoading by remember { mutableStateOf(true) }
    var isVerifying by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(statusHint) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    val scope = rememberCoroutineScope()

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.let { wv ->
                wv.removeCallbacks(null)
                wv.stopLoading()
                wv.onPause()
                wv.webViewClient = WebViewClient()
                wv.clearHistory()
                wv.clearCache(false)
                wv.loadUrl("about:blank")
                wv.removeAllViews()
                (wv.parent as? ViewGroup)?.removeView(wv)
                wv.destroy()
            }
            webViewRef = null
        }
    }

    Surface(
        modifier = Modifier.fillMaxSize(),
        color = MaterialTheme.colorScheme.background,
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding(),
        ) {
            // Minimal clean header
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "登录北科教务",
                            style = MaterialTheme.typography.headlineSmall,
                            color = MaterialTheme.colorScheme.onBackground,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "直连北京科技大学统一身份认证，登录态仅加密保存在本机",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    IconButton(
                        onClick = {
                            errorMessage = null
                            webViewRef?.loadUrl(SSO_AUTH_URL)
                        },
                        enabled = !isVerifying,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "重新加载登录页",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                Spacer(Modifier.height(12.dp))

                // Clean segmented login mode pill
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        SsoLoginMode.entries.forEach { item ->
                            val selected = item == mode
                            Surface(
                                onClick = {
                                    mode = item
                                    webViewRef?.let { wv ->
                                        wv.evaluateJavascript(buildSsoHelperJs(item.jsKey), null)
                                    }
                                },
                                shape = RoundedCornerShape(9.dp),
                                color = if (selected) {
                                    MaterialTheme.colorScheme.surface
                                } else {
                                    MaterialTheme.colorScheme.surfaceContainer
                                },
                                modifier = Modifier.weight(1f),
                            ) {
                                Box(
                                    modifier = Modifier.padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        text = item.label,
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                        color = if (selected) {
                                            MaterialTheme.colorScheme.primary
                                        } else {
                                            MaterialTheme.colorScheme.onSurfaceVariant
                                        },
                                    )
                                }
                            }
                        }
                    }
                }

                if (!errorMessage.isNullOrBlank()) {
                    Spacer(Modifier.height(10.dp))
                    MinimalErrorBanner(
                        message = errorMessage!!,
                        actionLabel = "重开",
                        onRetry = {
                            errorMessage = null
                            webViewRef?.loadUrl(SSO_AUTH_URL)
                        },
                    )
                }
            }

            if (isPageLoading || isVerifying) {
                LinearProgressIndicator(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp),
                    color = MaterialTheme.colorScheme.primary,
                    trackColor = MaterialTheme.colorScheme.surfaceContainer,
                )
            }

            // Rounded framed WebView card
            MinimalCard(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 16.dp),
                contentPadding = PaddingValues(0.dp),
                cornerRadius = 18.dp,
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    AndroidView(
                        modifier = Modifier
                            .fillMaxSize()
                            .clip(RoundedCornerShape(18.dp)),
                        factory = { context ->
                            WebView(context).apply {
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.allowFileAccess = false
                                settings.allowContentAccess = false
                                settings.setSupportMultipleWindows(false)

                                val cookieManager = CookieManager.getInstance()
                                cookieManager.setAcceptCookie(true)
                                cookieManager.setAcceptThirdPartyCookies(this, true)

                                webViewClient = object : WebViewClient() {
                                    override fun shouldOverrideUrlLoading(
                                        view: WebView?,
                                        request: WebResourceRequest?,
                                    ): Boolean {
                                        val scheme = request?.url?.scheme?.lowercase().orEmpty()
                                        return scheme != "http" && scheme != "https"
                                    }

                                    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                        isPageLoading = true
                                    }

                                    override fun onPageCommitVisible(view: WebView?, url: String?) {
                                        injectSsoFixIfNeeded(view, url, mode.jsKey)
                                    }

                                    override fun doUpdateVisitedHistory(
                                        view: WebView?,
                                        url: String?,
                                        isReload: Boolean,
                                    ) {
                                        injectSsoFixIfNeeded(view, url, mode.jsKey)
                                    }

                                    override fun onPageFinished(view: WebView?, url: String?) {
                                        isPageLoading = false
                                        injectSsoFixIfNeeded(view, url, mode.jsKey)
                                        view?.postDelayed(
                                            { injectSsoFixIfNeeded(view, view.url, mode.jsKey) },
                                            800L,
                                        )

                                        val uri = url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                                        val arrivedAtByyt = uri?.host == "byyt.ustb.edu.cn" &&
                                            !uri.path.orEmpty().contains("/oauth/login/code")
                                        if (arrivedAtByyt && !isVerifying) {
                                            isVerifying = true
                                            errorMessage = null
                                            CookieManager.getInstance().flush()
                                            scope.launch {
                                                val result = onVerifyAndCompleteLogin()
                                                if (result.isFailure) {
                                                    isVerifying = false
                                                    errorMessage = result.exceptionOrNull()?.message
                                                        ?: "登录状态校验未通过，请重新登录"
                                                    view?.loadUrl(SSO_AUTH_URL)
                                                }
                                            }
                                        }
                                    }
                                }

                                webViewRef = this
                                loadUrl(SSO_AUTH_URL)
                            }
                        },
                    )

                    if (isVerifying) {
                        Surface(
                            modifier = Modifier.fillMaxSize(),
                            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxSize(),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(20.dp),
                                    strokeWidth = 2.dp,
                                )
                                Spacer(Modifier.width(12.dp))
                                Text(
                                    text = "正在验证身份并同步教务数据…",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun injectSsoFixIfNeeded(view: WebView?, url: String?, desiredMode: String) {
    val host = url?.let { runCatching { Uri.parse(it).host }.getOrNull() }
    if (host == "sso.ustb.edu.cn") {
        view?.evaluateJavascript(buildSsoHelperJs(desiredMode), null)
    }
}

/**
 * Fixes USTB SSO H5 viewport calculation in Android WebView and selects SMS or QR login mode.
 */
private fun buildSsoHelperJs(targetMode: String): String = """
(function() {
  function fillViewport() {
    var h = window.innerHeight;
    if (!h || h < 200) return;
    var app = document.getElementById('app');
    var nodes = [
      document.documentElement,
      document.body,
      app,
      app ? app.firstElementChild : null,
      document.querySelector('#app > div > .topicPreview')
    ];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el) continue;
      el.style.setProperty('height', h + 'px', 'important');
      el.style.setProperty('min-height', h + 'px', 'important');
    }
  }
  fillViewport();
  if (!window.__ustbViewportBound) {
    window.__ustbViewportBound = true;
    window.addEventListener('resize', fillViewport);
  }
  var desired = '$targetMode';
  if (window.__ustbManagerLoginMode === desired) return;
  window.__ustbManagerLoginMode = desired + '-pending';
  var tries = 0;
  var timer = setInterval(function() {
    tries++;
    var hasSms = !!document.querySelector('.login-form');
    var hasQr = !!document.querySelector('iframe');
    var satisfied = (desired === 'sms' && hasSms) || (desired === 'qr' && hasQr);
    if (satisfied) {
      window.__ustbManagerLoginMode = desired;
      clearInterval(timer);
      return;
    }
    var toggle = document.querySelector('.content_img');
    if (toggle) toggle.click();
    if (tries >= 20) clearInterval(timer);
  }, 500);
})();
""".trimIndent()
