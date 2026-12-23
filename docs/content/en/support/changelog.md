# Changelog

Track formal MateOne releases, highlights, and upgrade notes. For complete commit-level history and downloadable installers, visit [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases), or the repository [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md).

## v0.2.0 — 2026-12-22

- **30 local CLIs and 4-way multimodal bridge**: Expanded local peer support to 30 coding CLIs (16 with ACP warm pools), added broken cross-architecture shim filtering, native system-instruction routing, and batch read-only quick tests. Rust `llm-bridge` now converts image payloads across OpenAI Chat, OpenAI Responses, Anthropic, and Gemini.
- **Coding review, diff, and chat polish**: Added Split and Unified Git Diff modes with file filtering and semantic light/dark tokens, auto-collapsing code blocks with terminal prefill, flattened tool-call summaries, rewind confirmation previews, multiline LaTeX rendering, real context usage ring, and per-message model attribution.
- **Pro Arena comparison**: Introduced quick matchup presets, side swap, full-chain Blind Mode, inline line-diff filtering, summary metrics strip, Tie tracking with W-L-T leaderboard, and Markdown report export.
- **8 IM platforms and visual automation**: Added official brand icons across Feishu/Lark, DingTalk, WeCom, WeChat (iLink), Slack, Telegram, Discord, and iMessage (macOS local), plus a visual Cron schedule builder, script-mode execution, and a global run history timeline.
- **Signed desktop auto-updater**: Integrated Tauri v2 Ed25519-verified updates with dual-source manifests (GitHub primary, Gitee mirror fallback) and a **Settings → Desktop Updates** panel across all five languages.
- **Enterprise control plane hardening**: Added automatic `refreshToken` renewal on `401`, multi-tenant RBAC guards, Flyway V6/V7 persistence (governance policies, shared org memory, approval cards, offload jobs, server-aggregated ROI ledger), authenticated SSE live sync, outbound IM approval dispatch, and async SSH / cloud sandbox compute offload.

## v0.1.0 — 2026-12-20

- **Dual-plane workspace**: Initial formal release pairing the local Rust execution plane (`:8081–:8084`) with an optional Java 21 control plane, React 19 UI, and Tauri v2 desktop wrapper.
- **Zero-Java personal mode**: Single-binary launcher serving the Web UI and all four local Rust services with automatic browser launch and custom port injection.
- **15 initial local CLIs and Arena**: Built-in peer discovery, Arena side-by-side comparison, consensus debate, SQLite FTS5 local memory, interactive Git Diff review, parallel background streaming, and five-language UI.
- **Persistent local Cron scheduler**: Rust-backed scheduler (`~/.mateone/schedules.json`) with standard 5-field Cron rules, bounded concurrency, run retention, and failure hibernation.
- **Signed desktop releases**: Developer ID signed and Apple notarized macOS (Apple Silicon and Intel) installers, Windows x64 NSIS installer, and Linux x64 `.deb` / `.rpm` packages.

## Upgrade & Downloads

- **Upgrading from `v0.1.0` to `v0.2.0`**: Because `v0.1.0` shipped without an embedded updater, run the `v0.2.0` installer directly over your existing installation once. Your app identifier and `~/.mateone/` data stay intact. Starting from **`v0.2.0`**, one-click in-app updates work from **Settings → Desktop Updates**.
- **Desktop installers and checksums**: See the [Desktop app guide](../start/desktop.md) for platform requirements, Gatekeeper verification, and updater mirrors.
- **Source and team setup**: Follow the [Installation guide](../start/install.md) for local zero-Java startup or Docker Compose team deployment.
- **Building release artifacts**: Review [Desktop packaging](../engineering/packaging.md) for signing, notarization, and dual-remote release publishing workflows.
