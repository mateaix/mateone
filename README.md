[![MateOne · Many agents. One workspace.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

**English** · [简体中文](README.zh-CN.md)　｜　[Meet MateOne](docs/content/en/start/product.md) · [Quick start](#quick-start) · [Desktop app](docs/content/en/start/desktop.md) · [Dual-plane architecture](#dual-plane-architecture)

**MateOne is an open-source workspace for AI agents.** Compare two models on the same brief, ask coding agents to check the decision against your repository, and give a teammate the final say before release.

Imagine a civilization that can listen across a galaxy (**L3**), coordinate work across galaxies (**L4**), and agree on rules across independent worlds (**L5**). Here’s that science-fiction metaphor on the scale of a single product decision.

> “Give users ten seconds to undo deleting a note.”

## L3 · Compare ideas

**Delete Report at 0 seconds, then Budget at 6. At 9 seconds, press Undo. Which note can you get back?**

Open **Arena** and ask both models to describe the screen at 6, 9 and 10 seconds. Look for the moment the first button disappears.

| Possible design | What happens after you restore Budget at 9 seconds? |
| --- | --- |
| The latest notification replaces the previous one | Report lost its Undo button at 6 seconds, four seconds early. |
| Each note has its own timer | You have one second left to recover Report. Restoring Budget leaves that deadline intact. |

[![Arena · Choose two models for the same question](docs/public/readme/en-arena.png)](docs/public/screens/en-arena.png)

Choose the second design and you have a testable rule. **Deleting a second note must leave the first Undo button available until its original deadline.** Copy anything worth saving from the other answer before accepting one. Each model receives its own request and may charge separately.

[Try a design review](docs/content/en/start/intro.md) · [Compare models](docs/content/en/workspace/arena.md)

## L4 · Build together

Open the repository in the desktop app. Give a coding agent the rule and ask a question the code can settle.

```text
Find the delete handler, the Undo notification and the timer cleanup code.
List the files and functions. Does a second deletion cancel the first timer?
Show the evidence and write a failing test. Wait for my approval before changing the implementation.
```

Use `@` to add relevant files or assign implementation, testing and review to separate agents in Orca. Give agents editing the same repository separate file scopes or independent Git worktrees.

[![Git Diff · Inspect the changes beside the conversation](docs/public/readme/en-diff.png)](docs/public/screens/en-diff.png)

Use `/diff` to see whether each note has its own timer and whether the test covers both deletions. **`/review` immediately sends unstaged changes.** Check staged edits separately. Confirm what you can share before sending code to a cloud model.

[Local tools](docs/content/en/models/local.md) · [Code review](docs/content/en/workspace/review.md)

## L5 · Deliver as a team

**The tests pass. Should Undo survive a page refresh?** Put that decision in the release workflow so the team sees it every time the feature changes.

1. Run a copy review and regression checks in parallel. Compare what the interface promises with the actual expiration times.
2. Bring both results to an approval step. Ask the product owner to confirm what happens after a refresh.
3. Continue with the configured next step. Deployment needs its own action and verification. Schedule recurring checks separately.

[![Workflow · Two checks converge on a human approval step](docs/public/readme/en-approval.png)](docs/public/screens/en-approval.png)

[Workflow approvals](docs/content/en/workspace/workflow.md) · [Scheduled tasks](docs/content/en/workspace/agents.md)

## Quick start

Have a team workspace? Sign in, select a model and try the question above. Already using Codex or another coding CLI? Follow the [desktop guide](docs/content/en/start/desktop.md) to work with a local repository.

For a self-hosted workspace, install Docker with Compose and run this from the repository root.

```bash
docker compose up --build -d
```

Open [MateOne](http://127.0.0.1:3000), register or sign in, and [connect a model](docs/content/en/models/models.md) under **Settings → Model Providers**. Start a new chat. One model is enough to try the prompt.

Compose starts the web app, Java, Rust and PostgreSQL. Supply model weights and mount host projects separately if needed. Choose **Remote Backend Only** when using just the container services.

<details>
<summary>Workspace shortcuts and monitoring</summary>

- Use `/connect` for providers, local engines or messaging bots, `/hire` for companions and `/task` for tasks.
- Mention a companion with `@` or mention two to compare their answers.
- Approve or deny tool requests in chat. Check each turn’s changes and look for later edits before reverting.
- Open Monitor to inspect tokens, costs, context usage and local processes, or release idle engines.
- Switch among English, Simplified Chinese, Japanese, Spanish and Korean in Settings.

</details>

## Choose a connection mode

| Setup | Mode | Where work happens |
| --- | --- | --- |
| Team account and a local checkout | Hybrid | Java manages team sessions and workflows. The local Rust engine handles files and Git. |
| Browser access or Compose alone | Remote Backend Only | The backend uses the services and directories it can reach. |
| Chats stored on your computer | Local Offline | Supported chat operations use local storage. Offline availability depends on the model and CLI. |

[Connection settings](docs/content/en/start/settings.md) · [Local data and backups](docs/content/en/engineering/storage.md)

## Dual-plane architecture

**Why can you see team chats but not your local repository?** The two requests take different paths. In hybrid mode, the workspace asks Java for team data and can reach the local Rust engine directly. The dashed arrow shows an optional connection from Java to Rust services configured on the server.

[![Workspace, Java control plane, Rust execution plane and storage](docs/public/architecture.png)](docs/public/architecture.svg)

The diagram shows desktop ports `8081–8084`. Compose uses `4900–4903`. If `/diff` fails, locate the checkout first and check the corresponding `agent-runtime`. Even a locally installed CLI may contact a cloud model.

[Trace a request](docs/content/en/engineering/architecture.md) · [Build an installer](docs/content/en/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## Learn more

- **Use the workspace** · [User guide (Chinese)](docs/USER_GUIDE.md) · [Local CLIs and model bridge (Chinese)](docs/CLI_AND_BRIDGE.md)
- **Deploy and integrate** · [Local development, desktop and team deployment (Chinese)](docs/DEPLOYMENT.md) · [API reference](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribute** · [Contributing guide](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [All documentation](docs/README.md)

MateOne is licensed under [Apache 2.0](LICENSE).
