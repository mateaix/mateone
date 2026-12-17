# Contributing to MateOne / 贡献指南

Thank you for contributing to **MateOne** (Rust multi-platform engine + Java 21 4-layer DDD control plane + React 19 UI).

## Architecture Rules (Enforced by CI)

Run `python3 .harness/verify.py --static` (or `make harness`) before every commit:
1. **Rust Dependency Inversion**: `mateone-core` must NEVER depend directly on `mateone-macos`, `mateone-windows`, `mateone-linux`, `mateone-mobile`, `mateone-ffi`, or `mateone-wasm`.
2. **Java 4-Layer DDD Isolation**:
   - `mateone-domain` cannot import Spring, MyBatis-Plus, Jakarta Servlet, AgentScope, or upper layers.
   - `mateone-application` cannot import MyBatis-Plus, Jakarta Servlet, `infrastructure`, or `interfaces`.
3. **Secret Hygiene**: Never commit real API keys, private keys, or credentials.

## Local Development

- **Preflight & One-Command Launch**:
  ```bash
  make doctor     # Check toolchains, free ports, Ollama/local CLIs
  make dev        # Full-stack (Rust :8081-8084 + Java :18080 + Web :5173)
  make dev-local  # Zero-JDK local-only mode (Rust :8081-8084 + Web :5173)
  ```
- **Rust workspace**:
  ```bash
  cd rust && cargo test --workspace
  cargo run -p mateone-cli -- probe
  ```
- **Java DDD control plane (JDK 21 + Maven)**:
  ```bash
  cd java && mvn test
  ```
- **React 19 Web Workspace (Node 22+)**:
  ```bash
  npm --prefix apps/web install
  npm --prefix apps/web run build
  ```
- **Full-stack E2E Verification**:
  ```bash
  python3 scripts/e2e_verify.py
  ```

## Commit Sign-Off (DCO)

Please sign off all commits (`git commit -s -m "..."`).
