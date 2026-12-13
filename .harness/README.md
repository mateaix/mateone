# MateOne Engineering Harness (`.harness/`)

`.harness/` defines the authoritative, machine-enforced engineering constraints for **MateOne** covering dual-plane architecture boundaries, coding standards, testing requirements, and runtime performance benchmarks.

## Contents

| File | Responsibility |
| --- | --- |
| [`harness.json`](./harness.json) | Machine-readable thresholds, SLO budgets, required CLI peers, and policy toggles |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | Dual-plane architecture invariants, Rust dependency inversion, Java 4-layer DDD, and Flyway discipline |
| [`CODING_STANDARDS.md`](./CODING_STANDARDS.md) | Stack-specific coding, UI component, i18n, security, and clean-room brand hygiene rules |
| [`TESTING.md`](./TESTING.md) | Testing pyramid, API contracts, streaming & CLI verification, and Chromium E2E criteria |
| [`BENCHMARKS.md`](./BENCHMARKS.md) | Latency, TTFT, throughput, build-time, and memory SLO targets |
| [`verify.py`](./verify.py) | Executable Python verifier enforcing static, benchmark, and full build/test gates |

## Quick Commands

```bash
# 1. Fast static gates (architecture, DDD isolation, 0 native <select>, catalog sync, Flyway, hygiene)
python3 .harness/verify.py --static
# or: make harness

# 2. Static gates + live daemon latency & 12-peer CLI probe SLO benchmarks
python3 .harness/verify.py --bench
# or: make harness-bench

# 3. Full pre-push verification (static gates + Rust workspace tests + Java Maven tests + Web build timing)
python3 .harness/verify.py --full
# or: make harness-full
```

## Pre-Commit / Pre-Push Agent Checklist

Before pushing any commit to `main`:
1. `python3 .harness/verify.py --static` exits `0`.
2. Relevant unit/integration test suites (`cargo test --workspace`, `mvn test`, `npm --prefix apps/web run build`) pass **after the final edit**.
3. UI changes are visually verified in both **Light Mode** and **Dark Mode** with zero console or HTTP `>= 400` errors.
4. No external reference brand identifiers, API keys, or local DB artifacts leak into committed files.
