#!/usr/bin/env python3
"""Repository-wide architecture, security, and redline guardrails for ustb-manager."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Violation:
    def __init__(self, rule: str, path: Path, line: int, message: str) -> None:
        self.rule = rule
        self.path = path.relative_to(ROOT)
        self.line = line
        self.message = message

    def __str__(self) -> str:
        return f"[{self.rule}] {self.path}:{self.line} - {self.message}"


def check_no_live_school_network_in_tests() -> list[Violation]:
    violations: list[Violation] = []
    domains = ("byyt.ustb.edu.cn", "sso.ustb.edu.cn", "sis.ustb.edu.cn", "zifuwu.ustb.edu.cn")
    for pattern in ("**/*_test.go", "web/src/**/*.test.ts", "web/src/**/*.test.tsx"):
        for path in ROOT.glob(pattern):
            if path.name == "wifi_test.go":
                # wifi_test.go tests pure URL string conversion without performing network calls
                continue
            text = path.read_text(encoding="utf-8")
            for idx, line in enumerate(text.splitlines(), 1):
                if "httptest.NewServer" in line or "http.Redirect(" in line:
                    continue
                for d in domains:
                    if f"https://{d}" in line or f"http://{d}" in line:
                        violations.append(
                            Violation(
                                "NO_LIVE_SCHOOL_NETWORK_IN_TESTS",
                                path,
                                idx,
                                f"Test references live school URL ({d}); use httptest mock server instead.",
                            )
                        )
    return violations


def check_no_internal_version_in_ui() -> list[Violation]:
    violations: list[Violation] = []
    bad_re = re.compile(r"\bv\d+\.\d+(?:\.\d+)?\b|versionName|buildVersion|internalVersion", re.I)
    for path in (ROOT / "web" / "src").rglob("*"):
        if path.suffix not in {".ts", ".tsx"} or path.name == "mygo.ts" or ".test." in path.name:
            continue
        for idx, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if bad_re.search(line):
                violations.append(
                    Violation(
                        "NO_INTERNAL_VERSION_IN_UI",
                        path,
                        idx,
                        "UI must not display internal version identifiers.",
                    )
                )
    return violations


def check_no_heavy_ui_deps() -> list[Violation]:
    violations: list[Violation] = []
    pkg_path = ROOT / "web" / "package.json"
    if not pkg_path.exists():
        return violations
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    banned = {"antd", "@ant-design/icons", "moment", "lodash", "axios"}
    for section in ("dependencies", "devDependencies"):
        for dep in pkg.get(section, {}):
            if dep in banned:
                violations.append(
                    Violation(
                        "NO_HEAVY_UI_DEPS",
                        pkg_path,
                        1,
                        f"Disallowed heavy dependency '{dep}' in {section}.",
                    )
                )
    return violations


def check_no_mcp_or_ai_assistant() -> list[Violation]:
    violations: list[Violation] = []
    go_mod = ROOT / "go.mod"
    if go_mod.exists():
        for idx, line in enumerate(go_mod.read_text(encoding="utf-8").splitlines(), 1):
            if "modelcontextprotocol" in line.lower() or "mcp" in line.lower():
                violations.append(
                    Violation(
                        "NO_MCP_OR_AI_ASSISTANT",
                        go_mod,
                        idx,
                        "This project must not integrate AI assistant / MCP packages.",
                    )
                )
    return violations


def check_selection_write_safety() -> list[Violation]:
    violations: list[Violation] = []
    sel_path = ROOT / "core" / "byyt" / "selection.go"
    if not sel_path.exists():
        return [Violation("SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY", sel_path, 1, "selection.go missing")]
    text = sel_path.read_text(encoding="utf-8")

    for fn in ("func (c *Client) SelectCourse", "func (c *Client) AddToCart"):
        start = text.find(fn)
        if start < 0:
            violations.append(Violation("SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY", sel_path, 1, f"Missing {fn}"))
            continue
        snippet = text[start : start + 1200]
        if "PreflightCourse(" not in snippet:
            line = text[:start].count("\n") + 1
            violations.append(
                Violation(
                    "SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY",
                    sel_path,
                    line,
                    f"{fn} must call PreflightCourse before submitting a write.",
                )
            )

    write_paths = ("/Xsxk/addGouwuche", "/Xsxk/tuike", "/Xsxk/delGouwuche", "/Xsxk/addXuanke", "/Xsxk/cxmtctPd")
    lines = text.splitlines()
    for idx, line in enumerate(lines, 1):
        stripped = line.lstrip()
        if stripped.startswith("//"):
            continue
        for wp in write_paths:
            if f'"{wp}"' in line:
                window = "\n".join(lines[idx - 1 : idx + 12])
                if "retryAttempts: 1" not in window:
                    violations.append(
                        Violation(
                            "SELECTION_WRITE_PREFLIGHT_AND_NO_RETRY",
                            sel_path,
                            idx,
                            f"Write/preflight endpoint {wp} must explicitly enforce retryAttempts: 1.",
                        )
                    )
    return violations


def main() -> int:
    checks = [
        check_no_live_school_network_in_tests,
        check_no_internal_version_in_ui,
        check_no_heavy_ui_deps,
        check_no_mcp_or_ai_assistant,
        check_selection_write_safety,
    ]
    all_violations: list[Violation] = []
    for fn in checks:
        all_violations.extend(fn())

    if all_violations:
        for v in all_violations:
            print(v, file=sys.stderr)
        print(f"Guardrails FAILED ({len(all_violations)} violation(s)).", file=sys.stderr)
        return 1

    print("All guardrails passed (5 checks, 0 violations).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
