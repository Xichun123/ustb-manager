package com.xichun.ustbmanager.ui

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.xichun.ustbmanager.WifiUiState
import com.xichun.ustbmanager.WifiViewModel
import com.xichun.ustbmanager.data.WIFI_LOGIN_URL
import com.xichun.ustbmanager.data.WifiBill
import com.xichun.ustbmanager.data.WifiBoundDevice
import com.xichun.ustbmanager.data.WifiData
import com.xichun.ustbmanager.data.WifiLoginHistory
import com.xichun.ustbmanager.data.WifiOnlineDevice
import com.xichun.ustbmanager.data.WifiPayment
import java.time.LocalDate
import java.util.Locale

private enum class WifiSection(val title: String) {
    Overview("概览"),
    Devices("设备"),
    Bills("账单"),
    Payments("充值"),
}

@Composable
fun WifiScreen(viewModel: WifiViewModel) {
    val state = viewModel.state
    var loginOpen by remember { mutableStateOf(false) }
    var section by remember { mutableStateOf(WifiSection.Overview) }

    LaunchedEffect(Unit) { viewModel.load() }
    if (loginOpen) {
        WifiLoginWebView(
            checking = state.loginChecking,
            onClose = { loginOpen = false },
            onDashboard = viewModel::confirmWebLogin,
        )
        LaunchedEffect(state.data) {
            if (state.data != null) loginOpen = false
        }
        return
    }

    when {
        state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        state.needLogin && state.data == null -> WifiLoginPrompt(
            error = state.error,
            onLogin = { loginOpen = true },
            onDismissError = viewModel::dismissError,
        )
        state.data == null -> WifiLoadError(state.error, viewModel::refresh)
        else -> WifiDashboard(
            state = state,
            section = section,
            onSection = { section = it },
            onBillYear = viewModel::selectBillYear,
            onPaymentRange = viewModel::selectPaymentRange,
            onUnbind = viewModel::unbindDevice,
            onLogout = viewModel::logout,
            onDismissError = viewModel::dismissError,
        )
    }
}

@Composable
private fun WifiLoginPrompt(
    error: String?,
    onLogin: () -> Unit,
    onDismissError: () -> Unit,
) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("校园网自助服务", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                "登录后可查看余额、流量、在线设备、历史账单与充值明细。认证信息仅提交给学校校园网系统。",
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Button(onClick = onLogin, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                Text("登录校园网")
            }
            if (error != null) {
                Card(onClick = onDismissError, modifier = Modifier.fillMaxWidth()) {
                    Text(error, Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

@Composable
private fun WifiLoadError(error: String?, onRetry: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(error ?: "校园网信息加载失败", color = MaterialTheme.colorScheme.error)
            Button(onClick = onRetry) { Text("重试") }
        }
    }
}

@Composable
private fun WifiDashboard(
    state: WifiUiState,
    section: WifiSection,
    onSection: (WifiSection) -> Unit,
    onBillYear: (Int) -> Unit,
    onPaymentRange: (LocalDate, LocalDate) -> Unit,
    onUnbind: (String) -> Unit,
    onLogout: () -> Unit,
    onDismissError: () -> Unit,
) {
    val data = requireNotNull(state.data)
    val androidContext = LocalContext.current
    var confirmUnbind by remember { mutableStateOf<WifiBoundDevice?>(null) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { AccountSummary(data, onLogout) }
        if (state.refreshing) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        state.error?.let { error ->
            item {
                Card(onClick = onDismissError, modifier = Modifier.fillMaxWidth()) {
                    Text(error, Modifier.padding(16.dp), color = MaterialTheme.colorScheme.error)
                }
            }
        }
        item {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                WifiSection.entries.forEach { item ->
                    FilterChip(
                        selected = item == section,
                        onClick = { onSection(item) },
                        label = { Text(item.title) },
                    )
                }
            }
        }
        when (section) {
            WifiSection.Overview -> overviewItems(data)
            WifiSection.Devices -> deviceItems(data, state.unbindingMac) { confirmUnbind = it }
            WifiSection.Bills -> billItems(state, onBillYear)
            WifiSection.Payments -> paymentItems(androidContext, state, onPaymentRange)
        }
    }

    confirmUnbind?.let { device ->
        AlertDialog(
            onDismissRequest = { confirmUnbind = null },
            title = { Text("确认解绑设备") },
            text = { Text("解绑 ${device.terminalName.ifBlank { device.macAddress }} 后，该设备需要重新认证才能上网。") },
            confirmButton = {
                Button(onClick = {
                    confirmUnbind = null
                    onUnbind(device.macAddress)
                }) { Text("解绑") }
            },
            dismissButton = { TextButton(onClick = { confirmUnbind = null }) { Text("取消") } },
        )
    }
}

@Composable
private fun AccountSummary(data: WifiData, onLogout: () -> Unit) {
    val account = data.account
    Card(shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(account.account.ifBlank { "校园网账户" }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text(
                        listOf(account.status, account.packageName).filter(String::isNotBlank).joinToString(" · "),
                        color = if (account.status == "正常") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                    )
                }
                TextButton(onClick = onLogout) { Text("退出") }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Metric("余额", account.balance.money(), Modifier.weight(1f))
                Metric("已用流量", account.usedFlowMb.flow(), Modifier.weight(1f))
                Metric("可用流量", account.availableFlowMb.flow(), Modifier.weight(1f))
            }
            if (account.expireDate.isNotBlank()) {
                Text("到期日期 ${account.expireDate}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun Metric(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(modifier, color = MaterialTheme.colorScheme.secondaryContainer, shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSecondaryContainer)
            Text(value, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.overviewItems(data: WifiData) {
    item { SectionTitle("在线设备", "${data.onlineDevices.size} 台") }
    if (data.onlineDevices.isEmpty()) item { EmptyCard("当前没有在线设备") }
    items(data.onlineDevices, key = { it.macAddress + it.loginTime }) { device -> OnlineDeviceCard(device) }
    item { SectionTitle("最近上网记录", "最近 ${data.recentHistory.size} 条") }
    if (data.recentHistory.isEmpty()) item { EmptyCard("暂无上网记录") }
    items(data.recentHistory, key = { it.macAddress + it.loginTime }) { history -> HistoryCard(history) }
}

private fun androidx.compose.foundation.lazy.LazyListScope.deviceItems(
    data: WifiData,
    unbindingMac: String?,
    onUnbind: (WifiBoundDevice) -> Unit,
) {
    item { SectionTitle("绑定设备", "${data.boundDevices.size} 台") }
    if (data.boundDevices.isEmpty()) item { EmptyCard("暂无绑定设备") }
    items(data.boundDevices, key = { it.macAddress }) { device ->
        BoundDeviceCard(
            device = device,
            unbinding = unbindingMac == device.macAddress,
            onUnbind = { onUnbind(device) },
        )
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.billItems(
    state: WifiUiState,
    onBillYear: (Int) -> Unit,
) {
    val bills = requireNotNull(state.data).bills
    item {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onBillYear(state.selectedYear - 1) }, enabled = !state.refreshing) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "上一年")
            }
            Text("${state.selectedYear} 年账单", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            IconButton(
                onClick = { onBillYear(state.selectedYear + 1) },
                enabled = state.selectedYear < LocalDate.now().year && !state.refreshing,
            ) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "下一年") }
        }
    }
    item {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Metric("基础费用", bills.summary.baseFee.money(), Modifier.weight(1f))
            Metric("计量费用", bills.summary.usageFee.money(), Modifier.weight(1f))
            Metric("总流量", bills.summary.totalFlowMb.flow(), Modifier.weight(1f))
        }
    }
    if (bills.items.isEmpty()) item { EmptyCard("该年份暂无账单") }
    items(bills.items, key = { it.startDate + it.billedAt }) { bill -> BillCard(bill) }
}

private fun androidx.compose.foundation.lazy.LazyListScope.paymentItems(
    context: android.content.Context,
    state: WifiUiState,
    onPaymentRange: (LocalDate, LocalDate) -> Unit,
) {
    val payments = requireNotNull(state.data).payments
    item {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("充值明细", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = {
                        showDatePicker(context, state.paymentStart) { onPaymentRange(it, state.paymentEnd) }
                    },
                    enabled = !state.refreshing,
                    modifier = Modifier.weight(1f),
                ) { Text(state.paymentStart.toString()) }
                OutlinedButton(
                    onClick = {
                        showDatePicker(context, state.paymentEnd) { onPaymentRange(state.paymentStart, it) }
                    },
                    enabled = !state.refreshing,
                    modifier = Modifier.weight(1f),
                ) { Text(state.paymentEnd.toString()) }
            }
        }
    }
    item { Metric("区间充值合计", payments.totalAmount.money(), Modifier.fillMaxWidth()) }
    if (payments.items.isEmpty()) item { EmptyCard("所选日期范围内暂无充值记录") }
    items(payments.items, key = { it.paidAt + it.amount + it.remark }) { payment -> PaymentCard(payment) }
}

@Composable
private fun SectionTitle(title: String, detail: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun OnlineDeviceCard(device: WifiOnlineDevice) {
    InfoCard(
        title = device.deviceType,
        subtitle = device.macAddress,
        rows = listOf(
            "IP 地址" to device.ipAddress,
            "上线时间" to device.loginTime,
            "使用情况" to "${device.durationMinutes.duration()} · ${device.usedFlowMb.flow()}",
        ),
    )
}

@Composable
private fun HistoryCard(history: WifiLoginHistory) {
    InfoCard(
        title = history.deviceType.ifBlank { history.macAddress },
        subtitle = history.ipAddress,
        rows = listOf(
            "上线" to history.loginTime,
            "下线" to history.logoutTime.orEmpty().ifBlank { "仍在线或未记录" },
            "使用情况" to "${history.durationMinutes.duration()} · ${history.usedFlowMb.flow()} · ${history.cost.money()}",
        ),
    )
}

@Composable
private fun BoundDeviceCard(device: WifiBoundDevice, unbinding: Boolean, onUnbind: () -> Unit) {
    Card(shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(device.terminalName.ifBlank { device.terminalInfo.ifBlank { "未知设备" } }, fontWeight = FontWeight.SemiBold)
                    Text(device.macAddress, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text(
                    if (device.online) "在线" else "离线",
                    color = if (device.online) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            LabelValue("终端信息", device.terminalInfo.ifBlank { "-" })
            LabelValue("最近登录", listOf(device.lastLoginTime, device.lastLoginIp).filter(String::isNotBlank).joinToString(" · ").ifBlank { "-" })
            if (!device.online) {
                OutlinedButton(onClick = onUnbind, enabled = !unbinding, modifier = Modifier.align(Alignment.End)) {
                    if (unbinding) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Icon(Icons.Default.Delete, contentDescription = null, Modifier.size(18.dp))
                    Text(if (unbinding) "正在解绑" else "解绑")
                }
            }
        }
    }
}

@Composable
private fun BillCard(bill: WifiBill) {
    InfoCard(
        title = bill.packageName.ifBlank { "校园网账单" },
        subtitle = "${bill.startDate} 至 ${bill.endDate}",
        rows = listOf(
            "费用" to "基础 ${bill.baseFee.money()} · 计量 ${bill.usageFee.money()}",
            "使用情况" to "${bill.durationMinutes.duration()} · ${bill.usedFlowMb.flow()}",
            "出账时间" to bill.billedAt,
        ),
    )
}

@Composable
private fun PaymentCard(payment: WifiPayment) {
    InfoCard(
        title = payment.amount.moneyText(),
        subtitle = payment.paidAt,
        rows = listOf(
            "交费类型" to payment.paymentType.ifBlank { "-" },
            "受理终端" to payment.terminal.ifBlank { "-" },
            "备注" to payment.remark.ifBlank { "-" },
        ),
    )
}

@Composable
private fun InfoCard(title: String, subtitle: String, rows: List<Pair<String, String>>) {
    Card(shape = RoundedCornerShape(8.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            if (subtitle.isNotBlank()) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            rows.forEachIndexed { index, (label, value) ->
                if (index > 0) HorizontalDivider()
                LabelValue(label, value.ifBlank { "-" })
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun WifiLoginWebView(
    checking: Boolean,
    onClose: () -> Unit,
    onDashboard: () -> Unit,
) {
    val context = LocalContext.current
    var webView by remember { mutableStateOf<WebView?>(null) }
    var dashboardReported by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    BackHandler {
        if (webView?.canGoBack() == true) webView?.goBack() else onClose()
    }
    DisposableEffect(Unit) {
        onDispose {
            webView?.stopLoading()
            webView?.destroy()
            webView = null
        }
    }

    Box(Modifier.fillMaxSize()) {
        AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = {
                    WebView(context).apply loginWebView@{
                        webView = this
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.setSupportMultipleWindows(false)
                        CookieManager.getInstance().apply {
                            setAcceptCookie(true)
                            setAcceptThirdPartyCookies(this@loginWebView, true)
                        }
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                                request.url.scheme !in setOf("http", "https")

                            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                                if (url.startsWith("http")) loadError = null
                            }

                            override fun onReceivedError(
                                view: WebView,
                                request: WebResourceRequest,
                                error: WebResourceError,
                            ) {
                                if (request.isForMainFrame) {
                                    loadError = error.description?.toString()?.ifBlank { null }
                                        ?: "校园网登录页面加载失败"
                                }
                            }

                            override fun onPageFinished(view: WebView, url: String) {
                                CookieManager.getInstance().flush()
                                if (!dashboardReported && url.contains("/Self/dashboard")) {
                                    dashboardReported = true
                                    onDashboard()
                                }
                            }
                        }
                        loadUrl(WIFI_LOGIN_URL)
                    }
                },
        )
        loadError?.let { error ->
            Card(Modifier.align(Alignment.Center).padding(24.dp)) {
                Column(
                    Modifier.fillMaxWidth().padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(error, color = MaterialTheme.colorScheme.error)
                    Button(onClick = { webView?.reload() }) { Text("重试") }
                }
            }
        }
        if (checking) {
            Card(Modifier.align(Alignment.Center)) {
                Column(
                    Modifier.padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    CircularProgressIndicator()
                    Text("正在读取校园网信息")
                }
            }
        }
    }
}

private fun showDatePicker(
    context: android.content.Context,
    initial: LocalDate,
    onSelected: (LocalDate) -> Unit,
) {
    DatePickerDialog(
        context,
        { _, year, month, day -> onSelected(LocalDate.of(year, month + 1, day)) },
        initial.year,
        initial.monthValue - 1,
        initial.dayOfMonth,
    ).show()
}

private fun Double.flow(): String = if (this >= 1024) {
    String.format(Locale.US, "%.2f GB", this / 1024)
} else {
    String.format(Locale.US, "%.2f MB", this)
}

private fun Double.money(): String = String.format(Locale.US, "¥%.2f", this)
private fun String.moneyText(): String = toDoubleOrNull()?.money() ?: this.ifBlank { "金额未知" }
private fun Int.duration(): String = when {
    this >= 1440 -> "${this / 1440}天${this % 1440 / 60}小时"
    this >= 60 -> "${this / 60}小时${this % 60}分钟"
    else -> "${this}分钟"
}
