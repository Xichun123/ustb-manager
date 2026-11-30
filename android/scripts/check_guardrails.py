#!/usr/bin/env python3
"""Automated architecture, safety, and regression guardrails for the USTB Android client.

Runs as Gradle task `:app:checkAndroidGuardrails` (hooked into `check` and `testDebugUnitTest`).
Every violation prints `file:line`, rule ID, reason, and the exact recommended replacement.

Line-level exemption format (must appear on the violating line or immediately preceding line):
    // guardrail-allow(RULE_ID): reason=<why> expires=YYYY-MM-DD owner=<who>
    <!-- guardrail-allow(RULE_ID): reason=<why> expires=YYYY-MM-DD owner=<who> -->
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import date
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

ANDROID_NS = "{http://schemas.android.com/apk/res/android}"

EXEMPTION_DETECT_RE = re.compile(r"guardrail-allow\s*\(")
EXEMPTION_VALID_RE = re.compile(
    r"guardrail-allow\(\s*([A-Z0-9_]+)\s*\)\s*:\s*"
    r"reason=(.+?)\s+expires=(\d{4}-\d{2}-\d{2})\s+owner=([^\s*>-]+)"
)

WEBVIEW_BOUNDARY_SUFFIXES = (
    "feature/auth/LoginScreen.kt",
    "feature/wifi/WifiScreen.kt",
    "core/security/WebViewCookieBridge.kt",
)

COOKIE_MANAGER_RE = re.compile(
    r"\bandroid\.webkit\.(?:CookieManager|WebView)\b|\bCookieManager\b|\bWebView\s*\("
)
SYNC_EVICT_RE = re.compile(r"\bconnectionPool\s*\.\s*evictAll\s*\(")
INTERNAL_VERSION_RE = re.compile(r"(?<![A-Za-z0-9_/.-])[vV]\d+(?:\.\d+)*(?![A-Za-z0-9_])")
HEAVY_DEPS_RE = re.compile(
    r"material-icons-extended|com\.google\.dagger:hilt|hilt-android|"
    r"com\.squareup\.retrofit2:retrofit|io\.coil-kt|com\.github\.bumptech\.glide"
)
LIVE_SCHOOL_HOST_RE = re.compile(
    r"(?:baseUrl\s*=|\.url\s*\()\s*\"[^\"]*(?:(?:byyt|sso|elib|e)\.ustb\.edu\.cn|202\.204\.48\.)"
)
SELECTION_WRITE_RE = re.compile(r'"(/Xsxk/(?:addGouwuche|tuike|delGouwuche))"')


@dataclass
class Violation:
    rule_id: str
    rel_path: str
    line: int
    reason: str
    fix: str


def strip_kotlin_comments(raw_lines: list[str]) -> list[str]:
    """Return comment-free Kotlin lines preserving exact 1-based line indices."""
    out: list[str] = []
    in_block_comment = False
    in_triple_string = False

    for line in raw_lines:
        buf: list[str] = []
        i = 0
        n = len(line)
        in_string = False

        while i < n:
            if in_block_comment:
                if line[i : i + 2] == "*/":
                    in_block_comment = False
                    i += 2
                else:
                    i += 1
                continue

            if in_triple_string:
                if line[i : i + 3] == '"""':
                    buf.append('"""')
                    in_triple_string = False
                    i += 3
                else:
                    buf.append(line[i])
                    i += 1
                continue

            if in_string:
                ch = line[i]
                buf.append(ch)
                if ch == "\\" and i + 1 < n:
                    buf.append(line[i + 1])
                    i += 2
                    continue
                if ch == '"':
                    in_string = False
                i += 1
                continue

            if line[i : i + 3] == '"""':
                buf.append('"""')
                in_triple_string = True
                i += 3
                continue

            if line[i] == '"':
                buf.append('"')
                in_string = True
                i += 1
                continue

            if line[i : i + 2] == "//":
                break

            if line[i : i + 2] == "/*":
                in_block_comment = True
                i += 2
                continue

            buf.append(line[i])
            i += 1

        out.append("".join(buf))
    return out


def extract_kotlin_string_literals(code_line: str) -> list[str]:
    """Extract double-quoted string literal contents from a comment-stripped Kotlin line."""
    literals: list[str] = []
    i = 0
    n = len(code_line)
    while i < n:
        if code_line[i] == '"':
            if code_line[i : i + 3] == '"""':
                i += 3
                continue
            start = i + 1
            i += 1
            chars: list[str] = []
            while i < n:
                ch = code_line[i]
                if ch == "\\" and i + 1 < n:
                    chars.append(code_line[i + 1])
                    i += 2
                    continue
                if ch == '"':
                    i += 1
                    break
                chars.append(ch)
                i += 1
            literals.append("".join(chars))
            continue
        i += 1
    return literals


def parse_exemptions(
    raw_lines: list[str],
    rel_path: str,
    today: date,
    violations: list[Violation],
) -> dict[int, set[str]]:
    """Collect valid line-level exemptions and emit violations for malformed or expired ones."""
    allowed_by_line: dict[int, set[str]] = {}
    for idx, line in enumerate(raw_lines, start=1):
        if not EXEMPTION_DETECT_RE.search(line):
            continue
        match = EXEMPTION_VALID_RE.search(line)
        if not match:
            violations.append(
                Violation(
                    rule_id="INVALID_GUARDRAIL_EXEMPTION",
                    rel_path=rel_path,
                    line=idx,
                    reason="例外豁免标记缺少必需字段（reason、expires 或 owner）。",
                    fix="请按格式写明行级豁免：// guardrail-allow(RULE_ID): reason=<原因> expires=YYYY-MM-DD owner=<确认人>",
                )
            )
            continue
        rule_id, reason, expires_str, owner = match.groups()
        try:
            expires_date = date.fromisoformat(expires_str)
        except ValueError:
            violations.append(
                Violation(
                    rule_id="INVALID_GUARDRAIL_EXEMPTION",
                    rel_path=rel_path,
                    line=idx,
                    reason=f"豁免失效日期 '{expires_str}' 不是合法的 YYYY-MM-DD 日期。",
                    fix="请修正 expires=YYYY-MM-DD 为合法日期，或直接消除违规代码并删除该豁免标记。",
                )
            )
            continue
        if not reason.strip() or not owner.strip():
            violations.append(
                Violation(
                    rule_id="INVALID_GUARDRAIL_EXEMPTION",
                    rel_path=rel_path,
                    line=idx,
                    reason="豁免标记的 reason 或 owner 为空。",
                    fix="请填写具体 reason 与 owner，或直接修复违规代码。",
                )
            )
            continue
        if expires_date < today:
            violations.append(
                Violation(
                    rule_id="INVALID_GUARDRAIL_EXEMPTION",
                    rel_path=rel_path,
                    line=idx,
                    reason=f"针对 {rule_id} 的豁免已于 {expires_str} 过期（owner={owner}）。",
                    fix="请消除该处违规并删除过期豁免，或经人工复核后更新新的合理失效日期。",
                )
            )
            continue
        allowed_by_line.setdefault(idx, set()).add(rule_id)
        allowed_by_line.setdefault(idx + 1, set()).add(rule_id)
    return allowed_by_line


def is_exempt(exemptions: dict[int, set[str]], line: int, rule_id: str) -> bool:
    return rule_id in exemptions.get(line, set())


def find_line_containing(lines: list[str], needle: str, default: int = 1) -> int:
    for idx, line in enumerate(lines, start=1):
        if needle in line:
            return idx
    return default


def check_cookie_manager_and_evict(
    root: Path,
    today: date,
    violations: list[Violation],
) -> None:
    main_java = root / "app/src/main/java"
    if not main_java.exists():
        return

    for path in sorted(main_java.rglob("*.kt")):
        rel_path = path.relative_to(root).as_posix()
        raw_lines = path.read_text(encoding="utf-8").splitlines()
        exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
        code_lines = strip_kotlin_comments(raw_lines)

        in_webview_boundary = any(rel_path.endswith(suffix) for suffix in WEBVIEW_BOUNDARY_SUFFIXES)
        in_trim_policy = rel_path.endswith("core/network/MemoryTrimPolicy.kt")

        for idx, code in enumerate(code_lines, start=1):
            if not in_webview_boundary and COOKIE_MANAGER_RE.search(code):
                if not is_exempt(exemptions, idx, "NO_COOKIE_MANAGER_OUTSIDE_WEBVIEW_BOUNDARY"):
                    violations.append(
                        Violation(
                            rule_id="NO_COOKIE_MANAGER_OUTSIDE_WEBVIEW_BOUNDARY",
                            rel_path=rel_path,
                            line=idx,
                            reason="在 WebView 登录边界之外触碰了 android.webkit.CookieManager 或 WebView，会导致冷启动或常规请求提前拉起完整 Chromium 引擎。",
                            fix="请改用 core/security/SessionStore.kt 的 SecureSessionStore 读写本地加密会话；若确需从系统 WebView 桥接 Cookie，请统一通过 core/security/WebViewCookieBridge.kt 实现。",
                        )
                    )

            if not in_trim_policy and SYNC_EVICT_RE.search(code):
                if not is_exempt(exemptions, idx, "NO_SYNC_CONNECTION_POOL_EVICT"):
                    violations.append(
                        Violation(
                            rule_id="NO_SYNC_CONNECTION_POOL_EVICT",
                            rel_path=rel_path,
                            line=idx,
                            reason="直接调用 connectionPool.evictAll() 会在调用线程同步关闭 TLS 套接字，在主线程/onTrimMemory 下会触发 NetworkOnMainThreadException 导致后台进程被系统强杀。",
                            fix="请改用 core/network/MemoryTrimPolicy.kt 的 MemoryTrimPolicy.evictConnectionsAsync(client) 或 AppContainer.trimMemory(evictConnections = true)。",
                        )
                    )


def check_manifest(root: Path, today: date, violations: list[Violation]) -> None:
    manifest_path = root / "app/src/main/AndroidManifest.xml"
    if not manifest_path.exists():
        violations.append(
            Violation(
                rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                rel_path="app/src/main/AndroidManifest.xml",
                line=1,
                reason="未找到 AndroidManifest.xml。",
                fix="请确认 android/app/src/main/AndroidManifest.xml 存在且完整。",
            )
        )
        return

    rel_path = manifest_path.relative_to(root).as_posix()
    raw_text = manifest_path.read_text(encoding="utf-8")
    raw_lines = raw_text.splitlines()
    exemptions = parse_exemptions(raw_lines, rel_path, today, violations)

    try:
        tree = ET.fromstring(raw_text)
    except ET.ParseError as exc:
        violations.append(
            Violation(
                rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                rel_path=rel_path,
                line=1,
                reason=f"AndroidManifest.xml 解析失败：{exc}",
                fix="请修复 AndroidManifest.xml 的 XML 语法错误。",
            )
        )
        return

    app_elem = tree.find("application")
    app_line = find_line_containing(raw_lines, "<application")
    if app_elem is None:
        violations.append(
            Violation(
                rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                rel_path=rel_path,
                line=1,
                reason="AndroidManifest.xml 缺少 <application> 节点。",
                fix="请在 AndroidManifest.xml 中声明 <application> 并关闭明文流量与系统备份。",
            )
        )
        return

    if app_elem.attrib.get(f"{ANDROID_NS}usesCleartextTraffic") != "false":
        line = find_line_containing(raw_lines, "usesCleartextTraffic", default=app_line)
        if not is_exempt(exemptions, line, "MANIFEST_LAUNCH_MODE_AND_SECURITY"):
            violations.append(
                Violation(
                    rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                    rel_path=rel_path,
                    line=line,
                    reason="<application> 未显式设置 android:usesCleartextTraffic=\"false\"。",
                    fix="请在 app/src/main/AndroidManifest.xml 的 <application> 标签上设置 android:usesCleartextTraffic=\"false\"。",
                )
            )

    if app_elem.attrib.get(f"{ANDROID_NS}allowBackup") != "false":
        line = find_line_containing(raw_lines, "allowBackup", default=app_line)
        if not is_exempt(exemptions, line, "MANIFEST_LAUNCH_MODE_AND_SECURITY"):
            violations.append(
                Violation(
                    rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                    rel_path=rel_path,
                    line=line,
                    reason="<application> 未显式设置 android:allowBackup=\"false\"，可能导致本地数据被云备份泄露。",
                    fix="请在 app/src/main/AndroidManifest.xml 的 <application> 标签上设置 android:allowBackup=\"false\"。",
                )
            )

    main_activity = None
    for act in app_elem.findall("activity"):
        name = act.attrib.get(f"{ANDROID_NS}name", "")
        if name in (".MainActivity", "com.xichun.ustbmanager.MainActivity"):
            main_activity = act
            break

    act_line = find_line_containing(raw_lines, ".MainActivity", default=app_line)
    if main_activity is None or main_activity.attrib.get(f"{ANDROID_NS}launchMode") != "singleTop":
        if not is_exempt(exemptions, act_line, "MANIFEST_LAUNCH_MODE_AND_SECURITY"):
            violations.append(
                Violation(
                    rule_id="MANIFEST_LAUNCH_MODE_AND_SECURITY",
                    rel_path=rel_path,
                    line=act_line,
                    reason=".MainActivity 未声明 android:launchMode=\"singleTop\"，从桌面或启动器重进时可能叠加重复页面。",
                    fix="请在 app/src/main/AndroidManifest.xml 的 .MainActivity 标签中添加 android:launchMode=\"singleTop\"。",
                )
            )


def check_nav_controller_hoisting(root: Path, today: date, violations: list[Violation]) -> None:
    main_activity = root / "app/src/main/java/com/xichun/ustbmanager/MainActivity.kt"
    if not main_activity.exists():
        return

    rel_path = main_activity.relative_to(root).as_posix()
    raw_lines = main_activity.read_text(encoding="utf-8").splitlines()
    exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
    code_lines = strip_kotlin_comments(raw_lines)

    nav_line: int | None = None
    auth_branch_line: int | None = None

    for idx, code in enumerate(code_lines, start=1):
        if nav_line is None and "rememberNavController(" in code:
            nav_line = idx
        if auth_branch_line is None and (
            re.search(r"\bwhen\s*\([^)]*authState", code)
            or "AuthState.Authenticated" in code
        ):
            auth_branch_line = idx

    if nav_line is None:
        violations.append(
            Violation(
                rule_id="NAV_CONTROLLER_HOISTED_ABOVE_AUTH",
                rel_path=rel_path,
                line=1,
                reason="MainActivity.kt 中未找到 rememberNavController()。",
                fix="请在 MainActivity.kt 的 UstbManagerRoot 顶部、登录态分支之前调用 val navController = rememberNavController()。",
            )
        )
        return

    if auth_branch_line is not None and nav_line >= auth_branch_line:
        if not is_exempt(exemptions, nav_line, "NAV_CONTROLLER_HOISTED_ABOVE_AUTH"):
            violations.append(
                Violation(
                    rule_id="NAV_CONTROLLER_HOISTED_ABOVE_AUTH",
                    rel_path=rel_path,
                    line=nav_line,
                    reason="rememberNavController() 位于登录态分支（when authState / AuthState.Authenticated）内部，页面重建首帧为 Checking 时会丢失保存的导航返回栈。",
                    fix="请将 val navController = rememberNavController() 提升到 MainActivity.kt 的 UstbManagerRoot 顶部、登录态分支之前。",
                )
            )


def check_no_internal_version_in_ui(root: Path, today: date, violations: list[Violation]) -> None:
    ui_targets: list[Path] = []
    feature_dir = root / "app/src/main/java/com/xichun/ustbmanager/feature"
    if feature_dir.exists():
        ui_targets.extend(sorted(feature_dir.rglob("*.kt")))
    main_act = root / "app/src/main/java/com/xichun/ustbmanager/MainActivity.kt"
    if main_act.exists():
        ui_targets.append(main_act)

    for path in ui_targets:
        rel_path = path.relative_to(root).as_posix()
        raw_lines = path.read_text(encoding="utf-8").splitlines()
        exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
        code_lines = strip_kotlin_comments(raw_lines)

        for idx, code in enumerate(code_lines, start=1):
            for lit in extract_kotlin_string_literals(code):
                match = INTERNAL_VERSION_RE.search(lit)
                if match and not is_exempt(exemptions, idx, "NO_INTERNAL_VERSION_IN_UI"):
                    violations.append(
                        Violation(
                            rule_id="NO_INTERNAL_VERSION_IN_UI",
                            rel_path=rel_path,
                            line=idx,
                            reason=f"界面文案字符串中出现内部版本号标识 '{match.group(0)}'。",
                            fix="根据项目规范，前端与客户端界面禁止展示内部版本号（如 v1/v2），请改为平实的功能说明文案。",
                        )
                    )
                    break

    res_dir = root / "app/src/main/res"
    if res_dir.exists():
        for xml_path in sorted(res_dir.glob("values*/strings.xml")):
            rel_path = xml_path.relative_to(root).as_posix()
            raw_lines = xml_path.read_text(encoding="utf-8").splitlines()
            exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
            for idx, line in enumerate(raw_lines, start=1):
                m_str = re.search(r"<string\b[^>]*>(.*?)</string>", line)
                if not m_str:
                    continue
                match = INTERNAL_VERSION_RE.search(m_str.group(1))
                if match and not is_exempt(exemptions, idx, "NO_INTERNAL_VERSION_IN_UI"):
                    violations.append(
                        Violation(
                            rule_id="NO_INTERNAL_VERSION_IN_UI",
                            rel_path=rel_path,
                            line=idx,
                            reason=f"字符串资源中出现内部版本号标识 '{match.group(0)}'。",
                            fix="请从 strings.xml 移除内部版本号字样。",
                        )
                    )


def check_no_heavy_deps(root: Path, today: date, violations: list[Violation]) -> None:
    targets = [
        root / "gradle/libs.versions.toml",
        root / "app/build.gradle.kts",
    ]
    for path in targets:
        if not path.exists():
            continue
        rel_path = path.relative_to(root).as_posix()
        raw_lines = path.read_text(encoding="utf-8").splitlines()
        exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
        for idx, line in enumerate(raw_lines, start=1):
            stripped = line.strip()
            if stripped.startswith("#") or stripped.startswith("//"):
                continue
            match = HEAVY_DEPS_RE.search(line)
            if match and not is_exempt(exemptions, idx, "NO_HEAVY_DEPS"):
                violations.append(
                    Violation(
                        rule_id="NO_HEAVY_DEPS",
                        rel_path=rel_path,
                        line=idx,
                        reason=f"检测到重型依赖 '{match.group(0)}'，将显著膨胀 APK 体积与冷启动开销。",
                        fix="请继续使用 core/designsystem/MinimalIcons.kt 自定义轻量矢量图标、现有 OkHttp 与 AppContainer 手动依赖容器。",
                    )
                )


def check_selection_write_safety(root: Path, today: date, violations: list[Violation]) -> None:
    main_java = root / "app/src/main/java"
    if not main_java.exists():
        return

    for path in sorted(main_java.rglob("*.kt")):
        rel_path = path.relative_to(root).as_posix()
        raw_lines = path.read_text(encoding="utf-8").splitlines()
        exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
        code_lines = strip_kotlin_comments(raw_lines)

        is_selection_repo = rel_path.endswith("data/course/CourseSelectionRepository.kt")

        # Track enclosing function start lines for CourseSelectionRepository.kt
        func_starts: list[int] = [
            idx for idx, code in enumerate(code_lines, start=1)
            if re.match(r"^\s*(?:private\s+|internal\s+)?suspend\s+fun\s+\w+", code)
        ]

        for idx, code in enumerate(code_lines, start=1):
            match = SELECTION_WRITE_RE.search(code)
            if not match:
                continue
            endpoint = match.group(1)

            if not is_selection_repo:
                if not is_exempt(exemptions, idx, "SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY"):
                    violations.append(
                        Violation(
                            rule_id="SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY",
                            rel_path=rel_path,
                            line=idx,
                            reason=f"选课写接口 '{endpoint}' 不得散落在 CourseSelectionRepository.kt 之外。",
                            fix="请统一通过 data/course/CourseSelectionRepository.kt 的 selectCourse / addToCart / dropCourse / removeFromCart 发起选课写操作。",
                        )
                    )
                continue

            # Find enclosing suspend fun range [fn_start, idx]
            fn_start = 1
            for start_line in func_starts:
                if start_line <= idx:
                    fn_start = start_line
                else:
                    break

            # Inspect call window for retryOnTransient = false
            call_window = "\n".join(code_lines[max(0, idx - 3) : min(len(code_lines), idx + 14)])
            if "retryOnTransient = false" not in call_window:
                if not is_exempt(exemptions, idx, "SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY"):
                    violations.append(
                        Violation(
                            rule_id="SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY",
                            rel_path=rel_path,
                            line=idx,
                            reason=f"选课写接口 '{endpoint}' 未显式设置 retryOnTransient = false，可能触发重复写入。",
                            fix="请在该 client.postForm(...) 调用中显式传入 retryOnTransient = false。",
                        )
                    )

            if endpoint == "/Xsxk/addGouwuche":
                preceding_body = "\n".join(code_lines[fn_start - 1 : idx - 1])
                if "preflight(" not in preceding_body or "preflightResult.allowed" not in preceding_body:
                    if not is_exempt(exemptions, idx, "SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY"):
                        violations.append(
                            Violation(
                                rule_id="SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY",
                                rel_path=rel_path,
                                line=idx,
                                reason="调用 /Xsxk/addGouwuche 前未先调用 preflight(...) 并校验 preflightResult.allowed。",
                                fix="请先调用 preflight(term, methodCode, course.actionId) 并在 !preflightResult.allowed 时立即中止，严格遵守 1/-9/-1 预检语义。",
                            )
                        )


def check_no_live_school_network_in_tests(
    root: Path,
    today: date,
    violations: list[Violation],
) -> None:
    test_dir = root / "app/src/test"
    if not test_dir.exists():
        return

    for path in sorted(test_dir.rglob("*.kt")):
        rel_path = path.relative_to(root).as_posix()
        raw_lines = path.read_text(encoding="utf-8").splitlines()
        exemptions = parse_exemptions(raw_lines, rel_path, today, violations)
        code_lines = strip_kotlin_comments(raw_lines)

        for idx, code in enumerate(code_lines, start=1):
            if LIVE_SCHOOL_HOST_RE.search(code):
                if not is_exempt(exemptions, idx, "NO_LIVE_SCHOOL_NETWORK_IN_TESTS"):
                    violations.append(
                        Violation(
                            rule_id="NO_LIVE_SCHOOL_NETWORK_IN_TESTS",
                            rel_path=rel_path,
                            line=idx,
                            reason="单元测试中将真实学校域名作为请求目标（baseUrl 或 Request.url），违反严禁测试直连真实学校红线。",
                            fix="请改用 MockWebServer 并将 server.url(\"/\").toString() 显式传入 baseUrl。",
                        )
                    )

            client_match = re.search(r"\b(ByytClient|WifiClient)\s*\(", code)
            if client_match:
                # Collect balanced parentheses call snippet across following lines
                snippet_lines = code_lines[idx - 1 : min(len(code_lines), idx + 10)]
                joined = "\n".join(snippet_lines)
                start_pos = client_match.end() - 1
                depth = 0
                end_pos = len(joined)
                for pos in range(start_pos, len(joined)):
                    if joined[pos] == "(":
                        depth += 1
                    elif joined[pos] == ")":
                        depth -= 1
                        if depth == 0:
                            end_pos = pos + 1
                            break
                call_expr = joined[start_pos:end_pos]
                if "baseUrl" not in call_expr:
                    if not is_exempt(exemptions, idx, "NO_LIVE_SCHOOL_NETWORK_IN_TESTS"):
                        violations.append(
                            Violation(
                                rule_id="NO_LIVE_SCHOOL_NETWORK_IN_TESTS",
                                rel_path=rel_path,
                                line=idx,
                                reason=f"单元测试中构造 {client_match.group(1)} 时未显式指定 baseUrl，会回落到真实学校域名。",
                                fix=f"请在 {client_match.group(1)}(...) 中显式传入 baseUrl = server.url(\"/\").toString()。",
                            )
                        )


def run_checks(root: Path, today: date | None = None) -> list[Violation]:
    effective_today = today or date.today()
    violations: list[Violation] = []
    check_cookie_manager_and_evict(root, effective_today, violations)
    check_manifest(root, effective_today, violations)
    check_nav_controller_hoisting(root, effective_today, violations)
    check_no_internal_version_in_ui(root, effective_today, violations)
    check_no_heavy_deps(root, effective_today, violations)
    check_selection_write_safety(root, effective_today, violations)
    check_no_live_school_network_in_tests(root, effective_today, violations)
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check Android architecture and safety guardrails.")
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Path to the android/ project root directory.",
    )
    parser.add_argument(
        "--today",
        type=str,
        default=None,
        help="Override current date (YYYY-MM-DD) for deterministic exemption expiry testing.",
    )
    args = parser.parse_args(argv)
    today = date.fromisoformat(args.today) if args.today else date.today()
    root = args.root.resolve()

    violations = run_checks(root, today=today)
    if violations:
        print(f"Android Guardrails FAILED ({len(violations)} violation(s)) in {root}:", file=sys.stderr)
        for v in violations:
            print(f"  [{v.rule_id}] {v.rel_path}:{v.line}", file=sys.stderr)
            print(f"    原因: {v.reason}", file=sys.stderr)
            print(f"    修复: {v.fix}", file=sys.stderr)
        return 1

    print(f"Android Guardrails PASSED (8 rule groups checked, 0 violations) in {root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
