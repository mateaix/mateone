[![MateOne · Many agents. One workspace.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[Meet MateOne](docs/content/en/start/product.md) · [Quick start](#quick-start) · [Desktop app](docs/content/en/start/desktop.md) · [Dual-plane architecture](#dual-plane-architecture)

[GitHub · Source](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **Full-Stack Open Source (Rust + Java)** · **Zero-Java Personal Mode** · **30 Coding CLIs (16 ACP)** · **Zero Telemetry** · **5 Languages** · **Apache 2.0**

**MateOne is the full-stack open-source AI engineering workspace where nothing is hidden behind a closed cloud backend.** Compare two models or coding CLIs side-by-side in a pro-grade Arena, drive **30 installed coding CLIs** (even powered by local Ollama, LM Studio, or Magpie through the Rust Bridge), review every Git diff and worktree locally, and scale seamlessly to team workflows and human approvals.

[Try one prompt](docs/content/en/start/intro.md) · [Connect a CLI](docs/content/en/models/local.md) · [Review a patch](docs/content/en/workspace/review.md) · [Set up approvals](docs/content/en/workspace/workflow.md)

## MateOne at a glance

| Capability | What you get out of the box |
| --- | --- |
| **30 Coding CLIs + Bridge Proxy** | Auto-detect 9 domestic & 21 global CLIs (**16 with ACP warm pools** + Codex App Server), auto-probe configured models (TOML/JSON/YAML), filter **ACP Only**, run single or batch read-only tests, filter broken shims, and power any CLI with Ollama, LM Studio, Magpie, or custom API keys. |
| **Pro Arena PK & 3-Round Debate** | Quick matchup presets (`Local vs Cloud`, `Model vs CLI`, `CLI vs CLI`), A ⇄ B swap, **Blind Mode** masking models across PK + Round 2 critiques + Round 3 judge, inline **Line-Diff** (`Only Differences` + expandable identical folds), speed/multiplier/tok-s/cost summary strip, **W-L-T Leaderboard**, Copy/Save `.md` report, `Alt+B` / `Alt+D`. |
| **Native 4-Way Multimodal Pipeline** | Paste or drag images with inline lightbox annotation; Rust `llm-bridge` translates images across **OpenAI Chat ⇄ OpenAI Responses ⇄ Anthropic ⇄ Gemini** and delivers native attachments to `codex`, `opencode`, `aider`, and ACP peers. |
| **Parallel Agent Teams & Worktrees** | Split work across isolated Git worktrees, track per-turn ChangeSets with one-click rollback, inspect `/diff` line-by-line, and confirm high-risk actions via interactive approval cards. |
| **Workspace Craft** | Quick Workspace Popover (Extra Dirs + Worktrees), Pinned Plan/Todo bar, Interactive Clarification Cards, Voice Dictation, Queue-while-streaming, Long-paste fold, Multi-select Markdown / 2× PNG export, 12-week Monitor Heatmap, Custom Sidebar, `⌘F` / `⌘/` / `⌘±`. |
| **Solo → Full Open Team Plane** | Start with **Zero-Java** SQLite local mode on your laptop. Upgrade to **Hybrid** or **Docker Compose** team control plane (approvals, scheduler, goals, PR tracking, IM bots, RBAC, FinOps) — 100% open source in this repository. |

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

Keep the terminal open. Visit [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [connect one model](docs/content/en/models/models.md) and send “Reply with OK” without attachments. A reply confirms the model connection. A local CLI using a cloud model may send prompts and code off your machine.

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

[MateOne](http://127.0.0.1:3000) · [Install and troubleshoot](docs/content/en/start/install.md) · [Connection modes](docs/content/en/start/settings.md)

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

[Try a design review](docs/content/en/start/intro.md) · [Compare models](docs/content/en/workspace/arena.md)

## 2 · Build together

Open the repository in the desktop app. Pick any of your **30 coding CLIs** (Claude Code, Codex, Gemini CLI, Kimi Code, Qoder, Qwen Code, CodeBuddy, WorkBuddy, Taiyi, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex, and more) and ask a question the code can settle.

```text
Find the delete handler, the Undo notification and the timer cleanup code.
List the files and functions. Does a second deletion cancel the first timer?
Show the evidence and write a failing test. Wait for my approval before changing the implementation.
```

For a quick check, attach relevant files with `@` or paste annotated screenshots directly into the composer. For a larger change, have one member of an [Agent Team](docs/content/en/workspace/orca.md) trace the timer while another writes a regression test. Set up separate worktrees before choosing **Plan & Run**. That button starts work immediately.

[![Git Diff · Inspect the changes beside the conversation](docs/public/readme/en-diff.png)](docs/public/screens/en-diff.webp)

Use `/diff` to see whether each note has its own timer and whether the test covers both deletions. **`/review` immediately sends unstaged changes.** Check staged edits separately. Confirm what you can share before sending code to a cloud model.

[Local tools](docs/content/en/models/local.md) · [Code review](docs/content/en/workspace/review.md)

<details>
<summary>Workspace shortcuts and monitoring</summary>

- Use `/connect` for providers, local engines or messaging bots, `/hire` for companions and `/task` for tasks.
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

[Workflow approvals](docs/content/en/workspace/workflow.md) · [Scheduled tasks](docs/content/en/workspace/agents.md)

## Why full-stack open dual-plane?

| Dimension | Single-CLI Terminal Wrappers | Open Client + Closed Cloud Backend | **MateOne (Full-Stack Open Dual-Plane)** |
| --- | --- | --- | --- |
| **Backend source code** | None / local script only | Closed-source proprietary server | **100% Apache 2.0 in this repo** (Rust + Java) |
| **Offline / zero-login completeness** | Single terminal only | Core team features locked behind cloud account | **Complete solo workspace** (Zero-Java SQLite) |
| **Supported coding CLIs** | 1 CLI | Typically 3–5 built-in engines | **30 CLIs** (16 ACP warm-pooled + batch test) |
| **Run CLIs via local Ollama / Magpie** | Manual env hacks | Limited or cloud-routed | **Built-in 4-way Rust multimodal bridge** |
| **Arena PK & Consensus Debate** | Not included | Not included | **Built-in Blind Mode, Diff, W-L-T, `.md` export** |
| **Usage telemetry** | Varies | Often enabled by default in official builds | **Zero telemetry SDKs, zero tracking beacons** |

## Choose a connection mode

| Setup | Mode | Where work happens |
| --- | --- | --- |
| Solo on your computer (no Java, no database) | Local (Zero-Java) | The local engine reads the selected folder and runs installed CLIs. |
| Team account and a local checkout | Hybrid | Java manages team accounts, shared sessions, and approvals. Your local Rust engine handles files, Git, and CLIs. |
| Browser access or containers alone | Remote Backend Only | The team backend uses the services and directories it can reach. |

[Connection settings](docs/content/en/start/settings.md) · [Local data and backups](docs/content/en/engineering/storage.md)

## Dual-plane architecture

**Why can you see team chats but not your local repository?** The two requests take different paths. In hybrid mode, the workspace asks Java for team data and can reach the local Rust engine directly. The dashed arrow shows an optional connection from Java to Rust services configured on the server.

[![Workspace, Java control plane, Rust execution plane and storage](docs/public/architecture.png)](docs/public/architecture.svg)

Both desktop and Compose use unified Rust ports `8081–8084`. If `/diff` fails, locate the checkout first and check the corresponding `agent-runtime`. Even a locally installed CLI may contact a cloud model.

[Trace a request](docs/content/en/engineering/architecture.md) · [Build an installer](docs/content/en/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## Privacy & zero telemetry

- **Zero third-party analytics SDKs, zero telemetry beacons, and zero mandatory cloud accounts.** Neither the source build nor desktop builds phone home with usage statistics.
- **Local-first credentials & auditability.** Stored API keys use AES-256-GCM encryption; execution traces maintain tamper-evident hash chains.
- **Explicit routing transparency.** The composer and model badges clearly show whether a request stays on local Ollama/LM Studio or routes to a cloud API or Magpie group.

## Learn more

Running Codex, Claude Code or Gemini CLI side by side? [Compare local CLI management in Orca, T3 Code, AionUi, cmux, Happy and MateOne](docs/content/en/start/compare.md).

Already using Magpie? [Connect its gateway](docs/content/en/models/local.md#connect-magpie) to sync the models and routing groups you have enabled.

- **Use the workspace** · [Documentation home](docs/content/en/start/home.md) · [30 Local CLIs & bridge reference](docs/CLI_AND_BRIDGE.md) · [Complete Chinese reference](docs/USER_GUIDE.md)
- **Deploy and integrate** · [Install and quick start](docs/content/en/start/install.md) · [API reference](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribute** · [Contributing guide](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md) · [All documentation](docs/README.md)

## Get help or contribute

[Report a bug](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Report vulnerabilities privately](SECURITY.md)

Include your OS, connection mode, steps and expected result. Redact keys, private paths and project content. For a first contribution, reproduce a setup issue and add the missing check to the [five guides](docs/README.md).

MateOne is licensed under [Apache 2.0](LICENSE) (see [NOTICE](NOTICE)).
