package com.xichun.ustbmanager.core.designsystem

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class AppThemeMode(val label: String) {
    SYSTEM("跟随系统"),
    LIGHT("浅色"),
    DARK("深色"),
}

@Immutable
data class AppAppearance(
    val themeMode: AppThemeMode = AppThemeMode.SYSTEM,
    val dynamicColor: Boolean = false,
)

@Immutable
data class CourseTone(
    val container: Color,
    val accent: Color,
    val content: Color,
    val secondary: Color,
)

@Immutable
data class ExtendedColors(
    val isDark: Boolean,
    val hairline: Color,
    val subtleText: Color,
    val positive: Color,
    val positiveContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val courseTones: List<CourseTone>,
)

private val LightColors: ColorScheme = lightColorScheme(
    primary = Color(0xFF1D4ED8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFEFF6FF),
    onPrimaryContainer = Color(0xFF1E3A8A),
    secondary = Color(0xFF475569),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFEEF2F6),
    onSecondaryContainer = Color(0xFF1E293B),
    tertiary = Color(0xFF0F766E),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFECFEFF),
    onTertiaryContainer = Color(0xFF115E59),
    background = Color(0xFFF6F7F9),
    onBackground = Color(0xFF111827),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF111827),
    surfaceVariant = Color(0xFFF0F2F5),
    onSurfaceVariant = Color(0xFF64748B),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFFFFFFF),
    surfaceContainer = Color(0xFFF3F5F8),
    surfaceContainerHigh = Color(0xFFEAEEF4),
    surfaceContainerHighest = Color(0xFFE2E8F0),
    outline = Color(0xFFCBD5E1),
    outlineVariant = Color(0xFFE6EBF2),
    error = Color(0xFFDC2626),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFEF2F2),
    onErrorContainer = Color(0xFF991B1B),
)

private val DarkColors: ColorScheme = darkColorScheme(
    primary = Color(0xFF60A5FA),
    onPrimary = Color(0xFF0A192F),
    primaryContainer = Color(0xFF172554),
    onPrimaryContainer = Color(0xFFDBEAFE),
    secondary = Color(0xFF94A3B8),
    onSecondary = Color(0xFF0F172A),
    secondaryContainer = Color(0xFF1E293B),
    onSecondaryContainer = Color(0xFFE2E8F0),
    tertiary = Color(0xFF2DD4BF),
    onTertiary = Color(0xFF042F2E),
    tertiaryContainer = Color(0xFF0F2E2B),
    onTertiaryContainer = Color(0xFFCCFBF1),
    background = Color(0xFF0C0F14),
    onBackground = Color(0xFFF1F5F9),
    surface = Color(0xFF141921),
    onSurface = Color(0xFFF1F5F9),
    surfaceVariant = Color(0xFF1C232E),
    onSurfaceVariant = Color(0xFF94A3B8),
    surfaceContainerLowest = Color(0xFF0F131A),
    surfaceContainerLow = Color(0xFF141921),
    surfaceContainer = Color(0xFF19202B),
    surfaceContainerHigh = Color(0xFF202937),
    surfaceContainerHighest = Color(0xFF283344),
    outline = Color(0xFF334155),
    outlineVariant = Color(0xFF222B38),
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
    errorContainer = Color(0xFF3B1519),
    onErrorContainer = Color(0xFFFECACA),
)

private val LightExtendedColors = ExtendedColors(
    isDark = false,
    hairline = Color(0xFFE6EBF2),
    subtleText = Color(0xFF94A3B8),
    positive = Color(0xFF0F766E),
    positiveContainer = Color(0xFFECFDF5),
    warning = Color(0xFFB45309),
    warningContainer = Color(0xFFFFFBEB),
    courseTones = listOf(
        CourseTone(Color(0xFFEFF6FF), Color(0xFF3B82F6), Color(0xFF1E3A8A), Color(0xFF3B5998)),
        CourseTone(Color(0xFFECFDF5), Color(0xFF10B981), Color(0xFF065F46), Color(0xFF2C7A62)),
        CourseTone(Color(0xFFFFF7ED), Color(0xFFF97316), Color(0xFF9A3412), Color(0xFFB45309)),
        CourseTone(Color(0xFFF5F3FF), Color(0xFF8B5CF6), Color(0xFF5B21B6), Color(0xFF6D28D9)),
        CourseTone(Color(0xFFF0F9FF), Color(0xFF0EA5E9), Color(0xFF075985), Color(0xFF0369A1)),
        CourseTone(Color(0xFFFDF2F8), Color(0xFFEC4899), Color(0xFF9D174D), Color(0xFFBE185D)),
        CourseTone(Color(0xFFFEFCE8), Color(0xFFEAB308), Color(0xFF854D0E), Color(0xFFA16207)),
        CourseTone(Color(0xFFF1F5F9), Color(0xFF64748B), Color(0xFF1E293B), Color(0xFF475569)),
    ),
)

private val DarkExtendedColors = ExtendedColors(
    isDark = true,
    hairline = Color(0xFF222B38),
    subtleText = Color(0xFF64748B),
    positive = Color(0xFF34D399),
    positiveContainer = Color(0xFF0D2B24),
    warning = Color(0xFFFBBF24),
    warningContainer = Color(0xFF2F230D),
    courseTones = listOf(
        CourseTone(Color(0xFF16243D), Color(0xFF60A5FA), Color(0xFFDBEAFE), Color(0xFF93C5FD)),
        CourseTone(Color(0xFF102A24), Color(0xFF34D399), Color(0xFFD1FAE5), Color(0xFF6EE7B7)),
        CourseTone(Color(0xFF2E1E12), Color(0xFFFB923C), Color(0xFFFFEDD5), Color(0xFFFDBA74)),
        CourseTone(Color(0xFF221A3B), Color(0xFFA78BFA), Color(0xFFEDE9FE), Color(0xFFC4B5FD)),
        CourseTone(Color(0xFF112638), Color(0xFF38BDF8), Color(0xFFE0F2FE), Color(0xFF7DD3FC)),
        CourseTone(Color(0xFF331829), Color(0xFFF472B6), Color(0xFFFCE7F3), Color(0xFFF9A8D4)),
        CourseTone(Color(0xFF2B2511), Color(0xFFFACC15), Color(0xFFFEF9C3), Color(0xFFFDE047)),
        CourseTone(Color(0xFF1E2633), Color(0xFF94A3B8), Color(0xFFE2E8F0), Color(0xFFCBD5E1)),
    ),
)

val LocalExtendedColors = staticCompositionLocalOf { LightExtendedColors }

val AppTypography = Typography(
    headlineLarge = TextStyle(
        fontSize = 28.sp,
        lineHeight = 34.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.4).sp,
    ),
    headlineMedium = TextStyle(
        fontSize = 22.sp,
        lineHeight = 28.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.2).sp,
    ),
    headlineSmall = TextStyle(
        fontSize = 19.sp,
        lineHeight = 25.sp,
        fontWeight = FontWeight.SemiBold,
    ),
    titleLarge = TextStyle(
        fontSize = 18.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.SemiBold,
    ),
    titleMedium = TextStyle(
        fontSize = 15.sp,
        lineHeight = 21.sp,
        fontWeight = FontWeight.SemiBold,
    ),
    titleSmall = TextStyle(
        fontSize = 13.sp,
        lineHeight = 18.sp,
        fontWeight = FontWeight.Medium,
    ),
    bodyLarge = TextStyle(
        fontSize = 15.sp,
        lineHeight = 22.sp,
        fontWeight = FontWeight.Normal,
    ),
    bodyMedium = TextStyle(
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.Normal,
    ),
    bodySmall = TextStyle(
        fontSize = 12.sp,
        lineHeight = 17.sp,
        fontWeight = FontWeight.Normal,
    ),
    labelLarge = TextStyle(
        fontSize = 14.sp,
        lineHeight = 18.sp,
        fontWeight = FontWeight.Medium,
    ),
    labelMedium = TextStyle(
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.Medium,
    ),
    labelSmall = TextStyle(
        fontSize = 11.sp,
        lineHeight = 14.sp,
        fontWeight = FontWeight.Medium,
    ),
)

val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

@Composable
fun UstbTheme(
    appearance: AppAppearance = AppAppearance(),
    content: @Composable () -> Unit,
) {
    val darkTheme = when (appearance.themeMode) {
        AppThemeMode.SYSTEM -> isSystemInDarkTheme()
        AppThemeMode.LIGHT -> false
        AppThemeMode.DARK -> true
    }

    val context = LocalContext.current
    val colorScheme = when {
        appearance.dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColors
        else -> LightColors
    }

    val extended = if (darkTheme) DarkExtendedColors else LightExtendedColors

    CompositionLocalProvider(LocalExtendedColors provides extended) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = AppTypography,
            shapes = AppShapes,
            content = content,
        )
    }
}

object UstbThemeExtras {
    val colors: ExtendedColors
        @Composable get() = LocalExtendedColors.current

    fun TextStyle.tabular(): TextStyle = copy(fontFeatureSettings = "tnum")

    @Composable
    fun courseToneFor(key: String): CourseTone {
        val palette = LocalExtendedColors.current.courseTones
        val idx = (key.hashCode() and 0x7fffffff) % palette.size
        return palette[idx]
    }
}
