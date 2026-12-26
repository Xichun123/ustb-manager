#!/usr/bin/env python3
"""Repository-wide architecture, security, and redline guardrails for ustb-manager."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Violation:
    def __init__(self, rule: str, path: Path, line: int, message: str) -> None:
        self.rule = rule
        try:
            self.path = path.relative_to(ROOT)
        except ValueError:
            self.path = path
        self.line = line
        self.message = message

    def __str__(self) -> str:
        return f"[{self.rule}] {self.path}:{self.line} - {self.message}"


LIVE_SCHOOL_URL_RE = re.compile(
    r"https?://(?P<userinfo>[^/\s\"'`]+@)?(?P<host>(?:[a-zA-Z0-9-]+\.)*ustb\.edu\.cn|202\.204\.48\.66)(?::(?P<port>\d+))?",
    re.I,
)
GO_FUNC_DEF_RE = re.compile(r"^func\s+(?:\([^)]*\)\s+)?(?P<name>[A-Za-z_][A-Za-z0-9_]*)\s*\(")
NETWORK_CALL_RE = re.compile(
    r"\b(?:http\.(?:Get|Post|Head|Do|NewRequest|NewRequestWithContext)|NewClient|FetchDashboard|StartLoginChallenge|FetchPortalStatus|UnbindMAC)\b"
)


def _strip_go_comments(code: str) -> str:
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    return re.sub(r"//[^\n]*", "", code)


def _extract_go_func_body(text: str, signature_prefix: str) -> tuple[str | None, int]:
    idx = text.find(signature_prefix)
    if idx < 0:
        return None, 1
    line = text[:idx].count("\n") + 1
    next_func = re.search(r"\nfunc\s+", text[idx + len(signature_prefix) :])
    if next_func:
        end = idx + len(signature_prefix) + next_func.start()
    else:
        end = len(text)
    return text[idx:end], line


def _split_go_functions(text: str) -> dict[int, tuple[str, str]]:
    """Map 1-based line number -> (enclosing_func_name, enclosing_func_body)."""
    lines = text.splitlines()
    starts: list[tuple[int, str]] = []
    for i, line in enumerate(lines, 1):
        m = GO_FUNC_DEF_RE.match(line)
        if m:
            starts.append((i, m.group("name")))
    mapping: dict[int, tuple[str, str]] = {}
    for pos, (start_line, name) in enumerate(starts):
        end_line = starts[pos + 1][0] - 1 if pos + 1 < len(starts) else len(lines)
        body = "\n".join(lines[start_line - 1 : end_line])
        for ln in range(start_line, end_line + 1):
            mapping[ln] = (name, body)
    return mapping


def _is_ignored_dir(path: Path) -> bool:
    ignored = {".git", "node_modules", ".e2e", ".mygo", "build", "dist"}
    return any(part in ignored for part in path.relative_to(ROOT).parts)


# 1. Tests and E2E must never connect to live USTB domains or campus gateway IP.
def check_no_live_school_network_in_tests() -> list[Violation]:
    violations: list[Violation] = []
    candidates: list[Path] = []
    for pattern in ("**/*_test.go", "web/src/**/*.test.ts", "web/src/**/*.test.tsx"):
        for path in ROOT.glob(pattern):
            if path.is_file() and not _is_ignored_dir(path):
                candidates.append(path)
    e2e_dir = ROOT / "e2e"
    if e2e_dir.exists():
        for path in e2e_dir.rglob("*"):
            if (
                path.is_file()
                and not _is_ignored_dir(path)
                and path.suffix in {".ts", ".tsx", ".js", ".mjs", ".cjs"}
            ):
                candidates.append(path)

    for path in sorted(set(candidates)):
        text = path.read_text(encoding="utf-8", errors="ignore")
        func_map = _split_go_functions(text) if path.suffix == ".go" else {}
        for idx, line in enumerate(text.splitlines(), 1):
            stripped = line.lstrip()
            if stripped.startswith(("//", "/*", "*", "#")):
                continue
            if "httptest.NewServer" in line or "http.Redirect(" in line or "url.Parse(" in line:
                continue
            for m in LIVE_SCHOOL_URL_RE.finditer(line):
                host = m.group("host").lower()
                userinfo = m.group("userinfo")
                port = m.group("port")

                if path.suffix == ".go":
                    fn_name, fn_body = func_map.get(idx, ("", ""))
                    # Pure string URL-conversion vector test with zero network calls.
                    if fn_name == "TestWebVPNConverter" and not NETWORK_CALL_RE.search(_strip_go_comments(fn_body)):
                        continue
                    # Negative URL validation inputs rejected before any network dial.
                    if userinfo or (port is not None and port not in {"80", "443"}):
                        continue
                    # Synthetic SSRF test hostname with mocked DNS lookup in enclosing test.
                    if host == "mock-internal.ustb.edu.cn" and "noticeLookupIP" in fn_body:
                        continue

                violations.append(
                    Violation(
                        "NO_LIVE_SCHOOL_NETWORK_IN_TESTS",
                        path,
                        idx,
                        f"Test/E2E references live school URL ({host}); use isolated local mock server instead.",
                    )
                )
    return violations


# 2. UI and formal frontend must never display internal version identifiers or server goVersion.
def check_no_internal_version_in_ui() -> list[Violation]:
    violations: list[Violation] = []
    bad_re = re.compile(
        r"\bv\d+\.\d+(?:\.\d+)?\b|versionName|buildVersion|internalVersion|\bgoVersion\b",
        re.I,
    )
    targets: list[Path] = []
    web_src = ROOT / "web" / "src"
    if web_src.exists():
        for path in web_src.rglob("*"):
            if path.suffix not in {".ts", ".tsx"} or path.name == "mygo.ts" or ".test." in path.name:
                continue
            targets.append(path)
    index_html = ROOT / "web" / "index.html"
    if index_html.exists():
        targets.append(index_html)

    for path in sorted(targets):
        for idx, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if bad_re.search(line):
                violations.append(
                    Violation(
                        "NO_INTERNAL_VERSION_IN_UI",
                        path,
                        idx,
                        "UI must not display internal version identifiers or Go runtime version.",
                    )
                )
    return violations


# 3. Disallow heavy UI frameworks and legacy utility bloat in web/package.json.
def check_no_heavy_ui_deps() -> list[Violation]:
    violations: list[Violation] = []
    pkg_path = ROOT / "web" / "package.json"
    if not pkg_path.exists():
        return violations
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    banned = {
        "antd",
        "@ant-design/icons",
        "@mui/material",
        "@chakra-ui/react",
        "element-plus",
        "moment",
        "lodash",
        "axios",
    }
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


# 4. Repository-wide ban on MCP / AI assistant dependencies.
def check_no_mcp_or_ai_assistant() -> list[Violation]:
    violations: list[Violation] = []
    mcp_token_re = re.compile(r"(?:^|[-/@_.\s\"'])(?:modelcontextprotocol|mcp)(?:$|[-/@_.\s\"'])", re.I)
    banned_js_ai = {
        "openai",
        "@anthropic-ai/sdk",
        "@google/genai",
        "@google/generative-ai",
        "langchain",
        "@langchain/core",
    }

    go_mod = ROOT / "go.mod"
    if go_mod.exists():
        for idx, line in enumerate(go_mod.read_text(encoding="utf-8").splitlines(), 1):
            if mcp_token_re.search(line):
                violations.append(
                    Violation(
                        "NO_MCP_OR_AI_ASSISTANT",
                        go_mod,
                        idx,
                        "This project must not integrate AI assistant / MCP packages.",
                    )
                )

    for rel in ("web/package.json", "e2e/package.json"):
        pkg_path = ROOT / rel
        if not pkg_path.exists():
            continue
        pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
        for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
            for dep in pkg.get(section, {}):
                if dep.lower() in banned_js_ai or mcp_token_re.search(dep):
                    violations.append(
                        Violation(
                            "NO_MCP_OR_AI_ASSISTANT",
                            pkg_path,
                            1,
                            f"Disallowed AI/MCP dependency '{dep}' in {section}.",
                        )
                    )
    return violations


# 5. Enforce mandatory preflight + zero auto-retry on course selection and WiFi write operations.
def check_write_safety_preflight_and_no_retry() -> list[Violation]:
    violations: list[Violation] = []
    sel_path = ROOT / "core" / "byyt" / "selection_write.go"
    if not sel_path.exists():
        return [Violation("WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY", sel_path, 1, "selection_write.go missing")]
    text = sel_path.read_text(encoding="utf-8")

    for fn in (
        "func (c *Client) SelectCourse(",
        "func (c *Client) AddToCart(",
        "func (c *Client) SubmitCart(",
    ):
        body, line = _extract_go_func_body(text, fn)
        if body is None:
            violations.append(Violation("WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY", sel_path, 1, f"Missing {fn}"))
            continue
        code = _strip_go_comments(body)
        pf_pos = code.find("PreflightCourse(")
        write_pos = code.find("doJSON(")
        if pf_pos < 0:
            violations.append(
                Violation(
                    "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                    sel_path,
                    line,
                    f"{fn} must call PreflightCourse before submitting a write.",
                )
            )
        elif write_pos >= 0 and pf_pos > write_pos:
            violations.append(
                Violation(
                    "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                    sel_path,
                    line,
                    f"{fn} must invoke PreflightCourse before doJSON write submission.",
                )
            )

    write_paths = ("/Xsxk/addGouwuche", "/Xsxk/tuike", "/Xsxk/delGouwuche", "/Xsxk/addXuanke", "/Xsxk/cxmtctPd")
    # All selection writes must live in the single audited write file.
    for other in sorted((ROOT / "core" / "byyt").glob("*.go")):
        if other == sel_path or other.name.endswith("_test.go"):
            continue
        other_code = _strip_go_comments(other.read_text(encoding="utf-8"))
        for wp in write_paths:
            if f'"{wp}"' in other_code:
                violations.append(
                    Violation(
                        "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                        other,
                        1,
                        f"Selection write endpoint {wp} must only be called from {sel_path.name}.",
                    )
                )
    lines = text.splitlines()
    for idx, line in enumerate(lines, 1):
        stripped = line.lstrip()
        if stripped.startswith("//"):
            continue
        for wp in write_paths:
            if f'"{wp}"' in line:
                window = "\n".join(lines[idx - 1 : idx + 16])
                if "retryAttempts: 1" not in window:
                    violations.append(
                        Violation(
                            "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                            sel_path,
                            idx,
                            f"Write/preflight endpoint {wp} must explicitly enforce retryAttempts: 1.",
                        )
                    )

    # Campus WiFi MAC unbind must validate CSRF + response payload and remain single-shot (zero retry loop).
    wifi_dir = ROOT / "core" / "wifi"
    unbind_found = False
    fetch_text_found = False
    for path in sorted(wifi_dir.glob("*.go")):
        if path.name.endswith("_test.go"):
            continue
        wtext = path.read_text(encoding="utf-8")
        body, line = _extract_go_func_body(wtext, "func (c *Client) UnbindMAC(")
        if body is not None:
            unbind_found = True
            code = _strip_go_comments(body)
            required_tokens = (
                '"/Self/service/myMac"',
                "extractCSRFToken(",
                '"/Self/service/unbindmac"',
                '"ajaxCsrfToken"',
                "validateUnbindResponse(",
            )
            for tok in required_tokens:
                if tok not in code:
                    violations.append(
                        Violation(
                            "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                            path,
                            line,
                            f"UnbindMAC must enforce CSRF and response verification (missing {tok}).",
                        )
                    )
            if re.search(r"\bfor\b|\bretry\b", code, re.I):
                violations.append(
                    Violation(
                        "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                        path,
                        line,
                        "UnbindMAC must be strictly single-shot with no retry loop.",
                    )
                )

        ft_body, ft_line = _extract_go_func_body(wtext, "func (c *Client) fetchText(")
        if ft_body is not None:
            fetch_text_found = True
            ft_code = _strip_go_comments(ft_body)
            if re.search(r"\bfor\b", ft_code):
                violations.append(
                    Violation(
                        "WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY",
                        path,
                        ft_line,
                        "wifi fetchText must not embed retry loops (UnbindMAC relies on single-shot semantics).",
                    )
                )

    if not unbind_found:
        violations.append(
            Violation("WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY", wifi_dir, 1, "Missing UnbindMAC implementation.")
        )
    if not fetch_text_found:
        violations.append(
            Violation("WRITE_SAFETY_PREFLIGHT_AND_NO_RETRY", wifi_dir, 1, "Missing wifi fetchText implementation.")
        )
    return violations


# 6. Ban floating "latest" / "*" dependency versions and keep mygo-runtime synced with go.mod.
def check_dependency_version_hygiene() -> list[Violation]:
    violations: list[Violation] = []
    floating = {"latest", "*", "next", ""}

    web_mygo_ver: str | None = None
    for rel in ("web/package.json", "e2e/package.json"):
        pkg_path = ROOT / rel
        if not pkg_path.exists():
            continue
        pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
        for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
            for dep, raw_ver in pkg.get(section, {}).items():
                ver = str(raw_ver).strip()
                if ver.lower() in floating:
                    violations.append(
                        Violation(
                            "DEPENDENCY_VERSION_HYGIENE",
                            pkg_path,
                            1,
                            f"Floating version '{ver}' is forbidden for '{dep}' in {section}.",
                        )
                    )
                if rel == "web/package.json" and dep == "mygo-runtime":
                    web_mygo_ver = ver

    go_mod = ROOT / "go.mod"
    go_mygo_ver: str | None = None
    if go_mod.exists():
        m = re.search(
            r"^\s*(?:require\s+)?github\.com/egoist/mygo\s+v([^\s]+)",
            go_mod.read_text(encoding="utf-8"),
            re.M,
        )
        if m:
            go_mygo_ver = m.group(1).strip()

    if not go_mygo_ver:
        violations.append(
            Violation("DEPENDENCY_VERSION_HYGIENE", go_mod, 1, "Could not resolve github.com/egoist/mygo version.")
        )
    elif not web_mygo_ver:
        violations.append(
            Violation(
                "DEPENDENCY_VERSION_HYGIENE",
                ROOT / "web" / "package.json",
                1,
                "Missing mygo-runtime dependency in web/package.json.",
            )
        )
    elif web_mygo_ver != go_mygo_ver:
        violations.append(
            Violation(
                "DEPENDENCY_VERSION_HYGIENE",
                ROOT / "web" / "package.json",
                1,
                f"mygo-runtime ({web_mygo_ver}) must be pinned to exact go.mod mygo version ({go_mygo_ver}).",
            )
        )
    return violations


# 7. Enforce web server security invariants in cmd/web/.
def check_web_server_security_invariants() -> list[Violation]:
    violations: list[Violation] = []
    web_cmd_dir = ROOT / "cmd" / "web"
    if not web_cmd_dir.exists():
        return [Violation("WEB_SERVER_SECURITY_INVARIANTS", web_cmd_dir, 1, "cmd/web directory missing")]

    go_files = [p for p in sorted(web_cmd_dir.glob("*.go")) if not p.name.endswith("_test.go")]
    combined = ""
    wildcard_cors_re = re.compile(
        r'Access-Control-Allow-Origin["\']?\s*,\s*["\']\*["\']|Access-Control-Allow-Origin:\s*\*',
        re.I,
    )

    for path in go_files:
        raw = path.read_text(encoding="utf-8")
        combined += "\n" + raw
        for idx, line in enumerate(raw.splitlines(), 1):
            stripped = line.lstrip()
            if stripped.startswith("//"):
                continue
            if wildcard_cors_re.search(line):
                violations.append(
                    Violation(
                        "WEB_SERVER_SECURITY_INVARIANTS",
                        path,
                        idx,
                        "Wildcard Access-Control-Allow-Origin: * is forbidden on cmd/web.",
                    )
                )

    main_go = web_cmd_dir / "main.go"
    main_code = _strip_go_comments(main_go.read_text(encoding="utf-8")) if main_go.exists() else ""
    if not (
        '"USTB_SESSION_KEY"' in main_code
        and "storage.ParseKey(" in main_code
        and "log.Fatalf(" in main_code
    ):
        violations.append(
            Violation(
                "WEB_SERVER_SECURITY_INVARIANTS",
                main_go,
                1,
                "cmd/web/main.go must validate USTB_SESSION_KEY via storage.ParseKey and refuse startup on error.",
            )
        )

    stripped_all = _strip_go_comments(combined)
    if "http.NewCrossOriginProtection()" not in stripped_all:
        violations.append(
            Violation(
                "WEB_SERVER_SECURITY_INVARIANTS",
                web_cmd_dir,
                1,
                "cmd/web must enable Go standard library http.NewCrossOriginProtection() CSRF protection.",
            )
        )

    if '"Content-Security-Policy"' not in stripped_all:
        violations.append(
            Violation(
                "WEB_SERVER_SECURITY_INVARIANTS",
                web_cmd_dir,
                1,
                "cmd/web must set a Content-Security-Policy response header.",
            )
        )
    else:
        csp_match = re.search(r'script-src\s+([^;"`\n]+)', stripped_all)
        if not csp_match:
            violations.append(
                Violation(
                    "WEB_SERVER_SECURITY_INVARIANTS",
                    web_cmd_dir,
                    1,
                    "cmd/web Content-Security-Policy must explicitly define script-src.",
                )
            )
        else:
            script_src = csp_match.group(1)
            if "'unsafe-inline'" in script_src or "'unsafe-eval'" in script_src:
                violations.append(
                    Violation(
                        "WEB_SERVER_SECURITY_INVARIANTS",
                        web_cmd_dir,
                        1,
                        f"cmd/web CSP script-src must not allow unsafe-inline or unsafe-eval (got: {script_src.strip()}).",
                    )
                )
    return violations


# 8. Scan tracked files for accidental private keys, keystores, or real credentials.
def _tracked_files() -> list[Path]:
    try:
        proc = subprocess.run(
            ["git", "ls-files", "-z"],
            cwd=ROOT,
            check=True,
            capture_output=True,
        )
        entries = [p for p in proc.stdout.decode("utf-8", errors="ignore").split("\0") if p]
        return [ROOT / p for p in entries if (ROOT / p).is_file()]
    except Exception:
        return [p for p in ROOT.rglob("*") if p.is_file() and not _is_ignored_dir(p)]


def check_no_secrets_or_private_keys() -> list[Violation]:
    violations: list[Violation] = []
    forbidden_suffixes = {".jks", ".keystore", ".p12", ".pfx", ".pem", ".key"}
    forbidden_names = {".env", ".env.local", ".master.key"}
    skip_content_suffixes = {
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".ico",
        ".gif",
        ".svg",
        ".woff",
        ".woff2",
        ".ttf",
        ".pdf",
        ".zip",
        ".gz",
        ".sum",
    }
    skip_content_names = {"package-lock.json", "go.sum"}

    pem_re = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")
    session_key_re = re.compile(r"USTB_SESSION_KEY=[A-Za-z0-9_+/=-]{16,}")
    jwt_re = re.compile(r"eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}")
    self_path = Path(__file__).resolve()

    for path in _tracked_files():
        if path.suffix.lower() in forbidden_suffixes or path.name in forbidden_names:
            violations.append(
                Violation(
                    "NO_SECRETS_OR_PRIVATE_KEYS",
                    path,
                    1,
                    f"Tracked sensitive key/secret file '{path.name}' is forbidden in repository.",
                )
            )
            continue

        if path.resolve() == self_path:
            continue
        if path.suffix.lower() in skip_content_suffixes or path.name in skip_content_names:
            continue

        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue

        for idx, line in enumerate(text.splitlines(), 1):
            if pem_re.search(line):
                violations.append(
                    Violation(
                        "NO_SECRETS_OR_PRIVATE_KEYS",
                        path,
                        idx,
                        "PEM private key block must never be committed to repository.",
                    )
                )
            if session_key_re.search(line):
                violations.append(
                    Violation(
                        "NO_SECRETS_OR_PRIVATE_KEYS",
                        path,
                        idx,
                        "Hardcoded USTB_SESSION_KEY value must never be committed.",
                    )
                )
            if jwt_re.search(line):
                violations.append(
                    Violation(
                        "NO_SECRETS_OR_PRIVATE_KEYS",
                        path,
                        idx,
                        "Real-looking JWT credential token must never be committed.",
                    )
                )
    return violations


# 9. Grades page experience redline: never reintroduce total GPA or overall major rank.
def check_grades_view_redline() -> list[Violation]:
    violations: list[Violation] = []
    banned_re = re.compile(r"\bGPA\b|绩点|专业排名|教务暂未公布", re.I)
    grades_dir = ROOT / "web" / "src" / "pages" / "grades"
    targets = [
        ROOT / "web" / "src" / "pages" / "GradesPage.tsx",
        ROOT / "web" / "src" / "lib" / "grades.ts",
    ]
    if grades_dir.is_dir():
        targets += sorted(p for p in grades_dir.rglob("*") if p.suffix in {".ts", ".tsx"})
    else:
        targets.append(grades_dir)
    for path in targets:
        if not path.exists():
            violations.append(
                Violation("GRADES_VIEW_REDLINE", path, 1, f"Expected grades file missing: {path.name}")
            )
            continue
        for idx, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            m = banned_re.search(line)
            if m:
                violations.append(
                    Violation(
                        "GRADES_VIEW_REDLINE",
                        path,
                        idx,
                        f"Grades view must not surface hidden summary term '{m.group(0)}'.",
                    )
                )
    return violations


def main() -> int:
    checks = [
        check_no_live_school_network_in_tests,
        check_no_internal_version_in_ui,
        check_no_heavy_ui_deps,
        check_no_mcp_or_ai_assistant,
        check_write_safety_preflight_and_no_retry,
        check_dependency_version_hygiene,
        check_web_server_security_invariants,
        check_no_secrets_or_private_keys,
        check_grades_view_redline,
    ]
    all_violations: list[Violation] = []
    for fn in checks:
        all_violations.extend(fn())

    if all_violations:
        for v in all_violations:
            print(v, file=sys.stderr)
        print(f"Guardrails FAILED ({len(all_violations)} violation(s)).", file=sys.stderr)
        return 1

    print(f"All guardrails passed ({len(checks)} checks, 0 violations).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
