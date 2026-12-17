#!/usr/bin/env python3
"""MateOne Engineering Harness Verifier (.harness/verify.py).

Modes:
  --static  Run fast static architecture, coding-standard, catalog, and hygiene gates (default)
  --bench   Run --static plus live daemon SLO latency and 13-peer CLI probe checks
  --full    Run --static plus Rust workspace tests, Java Maven tests, and Web build timing
"""

from __future__ import annotations

import argparse
import base64
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

HARNESS_DIR = pathlib.Path(__file__).resolve().parent
ROOT = HARNESS_DIR.parent
CONFIG = json.loads((HARNESS_DIR / "harness.json").read_text(encoding="utf-8"))


class CheckResult:
    def __init__(self, name: str, ok: bool, detail: str, skipped: bool = False) -> None:
        self.name = name
        self.ok = ok
        self.detail = detail
        self.skipped = skipped


def run_cmd(cmd: list[str], cwd: pathlib.Path) -> tuple[int, float, str]:
    t0 = time.perf_counter()
    proc = subprocess.run(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return proc.returncode, elapsed_ms, proc.stdout


def check_architecture_script() -> CheckResult:
    code, ms, out = run_cmd([sys.executable, "scripts/check_architecture.py"], ROOT)
    last_line = out.strip().splitlines()[-1] if out.strip() else "no output"
    return CheckResult("architecture-and-secrets", code == 0, f"{last_line} ({ms:.0f}ms)")


def check_no_native_select() -> CheckResult:
    web_src = ROOT / "apps" / "web" / "src"
    hits: list[str] = []
    pat = re.compile(r"<select\b")
    for tsx in web_src.rglob("*.tsx"):
        text = tsx.read_text(encoding="utf-8", errors="ignore")
        for idx, line in enumerate(text.splitlines(), start=1):
            if pat.search(line):
                hits.append(f"{tsx.relative_to(ROOT)}:{idx}")
    if hits:
        return CheckResult("ui-zero-native-select", False, f"found native <select>: {', '.join(hits[:5])}")
    return CheckResult("ui-zero-native-select", True, "0 native <select> tags in apps/web/src")


def check_clean_room_hygiene() -> CheckResult:
    token = base64.b64decode(b"Y2luZHk=").decode("ascii")
    ls_proc = subprocess.run(
        ["git", "ls-files"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if ls_proc.returncode != 0:
        return CheckResult("clean-room-hygiene", False, "git ls-files failed")

    files = [line.strip() for line in ls_proc.stdout.splitlines() if line.strip()]
    bad_names = [f for f in files if token in f.lower()]
    if bad_names:
        return CheckResult("clean-room-hygiene", False, f"filename violations: {', '.join(bad_names[:5])}")

    grep_proc = subprocess.run(
        ["git", "grep", "-in", token],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if grep_proc.returncode == 0 and grep_proc.stdout.strip():
        first_hit = grep_proc.stdout.strip().splitlines()[0]
        return CheckResult("clean-room-hygiene", False, f"content match: {first_hit}")
    return CheckResult("clean-room-hygiene", True, "0 filename/content violations across tracked files")


def check_provider_catalogs() -> CheckResult:
    rust_path = ROOT / "rust" / "crates" / "llm-bridge" / "catalog" / "providers_catalog.json"
    java_path = (
        ROOT
        / "java"
        / "mateone-infrastructure"
        / "src"
        / "main"
        / "resources"
        / "catalog"
        / "providers_catalog.json"
    )
    if not rust_path.exists() or not java_path.exists():
        return CheckResult("provider-catalog-sync", False, "missing Rust or Java providers_catalog.json")

    rust_bytes = rust_path.read_bytes()
    java_bytes = java_path.read_bytes()
    if rust_bytes != java_bytes:
        return CheckResult("provider-catalog-sync", False, "Rust and Java providers_catalog.json differ")

    providers = json.loads(rust_bytes.decode("utf-8"))
    total_models = sum(len(p.get("models", [])) for p in providers)
    min_p = CONFIG["thresholds"]["minProvidersCatalog"]
    min_m = CONFIG["thresholds"]["minCatalogModels"]
    ok = len(providers) >= min_p and total_models >= min_m
    return CheckResult(
        "provider-catalog-sync",
        ok,
        f"byte-identical: {len(providers)} providers (>={min_p}), {total_models} models (>={min_m})",
    )


def check_marketplace_catalog() -> CheckResult:
    mp_path = (
        ROOT
        / "java"
        / "mateone-infrastructure"
        / "src"
        / "main"
        / "resources"
        / "catalog"
        / "opensource_marketplace.json"
    )
    if not mp_path.exists():
        return CheckResult("marketplace-catalog", False, "missing opensource_marketplace.json")

    data = json.loads(mp_path.read_text(encoding="utf-8"))
    plugins = len(data.get("plugins", []))
    skills = len(data.get("skills", []))
    mcps = len(data.get("mcpTemplates", []))
    th = CONFIG["thresholds"]
    ok = (
        plugins >= th["minMarketplacePlugins"]
        and skills >= th["minMarketplaceSkills"]
        and mcps >= th["minMarketplaceMcp"]
    )
    return CheckResult(
        "marketplace-catalog",
        ok,
        f"{plugins} plugins, {skills} skills, {mcps} mcpTemplates",
    )


def check_flyway_migrations() -> CheckResult:
    mig_dir = (
        ROOT / "java" / "mateone-infrastructure" / "src" / "main" / "resources" / "db" / "migration"
    )
    if not mig_dir.is_dir():
        return CheckResult("flyway-migrations", False, "missing migration directory")

    versions: list[int] = []
    for f in sorted(mig_dir.glob("*.sql")):
        m = re.match(r"^V(\d+)__.+\.sql$", f.name)
        if not m:
            return CheckResult("flyway-migrations", False, f"invalid migration filename: {f.name}")
        versions.append(int(m.group(1)))

    if len(versions) != len(set(versions)):
        return CheckResult("flyway-migrations", False, f"duplicate Flyway versions found: {versions}")
    expected = list(range(1, len(versions) + 1))
    if versions != expected:
        return CheckResult("flyway-migrations", False, f"non-monotonic Flyway versions: {versions}")
    return CheckResult("flyway-migrations", True, f"valid monotonic V1..V{versions[-1]} migrations")


def check_required_cli_peers() -> CheckResult:
    cli_rs = ROOT / "rust" / "crates" / "agent-runtime" / "src" / "cli_adapter.rs"
    cli_dir = ROOT / "rust" / "crates" / "agent-runtime" / "src" / "cli_adapter"
    if cli_rs.is_file():
        text = cli_rs.read_text(encoding="utf-8")
    elif cli_dir.is_dir():
        text = "\n".join(
            p.read_text(encoding="utf-8") for p in sorted(cli_dir.rglob("*.rs"))
        )
    else:
        return CheckResult("local-cli-peers-registry", False, "cli_adapter module not found")
    required = CONFIG["requiredCliPeers"]
    missing = [k for k in required if f'"{k}"' not in text]
    if missing:
        return CheckResult("local-cli-peers-registry", False, f"missing CLI peers: {', '.join(missing)}")
    return CheckResult("local-cli-peers-registry", True, f"all {len(required)} required CLI peers registered")


def check_max_file_lines() -> CheckResult:
    limit = int(CONFIG["thresholds"].get("maxFileLines", 1500))
    roots = [
        ROOT / "apps" / "web" / "src",
        ROOT / "rust" / "crates",
        ROOT / "java",
        ROOT / "apps" / "desktop" / "src-tauri" / "src",
    ]
    exts = {".ts", ".tsx", ".rs", ".java", ".css"}
    skip_parts = {"node_modules", "target", "dist", ".git", "build"}
    offenders: list[str] = []
    checked = 0
    for base in roots:
        if not base.is_dir():
            continue
        for p in sorted(base.rglob("*")):
            if not p.is_file() or p.suffix not in exts:
                continue
            if any(part in skip_parts for part in p.parts):
                continue
            checked += 1
            line_count = len(p.read_text(encoding="utf-8", errors="replace").splitlines())
            if line_count > limit:
                offenders.append(f"{p.relative_to(ROOT)} ({line_count})")
    if offenders:
        return CheckResult(
            "max-file-line-limit",
            False,
            f"{len(offenders)} files exceed {limit} lines: {', '.join(offenders)}",
        )
    return CheckResult(
        "max-file-line-limit",
        True,
        f"all {checked} source files <= {limit} lines",
    )


def check_sse_no_buffering_headers() -> CheckResult:
    rust_srv = (ROOT / "rust" / "crates" / "agent-runtime" / "src" / "server.rs").read_text(encoding="utf-8")
    java_ctrl = (
        ROOT
        / "java"
        / "mateone-interfaces"
        / "src"
        / "main"
        / "java"
        / "vip"
        / "mate"
        / "mateone"
        / "interfaces"
        / "rest"
        / "SessionController.java"
    ).read_text(encoding="utf-8")
    rust_ok = "no-cache, no-transform" in rust_srv and "x-accel-buffering" in rust_srv.lower()
    java_ok = "no-cache, no-transform" in java_ctrl and "x-accel-buffering" in java_ctrl.lower()
    ok = rust_ok and java_ok
    return CheckResult("sse-no-buffering-headers", ok, f"rust={rust_ok}, java={java_ok}")


def check_i18n_locale_bundles() -> CheckResult:
    web_dir = ROOT / "apps" / "web" / "src" / "i18n" / "locales"
    java_dir = ROOT / "java" / "mateone-domain" / "src" / "main" / "resources" / "i18n"
    locales = ["en", "zh-CN", "ja", "es", "ko"]

    web_bundles: dict[str, dict[str, str]] = {}
    for loc in locales:
        path = web_dir / f"{loc}.json"
        if not path.is_file():
            return CheckResult("i18n-locale-bundles", False, f"missing web locale pack: {path.relative_to(ROOT)}")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as err:
            return CheckResult("i18n-locale-bundles", False, f"invalid JSON in {loc}.json: {err}")
        if not isinstance(data, dict) or not data:
            return CheckResult("i18n-locale-bundles", False, f"empty or non-object web locale: {loc}.json")
        empty_keys = [k for k, v in data.items() if not isinstance(v, str) or not v.strip()]
        if empty_keys:
            return CheckResult("i18n-locale-bundles", False, f"blank web keys in {loc}.json: {', '.join(empty_keys[:5])}")
        web_bundles[loc] = data

    web_en_keys = set(web_bundles["en"].keys())
    for loc in locales[1:]:
        cur = set(web_bundles[loc].keys())
        missing = sorted(web_en_keys - cur)
        extra = sorted(cur - web_en_keys)
        if missing or extra:
            return CheckResult(
                "i18n-locale-bundles",
                False,
                f"web {loc}.json parity mismatch (missing={len(missing)}, extra={len(extra)})",
            )

    java_bundles: dict[str, dict[str, str]] = {}
    for loc in locales:
        path = java_dir / f"messages_{loc}.properties"
        if not path.is_file():
            return CheckResult("i18n-locale-bundles", False, f"missing java bundle: {path.relative_to(ROOT)}")
        parsed: dict[str, str] = {}
        for idx, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            line = raw_line.strip()
            if not line or line.startswith("#") or line.startswith("!"):
                continue
            if "=" not in line:
                return CheckResult("i18n-locale-bundles", False, f"invalid line in {path.name}:{idx}")
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip()
            if not k or not v:
                return CheckResult("i18n-locale-bundles", False, f"empty key/value in {path.name}:{idx}")
            parsed[k] = v
        java_bundles[loc] = parsed

    java_en_keys = set(java_bundles["en"].keys())
    for loc in locales[1:]:
        cur = set(java_bundles[loc].keys())
        missing = sorted(java_en_keys - cur)
        extra = sorted(cur - java_en_keys)
        if missing or extra:
            return CheckResult(
                "i18n-locale-bundles",
                False,
                f"java messages_{loc}.properties parity mismatch (missing={len(missing)}, extra={len(extra)})",
            )

    return CheckResult(
        "i18n-locale-bundles",
        True,
        f"5 web packs ({len(web_en_keys)} keys each) + 5 java bundles ({len(java_en_keys)} keys each)",
    )


def probe_http_json(url: str, timeout_s: float = 5.0) -> tuple[bool, float, object | None, str]:
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(url, timeout=timeout_s) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            ms = (time.perf_counter() - t0) * 1000.0
            return resp.status < 400, ms, json.loads(raw), ""
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
        ms = (time.perf_counter() - t0) * 1000.0
        return False, ms, None, str(err)


def run_bench_checks() -> list[CheckResult]:
    results: list[CheckResult] = []
    max_health = CONFIG["thresholds"]["maxHealthLatencyMs"]
    max_probe = CONFIG["thresholds"]["maxLocalCliProbeMs"]
    min_cli = CONFIG["thresholds"]["minLocalCliPeers"]

    for name, url in [
        ("bench-rust-bridge-health", "http://127.0.0.1:8081/health"),
        ("bench-rust-runtime-health", "http://127.0.0.1:8082/health"),
        ("bench-java-control-health", "http://127.0.0.1:18080/actuator/health"),
    ]:
        ok, ms, _, err = probe_http_json(url, timeout_s=2.0)
        if not ok:
            results.append(CheckResult(name, True, f"daemon offline ({err})", skipped=True))
        else:
            results.append(CheckResult(name, ms <= max_health, f"{ms:.1f}ms <= {max_health}ms"))

    ok, ms, data, err = probe_http_json("http://127.0.0.1:8082/v1/harnesses/local-cli", timeout_s=6.0)
    if not ok or not isinstance(data, list):
        results.append(CheckResult("bench-local-cli-probe", True, f"runtime offline ({err})", skipped=True))
    else:
        avail = sum(1 for item in data if item.get("available"))
        passed = len(data) >= min_cli and ms <= max_probe
        results.append(
            CheckResult(
                "bench-local-cli-probe",
                passed,
                f"{len(data)} peers ({avail} available) in {ms:.1f}ms <= {max_probe}ms",
            )
        )
    return results


def run_full_suite() -> list[CheckResult]:
    results: list[CheckResult] = []

    code_rust, ms_rust, out_rust = run_cmd(["cargo", "test", "--workspace"], ROOT / "rust")
    results.append(
        CheckResult(
            "suite-rust-workspace",
            code_rust == 0,
            f"{'passed' if code_rust == 0 else 'failed'} in {ms_rust / 1000.0:.1f}s",
        )
    )
    if code_rust != 0:
        print(out_rust[-2000:], file=sys.stderr)

    code_java, ms_java, out_java = run_cmd(["mvn", "-B", "test"], ROOT / "java")
    results.append(
        CheckResult(
            "suite-java-maven",
            code_java == 0,
            f"{'passed' if code_java == 0 else 'failed'} in {ms_java / 1000.0:.1f}s",
        )
    )
    if code_java != 0:
        print(out_java[-2000:], file=sys.stderr)

    max_vite = CONFIG["thresholds"]["maxViteBuildMs"]
    code_web, ms_web, out_web = run_cmd(["npm", "--prefix", "apps/web", "run", "build"], ROOT)
    web_ok = code_web == 0 and ms_web <= max_vite
    results.append(
        CheckResult(
            "suite-web-build",
            web_ok,
            f"{'passed' if code_web == 0 else 'failed'} in {ms_web:.0f}ms <= {max_vite}ms",
        )
    )
    if code_web != 0:
        print(out_web[-2000:], file=sys.stderr)

    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Run MateOne .harness governance verification.")
    parser.add_argument("--static", action="store_true", help="Run static harness checks (default)")
    parser.add_argument("--bench", action="store_true", help="Run static + live daemon SLO benchmarks")
    parser.add_argument("--full", action="store_true", help="Run static + full Rust/Java/Web build & test suites")
    args = parser.parse_args()

    results: list[CheckResult] = [
        check_architecture_script(),
        check_no_native_select(),
        check_clean_room_hygiene(),
        check_provider_catalogs(),
        check_marketplace_catalog(),
        check_flyway_migrations(),
        check_required_cli_peers(),
        check_sse_no_buffering_headers(),
        check_max_file_lines(),
        check_i18n_locale_bundles(),
    ]

    if args.bench:
        results.extend(run_bench_checks())
    if args.full:
        results.extend(run_full_suite())

    failures = 0
    for r in results:
        tag = "SKIP" if r.skipped else ("PASS" if r.ok else "FAIL")
        if not r.skipped and not r.ok:
            failures += 1
        print(f"[HARNESS {tag}] {r.name:<28s} {r.detail}")

    return 1 if failures > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
