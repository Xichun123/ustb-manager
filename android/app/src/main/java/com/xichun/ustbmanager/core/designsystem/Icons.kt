package com.xichun.ustbmanager.core.designsystem

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

/**
 * Crisp 24dp minimalist outline icons authored directly as lightweight vector paths
 * to keep APK size minimal while maintaining a clean visual language.
 */
object MinimalIcons {
    private val stroke = SolidColor(Color.Black)

    val Wifi: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalWifi",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(3.5f, 9.5f)
                curveTo(8.2f, 5.2f, 15.8f, 5.2f, 20.5f, 9.5f)
            }
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(6.8f, 13.0f)
                curveTo(9.7f, 10.3f, 14.3f, 10.3f, 17.2f, 13.0f)
            }
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(10.0f, 16.4f)
                curveTo(11.1f, 15.4f, 12.9f, 15.4f, 14.0f, 16.4f)
            }
            path(fill = stroke, pathFillType = PathFillType.NonZero) {
                moveTo(12f, 19.8f)
                arcTo(1.2f, 1.2f, 0f, true, true, 12.01f, 19.8f)
                close()
            }
        }.build()
    }

    val ScheduleGrid: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalScheduleGrid",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(5f, 4f)
                horizontalLineTo(19f)
                arcTo(2f, 2f, 0f, false, true, 21f, 6f)
                verticalLineTo(18f)
                arcTo(2f, 2f, 0f, false, true, 19f, 20f)
                horizontalLineTo(5f)
                arcTo(2f, 2f, 0f, false, true, 3f, 18f)
                verticalLineTo(6f)
                arcTo(2f, 2f, 0f, false, true, 5f, 4f)
                close()
                moveTo(3f, 9.5f)
                horizontalLineTo(21f)
                moveTo(9f, 9.5f)
                verticalLineTo(20f)
                moveTo(15f, 9.5f)
                verticalLineTo(20f)
            }
        }.build()
    }

    val GraduationCap: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalGraduationCap",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(12f, 4.5f)
                lineTo(2.5f, 9.2f)
                lineTo(12f, 14f)
                lineTo(21.5f, 9.2f)
                close()
                moveTo(6f, 11.2f)
                verticalLineTo(16.2f)
                curveTo(6f, 17.8f, 8.7f, 19.2f, 12f, 19.2f)
                curveTo(15.3f, 19.2f, 18f, 17.8f, 18f, 16.2f)
                verticalLineTo(11.2f)
                moveTo(21.5f, 9.2f)
                verticalLineTo(15f)
            }
        }.build()
    }

    val ExamPaper: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalExamPaper",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(7f, 3.5f)
                horizontalLineTo(14.5f)
                lineTo(19f, 8f)
                verticalLineTo(19f)
                arcTo(1.5f, 1.5f, 0f, false, true, 17.5f, 20.5f)
                horizontalLineTo(7f)
                arcTo(1.5f, 1.5f, 0f, false, true, 5.5f, 19f)
                verticalLineTo(5f)
                arcTo(1.5f, 1.5f, 0f, false, true, 7f, 3.5f)
                close()
                moveTo(14.5f, 3.5f)
                verticalLineTo(8f)
                horizontalLineTo(19f)
                moveTo(8.5f, 12f)
                horizontalLineTo(15.5f)
                moveTo(8.5f, 16f)
                horizontalLineTo(13f)
            }
        }.build()
    }

    val CourseSelect: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalCourseSelect",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(4f, 6.5f)
                horizontalLineTo(13.5f)
                moveTo(4f, 12f)
                horizontalLineTo(11f)
                moveTo(4f, 17.5f)
                horizontalLineTo(13.5f)
                moveTo(15.5f, 12f)
                horizontalLineTo(20.5f)
                moveTo(18f, 9.5f)
                verticalLineTo(14.5f)
            }
        }.build()
    }

    val ProgressRing: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalProgressRing",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(12f, 3.5f)
                arcTo(8.5f, 8.5f, 0f, true, true, 5.2f, 17.1f)
                moveTo(9f, 12.2f)
                lineTo(11.2f, 14.4f)
                lineTo(15.5f, 9.8f)
            }
        }.build()
    }

    val CalendarMonth: ImageVector by lazy {
        ImageVector.Builder(
            name = "MinimalCalendarMonth",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                stroke = stroke,
                strokeLineWidth = 1.8f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                moveTo(5f, 5.5f)
                horizontalLineTo(19f)
                arcTo(1.5f, 1.5f, 0f, false, true, 20.5f, 7f)
                verticalLineTo(18.5f)
                arcTo(1.5f, 1.5f, 0f, false, true, 19f, 20f)
                horizontalLineTo(5f)
                arcTo(1.5f, 1.5f, 0f, false, true, 3.5f, 18.5f)
                verticalLineTo(7f)
                arcTo(1.5f, 1.5f, 0f, false, true, 5f, 5.5f)
                close()
                moveTo(8f, 3.5f)
                verticalLineTo(7f)
                moveTo(16f, 3.5f)
                verticalLineTo(7f)
                moveTo(3.5f, 10f)
                horizontalLineTo(20.5f)
            }
        }.build()
    }
}
