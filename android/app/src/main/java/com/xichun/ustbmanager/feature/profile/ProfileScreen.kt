package com.xichun.ustbmanager.feature.profile

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.xichun.ustbmanager.core.designsystem.AppAppearance
import com.xichun.ustbmanager.core.designsystem.AppThemeMode
import com.xichun.ustbmanager.core.designsystem.MinimalCard
import com.xichun.ustbmanager.core.designsystem.MinimalPageHeader
import com.xichun.ustbmanager.core.designsystem.SectionHeader
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras.tabular
import com.xichun.ustbmanager.feature.main.MainUiState

@Composable
fun ProfileScreen(
    uiState: MainUiState,
    appearance: AppAppearance,
    onSetThemeMode: (AppThemeMode) -> Unit,
    onSetDynamicColor: (Boolean) -> Unit,
    onOpenExams: () -> Unit,
    onOpenNotices: () -> Unit,
    onOpenCalendar: () -> Unit,
    onOpenProgress: () -> Unit,
    onOpenCourseSelection: () -> Unit,
    onClearCache: () -> Unit,
    onLogout: () -> Unit,
) {
    var showLogoutDialog by remember { mutableStateOf(false) }
    val profile = uiState.profile

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            MinimalPageHeader(title = "我的")
        }

        // Clean student identity card
        item {
            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val initials = profile?.name?.takeLast(1)?.ifBlank { "北" } ?: "北"
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = initials,
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = profile?.name?.ifBlank { "北科同学" } ?: "北科同学",
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = profile?.studentId?.ifBlank { "未同步学号" } ?: "未同步学号",
                            style = MaterialTheme.typography.bodySmall.tabular(),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                if (profile != null &&
                    (profile.college.isNotBlank() || profile.major.isNotBlank() || profile.className.isNotBlank())
                ) {
                    Spacer(Modifier.height(14.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(1.dp)
                            .background(UstbThemeExtras.colors.hairline),
                    )
                    Spacer(Modifier.height(12.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (profile.college.isNotBlank()) ProfileMetaLine("学院", profile.college)
                        if (profile.major.isNotBlank()) ProfileMetaLine("专业", profile.major)
                        if (profile.className.isNotBlank()) ProfileMetaLine("班级", profile.className)
                        if (profile.gradeLabel.isNotBlank()) ProfileMetaLine("年级", profile.gradeLabel)
                    }
                }
            }
        }

        // Academic services list
        item {
            SectionHeader(
                title = "教务模块",
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            MinimalCard(
                modifier = Modifier.padding(horizontal = 16.dp),
                contentPadding = PaddingValues(vertical = 4.dp, horizontal = 14.dp),
            ) {
                ActionListRow("选课中心", "课程查询、安全预检、备选清单与日志", onClick = onOpenCourseSelection)
                HairlineDivider()
                ActionListRow("考试安排", "本学期考试时间、考场与座次", onClick = onOpenExams)
                HairlineDivider()
                ActionListRow("通知公告", "教务处与学校最新分页通知", onClick = onOpenNotices)
                HairlineDivider()
                ActionListRow("月度校历", "教学周与日期日历对照", onClick = onOpenCalendar)
                HairlineDivider()
                ActionListRow("培养方案与学业警示", "学分完成进度与课程要求", onClick = onOpenProgress)
            }
        }

        // Appearance preferences
        item {
            SectionHeader(
                title = "外观设置",
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            MinimalCard(modifier = Modifier.padding(horizontal = 16.dp)) {
                Text(
                    text = "主题模式",
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Spacer(Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        AppThemeMode.entries.forEach { mode ->
                            val selected = appearance.themeMode == mode
                            Surface(
                                onClick = { onSetThemeMode(mode) },
                                shape = RoundedCornerShape(8.dp),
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
                                        text = mode.label,
                                        style = MaterialTheme.typography.labelMedium,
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

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    Spacer(Modifier.height(14.dp))
                    HairlineDivider()
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "跟随壁纸动态取色",
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.Medium,
                            )
                            Text(
                                text = "关闭时使用默认极简靛蓝配色",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Switch(
                            checked = appearance.dynamicColor,
                            onCheckedChange = onSetDynamicColor,
                        )
                    }
                }
            }
        }

        // Storage & session
        item {
            SectionHeader(
                title = "数据与安全",
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            MinimalCard(
                modifier = Modifier.padding(horizontal = 16.dp),
                contentPadding = PaddingValues(vertical = 4.dp, horizontal = 14.dp),
            ) {
                ActionListRow(
                    title = "清理本地离线缓存",
                    subtitle = "仅清除缓存的课表、成绩和通知，保留登录状态",
                    onClick = onClearCache,
                )
                HairlineDivider()
                ActionListRow(
                    title = "退出登录",
                    subtitle = "清除本机加密登录态与全部缓存数据",
                    destructive = true,
                    onClick = { showLogoutDialog = true },
                )
            }
        }
    }

    if (showLogoutDialog) {
        AlertDialog(
            onDismissRequest = { showLogoutDialog = false },
            title = { Text("确认退出登录") },
            text = { Text("退出后会清除本机保存的教务与校园网登录凭证以及本地离线缓存。") },
            confirmButton = {
                Button(
                    onClick = {
                        showLogoutDialog = false
                        onLogout()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError,
                    ),
                ) {
                    Text("退出登录")
                }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutDialog = false }) {
                    Text("取消")
                }
            },
        )
    }
}

@Composable
private fun ProfileMetaLine(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun ActionListRow(
    title: String,
    subtitle: String,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Medium,
                color = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun HairlineDivider() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(UstbThemeExtras.colors.hairline),
    )
}
