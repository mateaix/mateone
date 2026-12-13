# Coding Standards

## 1. Rust (`rust/crates/**`)

- **Zero compiler or Clippy warnings**: `cargo clippy --workspace --all-targets -- -D warnings` must stay clean.
- **No panics in request paths**: Avoid `unwrap()` / `expect()` on untrusted network, stdio, JSON-RPC, SSE, or filesystem inputs; return typed errors or structured fallback events.
- **Bounded memory**: Transcripts, ring buffers, process pools, and stderr collectors must enforce hard size caps (e.g., max buffered bytes, max pooled idle workers).
- **Child process isolation**: Local CLI runners (`agent-runtime/src/cli_adapter/`, `acp_client/`, `codex_app_server.rs`) must build child environments via `env_clear().envs(child_env)`, preserve loopback `NO_PROXY`, kill lingering processes on cancel/drop, and never block tokio worker threads with synchronous waits.
- **SSE no-buffering**: Streaming handlers must emit `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.

## 2. Java 21 (`java/**`)

- Use `record` types for immutable DTOs and port views, and constructor injection (`final` fields) for all Spring beans; avoid field `@Autowired`.
- Use Java 21 virtual threads (`Thread.startVirtualThread`) for non-blocking SSE/streaming execution paired with `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.
- Keep SQL parameterized in MyBatis-Plus mappers; encrypt persisted provider credentials and channel tokens with AES-256-GCM before storage.
- Never leak stack traces or internal secrets in HTTP 4xx/5xx payloads.

## 3. React 19 + TypeScript + Tailwind CSS (`apps/web/src/**`)

- **Zero native `<select>` elements**: All dropdowns must use the custom `UiSelect` portal component (`apps/web/src/components/ui/Select.tsx`) so Light/Dark theming, keyboard navigation, and overflow alignment remain consistent across browsers and Tauri WebViews.
- **Theme tokens only**: Never hardcode light-only or dark-only surfaces (`bg-white`, `#000`, etc.) in layout shells or cards; use `--mo-bg-*`, `--mo-fg-*`, `--mo-border-*`, `--mo-composer-*`, and `--mo-pill-*` CSS variables.
- **Bilingual i18n parity**: All user-facing labels must support `zh-CN` and `en-US` cleanly.
- **60fps streaming UI**:
  - Accumulate incoming SSE text deltas in refs and flush via `requestAnimationFrame`.
  - Repair incomplete Markdown fences/math/emphasis (`streamingMarkdown.ts`) and memoize completed blocks so streaming renders remain `O(tail)` instead of `O(N^2)`.
  - Use stick-to-bottom tracking (`scrollTop = scrollHeight` in rAF only while pinned) and atomic `setDetail` + `resetStreamingState` handoff to eliminate post-stream flicker.

## 4. Security & Clean-Room Hygiene

- Never commit API keys, private keys, JWT secrets, or `.mv.db` local database files.
- Keep all filenames, code identifiers, API payloads, UI copy, comments, and documentation 100% original to MateOne with zero external benchmark brand strings.

## 5. File Size & Modularity

- Keep source files (`*.ts`, `*.tsx`, `*.rs`, `*.java`, `*.css`) under **1500 lines**. Split larger UI screens into focused feature components/hooks and larger Rust/Java modules into cohesive directory submodules (`mod.rs` + domain submodules).
