#!/usr/bin/env python3
"""MateOne end-to-end verification suite: architecture guard, Rust workspace + CLI, Java DDD + Actuator/Spring tests, React 19 build."""

from __future__ import annotations

import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def run_step(name: str, cmd: list[str], cwd: pathlib.Path) -> str:
    print(f"\n==> [{name}] {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if proc.returncode != 0:
        print(proc.stdout)
        raise RuntimeError(f"Step '{name}' failed with exit code {proc.returncode}")
    lines = [line for line in proc.stdout.strip().splitlines() if line]
    for line in lines[-6:]:
        print(f"    {line}")
    return proc.stdout


def main() -> int:
    run_step("Architecture Guard", ["python3", "scripts/check_architecture.py"], ROOT)
    run_step("Rust Workspace Tests", ["cargo", "test", "--workspace"], ROOT / "rust")

    probe_raw = run_step(
        "Rust CLI Probe",
        ["cargo", "run", "--quiet", "-p", "mateone-cli", "--", "probe"],
        ROOT / "rust",
    )
    probe = json.loads(probe_raw)
    assert probe.get("service") == "mateone-cli", f"Unexpected probe output: {probe}"
    assert probe.get("defaultPorts") == {
        "bridge": 8081,
        "runtime": 8082,
        "relay": 8083,
        "mcp": 8084,
    }, f"Unexpected defaultPorts: {probe.get('defaultPorts')}"

    headless_raw = run_step(
        "Rust CLI Headless",
        ["cargo", "run", "--quiet", "-p", "mateone-cli", "--", "headless", "E2E smoke check"],
        ROOT / "rust",
    )
    headless = json.loads(headless_raw)
    assert headless.get("eventsCount", 0) >= 1, f"Unexpected headless output: {headless}"

    run_step("Java 4-Layer DDD Tests", ["mvn", "-B", "test"], ROOT / "java")
    run_step("React 19 Unit Tests", ["npm", "--prefix", "apps/web", "test"], ROOT)
    run_step("React 19 Production Build", ["npm", "--prefix", "apps/web", "run", "build"], ROOT)

    print("\n[E2E-OK] Architecture, Rust workspace, CLI probe/headless, Java DDD control plane, and React 19 build verified green.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"[E2E-FAIL] {exc}", file=sys.stderr)
        sys.exit(1)
