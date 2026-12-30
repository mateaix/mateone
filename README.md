[![MateOne · Many agents. One workspace.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[Meet MateOne](docs/content/en/start/product.md) · [Quick start](#quick-start) · [Desktop app](docs/content/en/start/quickstart.md) · [Dual-plane architecture](#dual-plane-architecture)

[GitHub · Source](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **Open Client & Server (Rust + Java)** · **No Java for Solo Use** · **30 Coding CLIs (16 ACP)** · **No Telemetry** · **5 Languages** · **Apache 2.0**

**Run any coding CLI on any model—side by side, secret-safe, and fully self-hostable.**

Drive **30 local coding CLIs** (Claude Code, Codex, Gemini, Kimi, Aider, and more) with your existing subscriptions, API keys, or local Ollama/Magpie through a built-in Rust bridge that scrubs secrets before they leave your machine. Compare answers in Arena, run parallel Git worktrees, inspect diffs locally, and add the Apache 2.0 Java server only when your team needs RBAC, IM approvals, and spend controls.

[Try one prompt](docs/content/en/start/quickstart.md) · [Connect a CLI](docs/content/en/models/supported-clis.md) · [Review a patch](docs/content/en/workspace/diff-review.md) · [Set up approvals](docs/content/en/workspace/automation-and-goals.md)

![MateOne v0.3.3 live product demo — 30 AI CLIs & Diff, Code & Git Studio, Rust Multi-DB with Auto-Masking, SSH Adversarial Review, Colorized API Studio, Knowledge Vault, and Interactive Artifacts](docs/public/readme/mateone-demo.gif)

## How an AI team works inside MateOne

One goal splits into three isolated Git worktrees, converges on a human review gate, and ships a single verified patch.

[![Multi-agent orchestration — One goal, three isolated Git worktrees, one verified patch](docs/public/readme/en-orchestration.png)](docs/public/readme/en-orchestration.svg)

## MateOne at a glance

| Area | What works today |
| --- | --- |
| **Scenario Apps, Projects & Zero-Terminal Runner** | 11 built-in 3D-icon scenario apps, combo kits, and `/app` custom builder with one-click companion binding. Each project gets its own folder, invisible local Git snapshots/worktrees, **one-click app startup** (Node.js, Python, static HTML, native Blender — live logs & graceful `SIGTERM` stop, no terminal needed), **zero-Cron schedules** (`Daily 08:30`, `Weekdays 09:00`, `Hourly`), and built-in runtime check & one-click install (`Node.js`, `Python 3`, `uv/uvx`, `Git`, `Blender 3D` via `brew`/`winget`). Preview images and interactive Three.js `.glb` 3D models right in the inspector. |
| **30 Coding CLIs + Bridge Proxy** | Auto-detects 9 regional and 21 global CLIs (16 with ACP warm pools + Codex App Server), reads configured models from TOML/JSON/YAML, and skips broken shims. Filter by **ACP Only**, run single or batch read-only tests, and drive any CLI with Ollama, LM Studio, Magpie, or your own keys. |
| **Side-by-Side Arena & Debate** | Includes `Local vs Cloud`, `Model vs CLI`, and `CLI vs CLI` presets plus A ⇄ B swap. **Blind Mode** hides names through critiques and the judge; compare with inline Line-Diff, speed/similarity/cost summary, **W-L-T Leaderboard**, and Copy/Save `.md` (`Alt+B` / `Alt+D`). |
| **4-Way Multimodal Images** | Paste or drag images with inline lightbox annotation. The Rust `llm-bridge` converts image payloads across **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** and forwards native attachments to `codex`, `opencode`, `aider`, and ACP peers. |
| **Parallel Agent Teams & Worktrees** | Run teammates in isolated Git worktrees, review **Split / Unified** diffs with file filter & post-turn auto-refresh, inspect smart collapsible code blocks (wrap + terminal prefill), track per-turn ChangeSets with rich rewind preview, and confirm high-risk actions via flattened tool-call & approval cards. |
| **Daily workflow** | Dual-pane model picker & reasoning effort bar, sandboxed HTML live preview & Markdown/HTML/PDF deliverable cards, in-chat 2-role parallel Squad, Companions & live Group Collaboration Studio (history, timers, tool status), proactive skills & live MCP playground (`team_*` / `plugin_*`), visual Cron builder, **8 IM platforms**, and 12-week heatmap. |
| **Solo laptop → Enterprise server** | Run solo in SQLite mode with no Java required. Switch to Hybrid or Docker Compose for multi-tenant RBAC, Flyway V6/V7 persistence, org FinOps/DLP Governance console, live SSE sync, IM approval dispatch, real SSH / cloud sandbox compute offload, and Executive ROI—all in this repo. |
| **SSH & Automated Ops + Home Gateway** | Pure-Rust SSH workbench (`/ssh`, zero C deps) with `~/.ssh/config` sync, keyring/SSH Agent auth, JumpHost & port forwards, multi-tab/split `xterm.js` WebGL terminal, dual-pane SFTP drag upload & LF/CRLF editor, high-risk guard with **Adversarial Review** gate, SQLite audit ledger, session replay, batch ops, and 13 `ssh_*` MCP tools. Single-port home remote gateway supports pairing unlock, Wake-on-LAN (WOL), SSH peer keys, and remote terminal. |
| **Browser Use, Computer Use & Android ADB** | Bundles the Chrome/Edge MV3 extension (`apps/chrome-extension`) plus a built-in isolated Chrome CDP backend with automatic fallback & bare-URL normalization. Cross-platform macOS / Windows / Linux Computer Use (13-fn parity, visible app launch with localized aliases, safety guards) and Android ADB expose 43 automation MCP tools (89 total on `:8084/mcp`), callable natively by CLIs and direct Cloud/Local/BYOK models. |
| **Signed Desktop Auto-Updates** | Starting from `v0.2.0`, macOS and Windows desktop builds include Ed25519-verified in-app auto-updates via GitHub Releases with Gitee fallback (`docs/releases/latest-gitee.json`). |
| **Pure-Rust Code & Git Workbench (`/git`)** | IDE-free 4-tab workbench (`mateone-git-studio`): Commit & dual Diff (right-click delete/discard/`.gitignore`/reveal), colored SVG Git Log, multi-tab Code Reader (Blame, `⌘P`, `⌘⇧F`, `⌘F`, `⌘⇧O`, tab right-click close all/others/left/right, 8-tab LRU cap), and unified GitHub/GitLab/Gitee PR tab. Handles giant repos (`orca`-scale) with bounded I/O, zero-copy `Arc` caches, and automatic post-commit refresh. |
| **Artifacts, Permissions, Eye-Care Theme & Export** | `/artifacts` studio (`mateone-artifact-engine`, `/a/{ref}/`, 11 `artifact_*` MCP tools, Three.js PBR 3D pins), composer `Default / Auto / Full Access / Plan` permission modes with AI auto-approval, Eye-Care Green theme & full-page font scale (`90%–125%`), **CJK-aware Markdown tables** with fullscreen modal, complete GFM HTML export, and native desktop Print/PDF (`desktop_print_webview`). Main web bundle slimmed **−56.8% gzip** (`c7468d8`). |
| **Multi-DB, API/QA Studio, DevToolkit & `v0.3.2` Polish** | Zero-OpenSSL [Multi-Database Workbench](docs/content/en/workspace/workbench-tools.md) (PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL, MongoDB, ER diagram, 3-layer AST/masking/TOCTOU/SHA-256 audit, 7 `db_*` MCP tools); [API & QA Studio](docs/content/en/workspace/workbench-tools.md) (`{{var}}`, assertions, HAR diff, PRD AC), Docker/K8s & Unified Logs, **⌘K Offline DevToolkit** (embedded right-workbench fullscreen); OS right-click **Open With** ([Code & Git](docs/content/en/workspace/diff-review.md)), [Artifacts & Devices](docs/content/en/workspace/automation-and-goals.md), `/goal` loop, embedded Rust workflows, force-quit auto-resume, and Codex CLI prewarm pool. |
| **Knowledge Vault, Native FFI & `v0.3.3` Polish** | Obsidian-compatible local **Knowledge Vault** (`~/.mateone/vault/`, `[[wikilink]]` graph, DLP scrubbing, BM25 + Semantic + PPR + ACT-R + MMR retrieval, 3 new MCP tools for **`89`** total); native macOS CG/AX FFI (up to 1000× faster Computer Use) & structured JSON MCP summaries; host-centric SSH Ops, full-width dual-pane SFTP (`Ctrl+\`` shared terminal) & 7 Host Monitor upgrades; IDEA-grade global code search, large-worktree perf fixes, colored JSON API Studio, `UiWorkbenchShell`, and **Quiet Mineral & Ink** 5-theme tokens. See [v0.3.3 Release Notes](docs/releases/en/0.3.3.md). |

## Quick start

### Personal workspace from source

Install Git, Make, stable Rust, Node.js 22.12+ and npm. Clone the repository first, or skip these two commands if you already have the source.

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

Run these commands from the repository root.

```bash
npm --prefix apps/web ci
make start
```

Keep the terminal open. Visit [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [connect one model](docs/content/en/start/quickstart.md) and send “Reply with OK” without attachments. A reply confirms the model connection. A local CLI using a cloud model may send prompts and code off your machine.

### Team workspace with Docker Compose

For a team, run this separately from the repository root on a trusted development network. Compose publishes database and engine ports. Set private credentials in `.env` before starting.

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

[MateOne](http://127.0.0.1:3000) · [Install and troubleshoot](docs/content/en/start/quickstart.md) · [Connection modes](docs/content/en/support/config-schema.md)

> “The spec says I have ten seconds to undo a deletion. My button vanished after six.”

## 1 · Compare ideas

**Delete Report at 0 seconds, then Budget at 6. At 9 seconds, press Undo. Which note can you get back?**

Open **Arena** (or pick a quick matchup preset: `Local vs Cloud`, `Model vs CLI`, `CLI vs CLI`) and ask both sides to describe the screen at 6, 9 and 10 seconds. Toggle **Blind Mode** (`Alt+B`) to judge purely on reasoning, then switch to **Diff View** (`Alt+D`) with **Only Differences** to spotlight where assumptions diverge.

| Possible design | What happens after you restore Budget at 9 seconds? |
| --- | --- |
| The latest notification replaces the previous one | Report lost its Undo button at 6 seconds, four seconds early. |
| Each note has its own timer | You have one second left to recover Report. Restoring Budget leaves that deadline intact. |

[![Arena · Choose two models for the same question](docs/public/readme/en-arena.png)](docs/public/screens/en-arena.webp)

If every note gets ten seconds, the acceptance test is simple. **Restore Budget at nine seconds. Report must still have its own Undo button until second ten.**

When both answers are in, check the summary strip (speed delta, similarity %, tokens, cost), mark a **Tie** or adopt the winner to update your local **W-L-T Leaderboard**, export or save the Markdown comparison report, or choose **Start Consensus Debate** to let both sides critique each other before a judge summarizes the assumptions. Critiques and the verdict add model calls.

[Try a design review](docs/content/en/start/quickstart.md) · [Compare models](docs/content/en/workspace/arena.md)

## 2 · Build together

Open the repository in the desktop app. Pick any of your **30 coding CLIs** (Claude Code, Codex, Gemini CLI, Kimi Code, Qoder, Qwen Code, CodeBuddy, WorkBuddy, Taiyi, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex, and more) and ask a question the code can settle.

```text
Find the delete handler, the Undo notification and the timer cleanup code.
List the files and functions. Does a second deletion cancel the first timer?
Show the evidence and write a failing test. Wait for my approval before changing the implementation.
```

For a quick check, attach relevant files with `@` or paste annotated screenshots directly into the composer. For a larger change, have one member of an [Agent Team](docs/content/en/workspace/automation-and-goals.md) trace the timer while another writes a regression test. Set up separate worktrees before choosing **Plan & Run**. That button starts work immediately.

![Agent Team · Delegate across isolated Git worktrees](docs/public/readme/en-team.png)

Use `/diff` to inspect every edit right beside the conversation. Check whether each note has its own timer and whether the test covers both deletions. **`/review` immediately sends unstaged changes.** Check staged edits separately. Confirm what you can share before sending code to a cloud model.

[![Git Diff · Inspect the changes beside the conversation](docs/public/readme/en-diff.png)](docs/public/screens/en-diff.webp)

[Local tools](docs/content/en/models/supported-clis.md) · [Code review](docs/content/en/workspace/diff-review.md)

<details>
<summary>Workspace shortcuts and monitoring</summary>

- Use `/connect` for providers, local engines or messaging bots, `/hire` for companions, `/app` for custom scenario apps and `/task` for tasks.
- Mention a companion with `@` or mention two to compare their answers; use `Alt+B` (Blind Mode) and `Alt+D` (Diff View) inside Arena.
- Approve or deny tool requests in chat. Check each turn’s changes and look for later edits before reverting.
- Open Monitor to inspect tokens, costs, context usage, the 12-week activity heatmap, and local processes, or release idle ACP/Codex warm pools.
- Paste or drag images with inline lightbox annotation, attach Extra Dirs or switch Git Worktrees from the folder popover, use voice dictation, track progress with the pinned Plan/Todo bar and interactive clarification cards, and export selected messages as Markdown or a 2× PNG card.
- Customize sidebar navigation ordering and pins, tune reading text size (`⌘-`/`⌘+`/`⌘0`) and user bubble styles, and use `⌘F` (in-chat search) or `⌘/` (shortcut cheat sheet).
- Switch among English, Simplified Chinese, Japanese, Spanish and Korean in Settings.

</details>

## 3 · Deliver as a team

**Should Undo survive a page refresh?** The implementation and the tests may both assume the button disappears. Passing tests still leave a product decision for the release owner.

1. Run a copy review and regression checks in parallel. Compare what the interface promises with the actual expiration times.
2. Bring both results to an approval step. Ask the product owner to confirm what happens after a refresh.
3. Continue with the configured next step. Deployment needs its own action and verification. Schedule recurring checks separately.

Coming back later? Look for **Needs input** in the task inbox. Snooze lower-priority items for two hours.

[![Workflow · Two checks converge on a human approval step](docs/public/readme/en-approval.png)](docs/public/screens/en-approval.webp)

[Workflow approvals](docs/content/en/workspace/automation-and-goals.md) · [Scheduled tasks](docs/content/en/workspace/automation-and-goals.md)

## How MateOne differs

| Area | Single-CLI Wrappers | Open Client + Closed Cloud | **MateOne** |
| --- | --- | --- | --- |
| **Server source code** | None / local script only | Closed-source hosted server | **Apache 2.0 in this repo (Rust + Java)** |
| **Offline / no-login use** | Single terminal only | Team features tied to cloud account | **Full solo workspace (SQLite, no Java)** |
| **Supported coding CLIs** | 1 CLI | Typically 3–5 built-in engines | **30 CLIs** (16 ACP warm-pooled + batch test) |
| **Run CLIs via Ollama / Magpie** | Manual env setup | Limited or cloud-routed | **Built-in 4-way Rust multimodal bridge** |
| **Arena & Consensus Debate** | Not included | Not included | **Blind Mode, Diff, W-L-T, `.md` export** |
| **Usage telemetry** | Varies | Often enabled in official builds | **No analytics SDKs or background phone-home** |

## Choose a connection mode

| Setup | Mode | Where work happens |
| --- | --- | --- |
| Solo on your computer (no Java, no database) | Local (Zero-Java) | The local engine reads the selected folder and runs installed CLIs. |
| Team account and a local checkout | Hybrid | Java manages team accounts, shared sessions, and approvals. Your local Rust engine handles files, Git, and CLIs. |
| Browser access or containers alone | Remote Backend Only | The team backend uses the services and directories it can reach. |

[Connection settings](docs/content/en/support/config-schema.md) · [Local data and backups](docs/content/en/security/data-privacy.md)

## Dual-plane architecture

**Why can you see team chats but not your local repository?** The two requests take different paths. In hybrid mode, the workspace asks Java for team data and can reach the local Rust engine directly. The dashed arrow shows an optional connection from Java to Rust services configured on the server.

[![Workspace, Java control plane, Rust execution plane and storage](docs/public/architecture.png)](docs/public/architecture.svg)

Both desktop and Compose use unified Rust ports `8081–8084`. If `/diff` fails, locate the checkout first and check the corresponding `agent-runtime`. Even a locally installed CLI may contact a cloud model.

[Trace a request](docs/content/en/support/architecture-dev.md) · [Build an installer](docs/content/en/support/architecture-dev.md) · [Architecture notes](ARCHITECTURE.md)

## Privacy & local data

- **No usage telemetry.** Source and desktop builds contain no third-party analytics SDKs, tracking beacons, or forced cloud sign-in.
- **Encrypted local keys and audit logs.** Stored API keys use AES-256-GCM encryption locally, and execution traces are linked with SHA-256 hashes.
- **Clear routing before you send.** Composer badges show whether a turn stays on local Ollama/LM Studio or goes to a cloud API or Magpie group.

## Learn more

Running Codex, Claude Code or Gemini CLI side by side? [Compare local CLI management in Orca, T3 Code, AionUi, cmux, Happy and MateOne](docs/content/en/start/product.md).

Already using Magpie? [Connect its gateway](docs/content/en/models/supported-clis.md) to sync the models and routing groups you have enabled.

- **Use the workspace** · [Documentation home](docs/content/en/start/home.md) · [13 Coding Playbooks (Prompts & Review)](docs/content/en/playbooks/prompt-engineering.md) · [Adversarial Review Guide](docs/content/en/playbooks/adversarial-review.md) · [30 Local CLIs & bridge reference](docs/CLI_AND_BRIDGE.md) · [Blender 3D & MCP guide](docs/content/en/workspace/blender-mcp.md) · [Complete Chinese reference](docs/USER_GUIDE.md)
- **Deploy and integrate** · [Install and quick start](docs/content/en/start/quickstart.md) · [API reference](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribute** · [Contributing guide](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [v0.3.1 Release Notes](docs/releases/en/0.3.1.md) · [v0.3.0 Release Notes](docs/releases/en/0.3.0.md) · [Report a security issue](SECURITY.md) · [All documentation](docs/README.md)

## Get help or contribute

[Report a bug](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Report vulnerabilities privately](SECURITY.md)

Include your OS, connection mode, steps and expected result. Redact keys, private paths and project content. For a first contribution, reproduce a setup issue and add the missing check to the [five guides](docs/README.md).

MateOne is licensed under [Apache 2.0](LICENSE) (see [NOTICE](NOTICE)).
