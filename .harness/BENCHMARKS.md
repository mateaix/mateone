# Performance & Quality Benchmarks

MateOne tracks measurable latency, streaming responsiveness, and build-time Service Level Objectives (SLOs) defined in [`harness.json`](./harness.json).

## 1. Runtime & API SLOs

| Metric | Target SLO | Scope & Rationale |
| --- | --- | --- |
| Rust Bridge / Runtime `/health` latency | `<= 250 ms` | Loopback health check on ports `:8081`–`:8084` |
| Java Control Plane `/actuator/health` | `<= 250 ms` | Warm Spring Boot 4.2 + H2/Postgres readiness |
| 12-Peer Local CLI Probe (`/v1/harnesses/local-cli`) | `<= 3,500 ms` | Concurrent `tokio::join!` probe across all 12 domestic & global CLIs |
| Warm Codex App-Server Turn Start (`START` frame) | `<= 250 ms` | Reuse idle pooled `codex app-server` worker + `thread/resume` |
| Cold-to-Incremental Streaming Deltas | `> 1 delta frame` per multi-sentence reply | Token-by-token `item/agentMessage/delta` / `stream_event` without turn-end blob buffering |

## 2. Frontend Rendering & Build Budgets

| Metric | Target SLO | Enforcement |
| --- | --- | --- |
| React 19 Stream Flush Cadence | `<= 60 fps` (`requestAnimationFrame` coalescing) | Prevents render storms during high-throughput model streams |
| Streaming Markdown Re-parse Complexity | `O(activeTail)` via frozen `stableChunks` | Completed paragraphs/code fences/tables stay memoized |
| Production TypeScript + Vite Build (`npm run build`) | `<= 15,000 ms` | Verified automatically by `python3 .harness/verify.py --full` |

## 3. Running Live Benchmark Verification

When local daemons (`:8081`, `:8082`, `:18080`) are running:

```bash
python3 .harness/verify.py --bench
```

To benchmark end-to-end token-by-token streaming on a warm Codex session against `:8082/v1/cli/turns/stream`, measure `START` latency and progressive `event: delta` arrival timestamps across Turn 1 (cold spawn) and Turn 2 (warm pool reuse + `thread/resume`).
