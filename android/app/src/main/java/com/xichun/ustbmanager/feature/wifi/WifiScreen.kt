package com.xichun.ustbmanager.feature.wifi

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.xichun.ustbmanager.core.designsystem.MetricValue
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalEmptyState
import com.xichun.ustbmanager.core.designsystem.MinimalErrorBanner
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.MinimalPageHeader
import com.xichun.ustbmanager.core.designsystem.RefreshIconButton
import com.xichun.ustbmanager.core.designsystem.SectionHeader
import com.xichun.ustbmanager.core.designsystem.StatusPill
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.core.model.WifiBoundDevice
import com.xichun.ustbmanager.core.network.WifiClient
import com.xichun.ustbmanager.core.network.WifiParsers
import com.xichun.ustbmanager.feature.main.MainViewModel
import java.util.Locale

private val WIFI_SECTIONS = listOf("设备", "月度账单", "充值记录")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WifiScreen(
    uiState: WifiUiState,
    onRefresh: () -> Unit,
    onOpenLogin: () -> Unit,
    onDismissLogin: () -> Unit,
    onLoginCompleted: () -> Unit,
    onUnbindDevice: (String) -> Unit,
    onLogoutWifi: () -> Unit,
) {
    var activeSection by remember { mutableIntStateOf(0) }
    var pendingUnbind by remember { mutableStateOf<WifiBoundDevice?>(null) }

    if (uiState.needsLogin) {
        WifiLoginWebViewPanel(
            canCancel = uiState.snapshot != null,
            errorMessage = uiState.errorMessage,
            onCancel = onDismissLogin,
            onLoginCompleted = onLoginCompleted,
        )
        return
    }

    PullToRefreshBox(
        isRefreshing = uiState.isLoading,
        onRefresh = onRefresh,
        modifier = Modifier.fillMaxSize(),
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                val syncTime = MainViewModel.formatSyncTime(uiState.updatedAtMs)
                MinimalPageHeader(
                    title = "校园网",
                    subtitle = syncTime?.let { "更新于 $it · 校内外均可查询" } ?: "直连学校自助服务，校内外均可查询",
                    trailing = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = onOpenLogin) {
                                Text("切换登录", style = MaterialTheme.typography.labelMedium)
                            }
                            RefreshIconButton(isRefreshing = uiState.isLoading, onClick = onRefresh)
                        }
                    },
                )
            }

            if (!uiState.errorMessage.isNullOrBlank()) {
                item {
                    MinimalErrorBanner(
                        message = uiState.errorMessage,
                        onRetry = onRefresh,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            }

            if (!uiState.actionMessage.isNullOrBlank()) {
                item {
                    MinimalCard(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        containerColor = UstbThemeExtras.colors.positiveContainer,
                        borderColor = UstbThemeExtras.colors.positive.copy(alpha = 0.25f),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    ) {
                        Text(
                            text = uiState.actionMessage,
                            style = MaterialTheme.typography.bodySmall,
                            color = UstbThemeExtras.colors.positive,
                        )
                    }
                }
            }

            val snapshot = uiState.snapshot
            if (snapshot == null) {
                item {
                    MinimalEmptyState(
                        title = "尚未连接校园网账户",
                        description = "登录后可查看余额、已用流量、在线终端、解绑设备与历史账单",
                        icon = MinimalIcons.Wifi,
                        actionLabel = "登录校园网自助服务",
                        onAction = onOpenLogin,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
                return@LazyColumn
            }

            // Account balance & flow card
            item {
                val acct = snapshot.account
                MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = acct.account,
                                style = MaterialTheme.typography.titleMedium.tabular(),
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            Text(
                                text = acct.packageName,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        StatusPill(
                            text = acct.statusText,
                            containerColor = if (acct.isNormal) {
                                UstbThemeExtras.colors.positiveContainer
                            } else {
                                MaterialTheme.colorScheme.errorContainer
                            },
                            contentColor = if (acct.isNormal) {
                                UstbThemeExtras.colors.positive
                            } else {
                                MaterialTheme.colorScheme.error
                            },
                        )
                    }

                    Spacer(Modifier.height(16.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        MetricValue(
                            label = "账户余额",
                            value = String.format(Locale.US, "¥%.2f", acct.balanceYuan),
                            accentColor = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.weight(1f),
                        )
                        MetricValue(
                            label = "已用流量",
                            value = WifiParsers.formatFlow(acct.usedFlowMb),
                            modifier = Modifier.weight(1f),
                        )
                        acct.availableFlowMb?.let { avail ->
                            MetricValue(
                                label = "剩余流量",
                                value = WifiParsers.formatFlow(avail),
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }

                    if (acct.expireDate.isNotBlank()) {
                        Spacer(Modifier.height(12.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(1.dp)
                                .background(UstbThemeExtras.colors.hairline),
                        )
                        Spacer(Modifier.height(10.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "有效日期：${acct.expireDate}",
                                style = MaterialTheme.typography.bodySmall.tabular(),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            TextButton(
                                onClick = onLogoutWifi,
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                            ) {
                                Text(
                                    "退出校园网",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            // Clean segmented pill bar
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp),
                ) {
                    Row(
                        modifier = Modifier.padding(4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        WIFI_SECTIONS.forEachIndexed { idx, label ->
                            val selected = idx == activeSection
                            Surface(
                                onClick = { activeSection = idx },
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
                                        text = label,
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
            }

            when (activeSection) {
                0 -> {
                    // Online devices
                    item {
                        SectionHeader(
                            title = "当前在线设备（${snapshot.onlineDevices.size}）",
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                    if (snapshot.onlineDevices.isEmpty()) {
                        item {
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Text(
                                    text = "当前没有在线设备",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        items(snapshot.onlineDevices) { dev ->
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = dev.deviceType,
                                            style = MaterialTheme.typography.titleMedium,
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = "${dev.ip} · ${dev.mac}",
                                            style = MaterialTheme.typography.bodySmall.tabular(),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    StatusPill(
                                        text = WifiParsers.formatFlow(dev.usedFlowMb),
                                        containerColor = UstbThemeExtras.colors.positiveContainer,
                                        contentColor = UstbThemeExtras.colors.positive,
                                    )
                                }
                                if (dev.loginTime.isNotBlank()) {
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        text = "上线时间 ${dev.loginTime} · 已在线 ${dev.durationMinutes} 分钟",
                                        style = MaterialTheme.typography.bodySmall.tabular(),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }

                    // Bound MAC devices
                    item {
                        SectionHeader(
                            title = "无感知绑定设备（${snapshot.boundDevices.size}）",
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                    if (snapshot.boundDevices.isEmpty()) {
                        item {
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Text(
                                    text = "暂无已绑定的无感知终端",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        items(snapshot.boundDevices, key = { it.rawMac }) { dev ->
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            Text(
                                                text = dev.terminalName.ifBlank { dev.terminalInfo.ifBlank { "已绑定设备" } },
                                                style = MaterialTheme.typography.titleMedium,
                                            )
                                            if (dev.isOnline) {
                                                StatusPill(
                                                    text = "在线",
                                                    containerColor = UstbThemeExtras.colors.positiveContainer,
                                                    contentColor = UstbThemeExtras.colors.positive,
                                                )
                                            }
                                        }
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = dev.displayMac,
                                            style = MaterialTheme.typography.bodySmall.tabular(),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        if (dev.lastLoginTime.isNotBlank()) {
                                            Text(
                                                text = "最近登录 ${dev.lastLoginTime} · ${dev.lastLoginIp}",
                                                style = MaterialTheme.typography.bodySmall.tabular(),
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                    TextButton(
                                        onClick = { pendingUnbind = dev },
                                        enabled = uiState.unbindingMac == null,
                                    ) {
                                        Text(
                                            text = if (uiState.unbindingMac == dev.rawMac) "解绑中" else "解绑",
                                            color = MaterialTheme.colorScheme.error,
                                            style = MaterialTheme.typography.labelMedium,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                1 -> {
                    if (snapshot.monthlyBills.isEmpty()) {
                        item {
                            MinimalEmptyState(
                                title = "暂无月度账单",
                                description = "本年度尚无结算记录",
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                    } else {
                        items(snapshot.monthlyBills) { bill ->
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "${bill.startDate} ~ ${bill.endDate}",
                                            style = MaterialTheme.typography.titleMedium.tabular(),
                                        )
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = "${bill.packageName} · 流量 ${WifiParsers.formatFlow(bill.usedFlowMb)}",
                                            style = MaterialTheme.typography.bodySmall.tabular(),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text(
                                        text = String.format(Locale.US, "¥%.2f", bill.baseFee + bill.usageFee),
                                        style = MaterialTheme.typography.titleMedium.tabular(),
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                }
                            }
                        }
                    }
                }

                2 -> {
                    if (snapshot.payments.isEmpty()) {
                        item {
                            MinimalEmptyState(
                                title = "暂无充值记录",
                                description = "近一年没有校园网充值明细",
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                    } else {
                        items(snapshot.payments) { pay ->
                            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = pay.payType.ifBlank { "校园网充值" },
                                            style = MaterialTheme.typography.titleMedium,
                                        )
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = listOf(pay.payTime, pay.remark).filter { it.isNotBlank() }.joinToString(" · "),
                                            style = MaterialTheme.typography.bodySmall.tabular(),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text(
                                        text = String.format(Locale.US, "+¥%.2f", pay.amount),
                                        style = MaterialTheme.typography.titleMedium.tabular(),
                                        color = UstbThemeExtras.colors.positive,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    pendingUnbind?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingUnbind = null },
            title = { Text("确认解绑设备") },
            text = {
                Text("将解除设备 ${target.displayMac} 的无感知认证绑定，下次上网需重新认证。")
            },
            confirmButton = {
                Button(
                    onClick = {
                        val mac = target.rawMac
                        pendingUnbind = null
                        onUnbindDevice(mac)
                    },
                ) {
                    Text("确认解绑")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingUnbind = null }) {
                    Text("取消")
                }
            },
        )
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun WifiLoginWebViewPanel(
    canCancel: Boolean,
    errorMessage: String?,
    onCancel: () -> Unit,
    onLoginCompleted: () -> Unit,
) {
    var isLoading by remember { mutableStateOf(true) }
    var completed by remember { mutableStateOf(false) }
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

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

    Column(modifier = Modifier.fillMaxSize()) {
        MinimalPageHeader(
            title = "登录校园网服务",
            subtitle = "通过学校安全通道直连校园网自助系统",
            trailing = {
                if (canCancel) {
                    OutlinedButton(
                        onClick = onCancel,
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                    ) {
                        Text("返回", style = MaterialTheme.typography.labelMedium)
                    }
                }
            },
        )

        if (!errorMessage.isNullOrBlank()) {
            MinimalErrorBanner(
                message = errorMessage,
                onRetry = { webViewRef?.loadUrl(WifiClient.WEBVPN_LOGIN_URL) },
                modifier = Modifier
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 8.dp),
            )
        }

        if (isLoading) {
            LinearProgressIndicator(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.dp),
            )
        }

        MinimalCard(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(horizontal = 16.dp)
                .padding(bottom = 16.dp),
            contentPadding = PaddingValues(0.dp),
            cornerRadius = 18.dp,
        ) {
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

                        val cm = CookieManager.getInstance()
                        cm.setAcceptCookie(true)
                        cm.setAcceptThirdPartyCookies(this, true)

                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                request: WebResourceRequest?,
                            ): Boolean {
                                val scheme = request?.url?.scheme?.lowercase().orEmpty()
                                return scheme != "http" && scheme != "https"
                            }

                            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                                isLoading = true
                            }

                            override fun onPageFinished(view: WebView?, url: String?) {
                                isLoading = false
                                if (!completed && url.orEmpty().contains("/Self/dashboard", ignoreCase = true)) {
                                    completed = true
                                    CookieManager.getInstance().flush()
                                    onLoginCompleted()
                                }
                            }
                        }

                        webViewRef = this
                        loadUrl(WifiClient.WEBVPN_LOGIN_URL)
                    }
                },
            )
        }
    }
}
