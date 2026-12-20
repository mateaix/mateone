[![MateOne · Many agents. One workspace.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · [Español](README.es.md) · [한국어](README.ko.md)　｜　[Meet MateOne](docs/content/en/start/product.md) · [Quick start](#quick-start) · [Desktop app](docs/content/en/start/desktop.md) · [Dual-plane architecture](#dual-plane-architecture)

[GitHub · Source](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> Personal mode without Java · 15 coding CLI integrations · 5 UI languages · Apache 2.0

**MateOne brings model comparison, local coding agents and team approvals into one open-source workspace.** Compare two interpretations of a requirement in Arena, ask a CLI you already use to find the relevant code, then review the Git diff before accepting the change.

[Try one prompt](docs/content/en/start/intro.md) · [Connect a CLI](docs/content/en/models/local.md) · [Review a patch](docs/content/en/workspace/review.md) · [Set up approvals](docs/content/en/workspace/workflow.md)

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

Open **Arena** and ask both models to describe the screen at 6, 9 and 10 seconds. Look for the moment the first button disappears.

| Possible design | What happens after you restore Budget at 9 seconds? |
| --- | --- |
| The latest notification replaces the previous one | Report lost its Undo button at 6 seconds, four seconds early. |
| Each note has its own timer | You have one second left to recover Report. Restoring Budget leaves that deadline intact. |

[![Arena · Choose two models for the same question](docs/public/readme/en-arena.png)](docs/public/screens/en-arena.webp)

If every note gets ten seconds, the acceptance test is simple. **Restore Budget at nine seconds. Report must still have its own Undo button until second ten.**

When both answers are in, choose **Start Consensus Debate** to let each side critique the other. Check the judge’s summary for assumptions, especially what happens on refresh. Critiques and the verdict add model calls.

[Try a design review](docs/content/en/start/intro.md) · [Compare models](docs/content/en/workspace/arena.md)

## 2 · Build together

Open the repository in the desktop app. Give a coding agent the rule and ask a question the code can settle.

```text
Find the delete handler, the Undo notification and the timer cleanup code.
List the files and functions. Does a second deletion cancel the first timer?
Show the evidence and write a failing test. Wait for my approval before changing the implementation.
```

For a quick check, attach the relevant files with `@`. For a larger change, have one member of an [Agent Team](docs/content/en/workspace/orca.md) trace the timer while another writes a regression test. Set up separate worktrees before choosing **Plan & Run**. That button starts work immediately.

[![Git Diff · Inspect the changes beside the conversation](docs/public/readme/en-diff.png)](docs/public/screens/en-diff.webp)

Use `/diff` to see whether each note has its own timer and whether the test covers both deletions. **`/review` immediately sends unstaged changes.** Check staged edits separately. Confirm what you can share before sending code to a cloud model.

[Local tools](docs/content/en/models/local.md) · [Code review](docs/content/en/workspace/review.md)

<details>
<summary>Workspace shortcuts and monitoring</summary>

- Use `/connect` for providers, local engines or messaging bots, `/hire` for companions and `/task` for tasks.
- Mention a companion with `@` or mention two to compare their answers.
- Approve or deny tool requests in chat. Check each turn’s changes and look for later edits before reverting.
- Open Monitor to inspect tokens, costs, context usage and local processes, or release idle engines. Compare estimated routing costs in [model settings](docs/content/en/models/accounts.md).
- Paste or drag images with inline lightbox annotation, attach Extra Dirs or switch Git Worktrees from the folder popover, use voice dictation, track progress with the pinned Plan/Todo bar and interactive clarification cards, and export selected messages as Markdown or a 2× PNG card.
- Customize sidebar navigation ordering and pins, review the 12-week activity heatmap in Monitor, tune reading text size (`⌘-`/`⌘+`/`⌘0`) and user bubble styles, and use `⌘F` (in-chat search) or `⌘/` (shortcut cheat sheet).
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

## Learn more

Running Codex, Claude Code or Gemini CLI side by side? [Compare local CLI management in Orca, T3 Code, AionUi, cmux, Happy and MateOne](docs/content/en/start/compare.md).

Already using Magpie? [Connect its gateway](docs/content/en/models/local.md#connect-magpie) to sync the models and routing groups you have enabled.

- **Use the workspace** · [Documentation home](docs/content/en/start/home.md) · [Local CLIs and model bridge](docs/content/en/models/local.md) · [Complete Chinese reference](docs/USER_GUIDE.md)
- **Deploy and integrate** · [Install and quick start](docs/content/en/start/install.md) · [API reference](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribute** · [Contributing guide](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md) · [All documentation](docs/README.md)

## Get help or contribute

[Report a bug](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Suggest a feature](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Report vulnerabilities privately](SECURITY.md)

Include your OS, connection mode, steps and expected result. Redact keys, private paths and project content. For a first contribution, reproduce a setup issue and add the missing check to the [five guides](docs/README.md).

MateOne is licensed under [Apache 2.0](LICENSE) (see [NOTICE](NOTICE)).
