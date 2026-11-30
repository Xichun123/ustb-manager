package com.xichun.ustbmanager

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.xichun.ustbmanager.core.designsystem.AppThemeMode
import com.xichun.ustbmanager.core.designsystem.MinimalIcons
import com.xichun.ustbmanager.core.designsystem.UstbTheme
import com.xichun.ustbmanager.core.designsystem.UstbThemeExtras
import com.xichun.ustbmanager.feature.academic.AcademicDetailViewModel
import com.xichun.ustbmanager.feature.academic.CalendarScreen
import com.xichun.ustbmanager.feature.academic.ExamsScreen
import com.xichun.ustbmanager.feature.academic.NoticesScreen
import com.xichun.ustbmanager.feature.academic.ProgressScreen
import com.xichun.ustbmanager.feature.auth.LoginScreen
import com.xichun.ustbmanager.feature.grades.GradesScreen
import com.xichun.ustbmanager.feature.main.AuthState
import com.xichun.ustbmanager.feature.main.MainViewModel
import com.xichun.ustbmanager.feature.profile.ProfileScreen
import com.xichun.ustbmanager.feature.schedule.ScheduleScreen
import com.xichun.ustbmanager.feature.selection.CourseSelectionScreen
import com.xichun.ustbmanager.feature.selection.CourseSelectionViewModel
import com.xichun.ustbmanager.feature.today.TodayScreen
import com.xichun.ustbmanager.feature.wifi.WifiScreen
import com.xichun.ustbmanager.feature.wifi.WifiViewModel

private object AppRoutes {
    const val TODAY = "today"
    const val SCHEDULE = "schedule"
    const val GRADES = "grades"
    const val WIFI = "wifi"
    const val PROFILE = "profile"

    const val EXAMS = "exams"
    const val NOTICES = "notices"
    const val CALENDAR = "calendar"
    const val PROGRESS = "progress"
    const val SELECTION = "selection"

    val topLevelRoutes = setOf(TODAY, SCHEDULE, GRADES, WIFI, PROFILE)
}

private data class BottomNavTab(
    val route: String,
    val label: String,
    val icon: ImageVector,
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as UstbApplication).container

        setContent {
            val mainViewModel: MainViewModel = viewModel(factory = MainViewModel.factory(container))
            val appearance by mainViewModel.appearance.collectAsStateWithLifecycle()
            val darkTheme = when (appearance.themeMode) {
                AppThemeMode.SYSTEM -> isSystemInDarkTheme()
                AppThemeMode.LIGHT -> false
                AppThemeMode.DARK -> true
            }

            DisposableEffect(darkTheme) {
                enableEdgeToEdge(
                    statusBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(
                            android.graphics.Color.TRANSPARENT,
                            android.graphics.Color.TRANSPARENT,
                        )
                    },
                    navigationBarStyle = if (darkTheme) {
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(
                            android.graphics.Color.TRANSPARENT,
                            android.graphics.Color.TRANSPARENT,
                        )
                    },
                )
                onDispose {}
            }

            UstbTheme(appearance = appearance) {
                UstbManagerRoot(
                    container = container,
                    mainViewModel = mainViewModel,
                )
            }
        }
    }
}

@Composable
private fun UstbManagerRoot(
    container: AppContainer,
    mainViewModel: MainViewModel,
) {
    val uiState by mainViewModel.uiState.collectAsStateWithLifecycle()
    val appearance by mainViewModel.appearance.collectAsStateWithLifecycle()
    // Hoisted above auth branching so rememberSaveable preserves the NavBackStack
    // across Activity recreation / process restoration even while AuthState.Checking resolves.
    val navController = rememberNavController()
    var needsPostLoginReset by rememberSaveable { mutableStateOf(false) }

    when (val auth = uiState.authState) {
        AuthState.Checking -> {
            Surface(
                modifier = Modifier.fillMaxSize(),
                color = MaterialTheme.colorScheme.background,
            ) {
                Box(contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(strokeWidth = 2.dp)
                }
            }
        }

        is AuthState.Unauthenticated -> {
            LaunchedEffect(Unit) {
                needsPostLoginReset = true
            }
            LoginScreen(
                statusHint = auth.notice,
                onVerifyAndCompleteLogin = { mainViewModel.completeWebViewLogin() },
            )
        }

        AuthState.Authenticated -> {
            LaunchedEffect(needsPostLoginReset) {
                if (needsPostLoginReset) {
                    needsPostLoginReset = false
                    runCatching {
                        navController.navigate(AppRoutes.TODAY) {
                            popUpTo(navController.graph.findStartDestination().id) {
                                inclusive = false
                            }
                            launchSingleTop = true
                        }
                    }
                }
            }
            val navBackStackEntry by navController.currentBackStackEntryAsState()
            val currentRoute = navBackStackEntry?.destination?.route

            val tabs = remember {
                listOf(
                    BottomNavTab(AppRoutes.TODAY, "今日", Icons.Rounded.Home),
                    BottomNavTab(AppRoutes.SCHEDULE, "课表", MinimalIcons.ScheduleGrid),
                    BottomNavTab(AppRoutes.GRADES, "成绩", MinimalIcons.GraduationCap),
                    BottomNavTab(AppRoutes.WIFI, "校园网", MinimalIcons.Wifi),
                    BottomNavTab(AppRoutes.PROFILE, "我的", Icons.Rounded.Person),
                )
            }

            fun navigateTab(route: String) {
                navController.navigate(route) {
                    popUpTo(navController.graph.findStartDestination().id) {
                        saveState = true
                    }
                    launchSingleTop = true
                    restoreState = true
                }
            }

            Scaffold(
                containerColor = MaterialTheme.colorScheme.background,
                bottomBar = {
                    if (currentRoute in AppRoutes.topLevelRoutes) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(1.dp)
                                    .background(UstbThemeExtras.colors.hairline),
                            )
                            NavigationBar(
                                containerColor = MaterialTheme.colorScheme.surface,
                                tonalElevation = 0.dp,
                            ) {
                                tabs.forEach { tab ->
                                    val selected = currentRoute == tab.route
                                    NavigationBarItem(
                                        selected = selected,
                                        onClick = { navigateTab(tab.route) },
                                        icon = {
                                            Icon(
                                                imageVector = tab.icon,
                                                contentDescription = tab.label,
                                                modifier = Modifier.size(22.dp),
                                            )
                                        },
                                        label = {
                                            Text(
                                                text = tab.label,
                                                style = MaterialTheme.typography.labelSmall,
                                            )
                                        },
                                        colors = NavigationBarItemDefaults.colors(
                                            selectedIconColor = MaterialTheme.colorScheme.primary,
                                            selectedTextColor = MaterialTheme.colorScheme.primary,
                                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                                            unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                            unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                        ),
                                    )
                                }
                            }
                        }
                    }
                },
            ) { innerPadding ->
                val activeTerm = uiState.selectedScheduleTerm
                    .ifBlank { uiState.context?.teachingTermCode.orEmpty() }
                val studentId = uiState.profile?.studentId.orEmpty()
                val roleCode = uiState.profile?.roleCode ?: "01"

                NavHost(
                    navController = navController,
                    startDestination = AppRoutes.TODAY,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding),
                ) {
                    composable(AppRoutes.TODAY) {
                        TodayScreen(
                            uiState = uiState,
                            onRefresh = mainViewModel::refreshAll,
                            onOpenSchedule = { navigateTab(AppRoutes.SCHEDULE) },
                            onOpenGrades = { navigateTab(AppRoutes.GRADES) },
                            onOpenExams = { navController.navigate(AppRoutes.EXAMS) },
                            onOpenNotices = { navController.navigate(AppRoutes.NOTICES) },
                            onOpenCalendar = { navController.navigate(AppRoutes.CALENDAR) },
                            onOpenProgress = { navController.navigate(AppRoutes.PROGRESS) },
                            onOpenCourseSelection = { navController.navigate(AppRoutes.SELECTION) },
                        )
                    }

                    composable(AppRoutes.SCHEDULE) {
                        ScheduleScreen(
                            uiState = uiState,
                            onSelectWeek = mainViewModel::selectWeek,
                            onJumpCurrentWeek = mainViewModel::jumpToCurrentWeek,
                            onSelectTerm = mainViewModel::selectScheduleTerm,
                            onRefresh = mainViewModel::refreshAll,
                        )
                    }

                    composable(AppRoutes.GRADES) {
                        GradesScreen(
                            uiState = uiState,
                            onRefresh = mainViewModel::refreshAll,
                            onSelectGrade = mainViewModel::openGradeComponents,
                            onDismissGradeDetail = mainViewModel::dismissGradeComponents,
                        )
                    }

                    composable(AppRoutes.WIFI) { entry ->
                        val wifiViewModel: WifiViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = WifiViewModel.factory(container),
                        )
                        val wifiState by wifiViewModel.uiState.collectAsStateWithLifecycle()
                        WifiScreen(
                            uiState = wifiState,
                            onRefresh = wifiViewModel::refresh,
                            onOpenLogin = wifiViewModel::openLogin,
                            onDismissLogin = wifiViewModel::dismissLogin,
                            onLoginCompleted = wifiViewModel::onWebViewLoginComplete,
                            onUnbindDevice = wifiViewModel::unbindDevice,
                            onLogoutWifi = wifiViewModel::logoutWifi,
                        )
                    }

                    composable(AppRoutes.PROFILE) {
                        ProfileScreen(
                            uiState = uiState,
                            appearance = appearance,
                            onSetThemeMode = mainViewModel::setThemeMode,
                            onSetDynamicColor = mainViewModel::setDynamicColor,
                            onOpenExams = { navController.navigate(AppRoutes.EXAMS) },
                            onOpenNotices = { navController.navigate(AppRoutes.NOTICES) },
                            onOpenCalendar = { navController.navigate(AppRoutes.CALENDAR) },
                            onOpenProgress = { navController.navigate(AppRoutes.PROGRESS) },
                            onOpenCourseSelection = { navController.navigate(AppRoutes.SELECTION) },
                            onClearCache = mainViewModel::clearLocalCache,
                            onLogout = mainViewModel::logout,
                        )
                    }

                    composable(AppRoutes.EXAMS) { entry ->
                        val detailViewModel: AcademicDetailViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = AcademicDetailViewModel.factory(container),
                        )
                        val detailState by detailViewModel.uiState.collectAsStateWithLifecycle()
                        LaunchedEffect(detailState.sessionExpired) {
                            if (detailState.sessionExpired) {
                                detailViewModel.acknowledgeSessionExpired()
                                mainViewModel.handleSessionExpiredExternally()
                            }
                        }
                        ExamsScreen(
                            termCode = activeTerm,
                            cachedExams = uiState.exams,
                            detailState = detailState,
                            onLoad = detailViewModel::loadExams,
                            onBack = { navController.popBackStack() },
                        )
                    }

                    composable(AppRoutes.NOTICES) { entry ->
                        val detailViewModel: AcademicDetailViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = AcademicDetailViewModel.factory(container),
                        )
                        val detailState by detailViewModel.uiState.collectAsStateWithLifecycle()
                        LaunchedEffect(detailState.sessionExpired) {
                            if (detailState.sessionExpired) {
                                detailViewModel.acknowledgeSessionExpired()
                                mainViewModel.handleSessionExpiredExternally()
                            }
                        }
                        NoticesScreen(
                            detailState = detailState,
                            onLoad = detailViewModel::loadNotices,
                            onBack = { navController.popBackStack() },
                        )
                    }

                    composable(AppRoutes.CALENDAR) { entry ->
                        val detailViewModel: AcademicDetailViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = AcademicDetailViewModel.factory(container),
                        )
                        val detailState by detailViewModel.uiState.collectAsStateWithLifecycle()
                        LaunchedEffect(detailState.sessionExpired) {
                            if (detailState.sessionExpired) {
                                detailViewModel.acknowledgeSessionExpired()
                                mainViewModel.handleSessionExpiredExternally()
                            }
                        }
                        CalendarScreen(
                            termCode = activeTerm,
                            roleCode = roleCode,
                            detailState = detailState,
                            onLoadMonth = detailViewModel::loadCalendarMonth,
                            onBack = { navController.popBackStack() },
                        )
                    }

                    composable(AppRoutes.PROGRESS) { entry ->
                        val detailViewModel: AcademicDetailViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = AcademicDetailViewModel.factory(container),
                        )
                        val detailState by detailViewModel.uiState.collectAsStateWithLifecycle()
                        LaunchedEffect(detailState.sessionExpired) {
                            if (detailState.sessionExpired) {
                                detailViewModel.acknowledgeSessionExpired()
                                mainViewModel.handleSessionExpiredExternally()
                            }
                        }
                        ProgressScreen(
                            studentId = studentId,
                            termCode = activeTerm.takeIf { it.isNotBlank() },
                            detailState = detailState,
                            onLoad = detailViewModel::loadProgress,
                            onBack = { navController.popBackStack() },
                        )
                    }

                    composable(AppRoutes.SELECTION) { entry ->
                        val selectionViewModel: CourseSelectionViewModel = viewModel(
                            viewModelStoreOwner = entry,
                            factory = CourseSelectionViewModel.factory(container),
                        )
                        val selectionState by selectionViewModel.uiState.collectAsStateWithLifecycle()
                        LaunchedEffect(selectionState.sessionExpired) {
                            if (selectionState.sessionExpired) {
                                selectionViewModel.acknowledgeSessionExpired()
                                mainViewModel.handleSessionExpiredExternally()
                            }
                        }
                        CourseSelectionScreen(
                            uiState = selectionState,
                            onLoadContext = selectionViewModel::loadContext,
                            onSelectMethod = selectionViewModel::selectMethod,
                            onKeywordChange = selectionViewModel::updateKeyword,
                            onSelectCategory = selectionViewModel::updateCategory,
                            onPreflight = selectionViewModel::runPreflight,
                            onSelectCourse = selectionViewModel::selectCourse,
                            onAddToCart = selectionViewModel::addToCart,
                            onDropCourse = selectionViewModel::dropCourse,
                            onRemoveFromCart = selectionViewModel::removeFromCart,
                            onSubmitCart = selectionViewModel::submitCart,
                            onBack = { navController.popBackStack() },
                        )
                    }
                }
            }
        }
    }
}
