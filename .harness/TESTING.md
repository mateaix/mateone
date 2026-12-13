# Testing Requirements

Every substantive change must satisfy the relevant layers of MateOne's 4-tier verification pyramid before committing to `main`.

## 1. Static & Structural Gates (Mandatory on Every Change)

```bash
python3 .harness/verify.py --static
```

Verifies:
- Rust core dependency inversion & Java 4-layer DDD isolation (`scripts/check_architecture.py`)
- Zero native `<select>` tags in `apps/web/src`
- Byte-identical 70-provider Rust & Java catalogs (`>= 1900` models)
- Open-source marketplace catalog (`>= 12` plugins, `>= 10` skills, `>= 8` MCP templates)
- Strictly monotonic unique Flyway migrations (`V1__..VN__`)
- All 12 domestic + global local CLI peers registered
- Zero leaked secrets and zero external reference identifiers

## 2. Unit & Domain Contract Tests

- **Rust Workspace**:
  ```bash
  cd rust && cargo test --workspace
  ```
  Must cover protocol parsing, app-server JSON-RPC translation & duplicate suppression, CLI command spec/env isolation, provider catalog & pool selection math, Rope diffs, Orca worker attention invariants, and Relay gating.
- **Java DDD Suite**:
  ```bash
  cd java && mvn clean test
  ```
  Wait-free Domain purity tests (`DomainCoreTest`) plus full `@SpringBootTest` + MockMvc controller integration tests (`ModelAccessControllerTest`, `MarketplaceControllerTest`, `SessionControllerTest`, `SchedulerControllerTest`, etc.) running against isolated `@ActiveProfiles("test")` H2 instances.

## 3. Frontend Type Check & Production Bundle

```bash
npm --prefix apps/web run build
```

Runs strict `tsc --noEmit` followed by `vite build`; zero TypeScript or bundler errors permitted.

## 4. Live Streaming & Browser E2E Criteria

For changes affecting Chat streaming, CLI peers, Models, Marketplace plugins, or UI layout:
1. **Live SSE timing check**: Verify incremental `event: delta` frames arrive progressively (`TTFT` + multi-frame stream), rather than buffering until completion.
2. **Real Chromium inspection (`1280×800`)**:
   - Inspect both **Light Mode** (`data-theme="light"`) and **Dark Mode** (`data-theme="dark"`).
   - Assert **0 console errors**, **0 uncaught page errors**, and **0 HTTP `>= 400` responses**.
   - Capture screenshot evidence after visual changes and inspect geometry/contrast before committing.
