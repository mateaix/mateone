#!/usr/bin/env python3
"""MateOne architecture and hygiene guard (Rust dependency inversion + Java DDD isolation + secret hygiene)."""

from __future__ import annotations

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

FORBIDDEN_CORE_DEPS = (
    "mateone-macos",
    "mateone-windows",
    "mateone-linux",
    "mateone-mobile",
    "mateone-ffi",
    "mateone-wasm",
)

FORBIDDEN_DOMAIN_IMPORTS = (
    "org.springframework.",
    "com.baomidou.",
    "jakarta.servlet.",
    "io.agentscope.",
    "vip.mate.mateone.application.",
    "vip.mate.mateone.infrastructure.",
    "vip.mate.mateone.interfaces.",
)

FORBIDDEN_APPLICATION_IMPORTS = (
    "com.baomidou.",
    "jakarta.servlet.",
    "vip.mate.mateone.infrastructure.",
    "vip.mate.mateone.interfaces.",
)

SECRET_PATTERNS = [
    re.compile(r"sk-ant-[A-Za-z0-9_-]{12,}"),
    re.compile(r"sk-proj-[A-Za-z0-9_-]{12,}"),
    re.compile(r"ghp_[A-Za-z0-9]{20,}"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
]

SCAN_SUFFIXES = {
    ".rs",
    ".toml",
    ".java",
    ".xml",
    ".yml",
    ".yaml",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".sql",
    ".h",
    ".py",
}


def check_rust_dependency_inversion(errors: list[str]) -> None:
    core_cargo = ROOT / "rust" / "crates" / "core" / "Cargo.toml"
    if not core_cargo.exists():
        errors.append(f"Missing core manifest: {core_cargo}")
        return
    content = core_cargo.read_text(encoding="utf-8")
    for dep in FORBIDDEN_CORE_DEPS:
        if dep in content:
            errors.append(
                f"Rust dependency inversion violation: {core_cargo} must not reference '{dep}'"
            )


def check_java_ddd_isolation(errors: list[str]) -> None:
    domain_src = ROOT / "java" / "mateone-domain" / "src" / "main" / "java"
    if domain_src.exists():
        for java_file in domain_src.rglob("*.java"):
            text = java_file.read_text(encoding="utf-8")
            for forbidden in FORBIDDEN_DOMAIN_IMPORTS:
                if f"import {forbidden}" in text:
                    errors.append(
                        f"DDD domain isolation violation in {java_file.relative_to(ROOT)}: forbidden import '{forbidden}'"
                    )

    app_src = ROOT / "java" / "mateone-application" / "src" / "main" / "java"
    if app_src.exists():
        for java_file in app_src.rglob("*.java"):
            text = java_file.read_text(encoding="utf-8")
            for forbidden in FORBIDDEN_APPLICATION_IMPORTS:
                if f"import {forbidden}" in text:
                    errors.append(
                        f"DDD application isolation violation in {java_file.relative_to(ROOT)}: forbidden import '{forbidden}'"
                    )


def check_required_paths(errors: list[str]) -> None:
    required = [
        ROOT / "rust" / "Cargo.toml",
        ROOT / "rust" / "crates" / "collections" / "Cargo.toml",
        ROOT / "rust" / "crates" / "core" / "Cargo.toml",
        ROOT / "rust" / "crates" / "macos" / "Cargo.toml",
        ROOT / "rust" / "crates" / "windows" / "Cargo.toml",
        ROOT / "rust" / "crates" / "linux" / "Cargo.toml",
        ROOT / "rust" / "crates" / "mobile" / "Cargo.toml",
        ROOT / "rust" / "crates" / "ffi" / "Cargo.toml",
        ROOT / "rust" / "crates" / "ffi" / "include" / "mateone.h",
        ROOT / "rust" / "crates" / "wasm" / "Cargo.toml",
        ROOT / "java" / "pom.xml",
        ROOT / "java" / "mateone-domain" / "pom.xml",
        ROOT / "java" / "mateone-application" / "pom.xml",
        ROOT / "java" / "mateone-infrastructure" / "pom.xml",
        ROOT / "java" / "mateone-interfaces" / "pom.xml",
        ROOT / "apps" / "web" / "package.json",
    ]
    for path in required:
        if not path.exists():
            errors.append(f"Missing required project file: {path.relative_to(ROOT)}")


def check_secrets(errors: list[str]) -> None:
    skip_dirs = {".git", "target", "node_modules", "dist", ".mvn"}
    for path in ROOT.rglob("*"):
        if any(part in skip_dirs for part in path.parts):
            continue
        if not path.is_file() or path.suffix not in SCAN_SUFFIXES:
            continue
        if path == pathlib.Path(__file__).resolve():
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pat in SECRET_PATTERNS:
            if pat.search(text):
                errors.append(
                    f"Potential secret detected in {path.relative_to(ROOT)} matching {pat.pattern}"
                )


def main() -> int:
    errors: list[str] = []
    check_rust_dependency_inversion(errors)
    check_java_ddd_isolation(errors)
    check_required_paths(errors)
    check_secrets(errors)
    if errors:
        for err in errors:
            print(f"[ARCH-ERROR] {err}", file=sys.stderr)
        return 1
    print("[ARCH-OK] Rust dependency inversion, Java 4-layer DDD isolation, layout, and secret checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
