<p align="center">
  <a href="docs/public/logo.svg"><img src="docs/public/logo.png" width="96" height="96" alt="MateOne" /></a>
</p>

<h1 align="center">MateOne</h1>

<p align="center"><strong>Many agents. One workspace.</strong></p>

**English** · [简体中文](README.zh-CN.md)

**MateOne is an open-source workspace for AI agents.** Give two models the same product brief, compare the gaps they find, then ask a coding agent to turn the decision into a plan using your project files.

[Quick start](#quick-start) · [Try a design review](#try-a-design-review) · [Choose a connection mode](#choose-a-connection-mode) · [Desktop app](docs/content/en/start/desktop.md) · [User guide (Chinese)](docs/USER_GUIDE.md)

## What do you want to do?

| Task | How to do it in MateOne |
| --- | --- |
| Review a design | Open **Arena**, send the same brief to two models, compare their answers side by side and adopt the more useful one. |
| Invoke AI Companions (`@`) | Type `@Companion` in chat to route directly through the companion's bound CLI harness with its system persona; attach `@CompanionA @CompanionB` in one message to race both side by side and adopt the winner. |
| Approve edits & roll back safely | Approve or deny CLI tool/command gates inline (`Allow Once` / `Allow Always` / `Deny`), inspect per-turn file ChangeSet diffs, spin up an isolated Git worktree, or revert any turn in one click. |
| Monitor runtime & token spend | Click the header telemetry pill or open the **Monitor** tab in the workspace drawer to inspect live tokens, cost, context utilization, active CLI processes, and evict idle pools. |
| Set up or create via chat | Type `/connect` to link model providers, local engines or IM bots; `/hire` to create an AI companion; `/task` to create a tracked task or schedule. |
| Explore an unfamiliar project | Type `@` in the composer, select key files and ask how a user action travels from the interface to the backend. |
| Check changes before a commit | Select a working directory, inspect your changes with `/diff`, then run `/review` to ask an agent to review the Git diff. |
| Divide work among agents | In **Orca**, assign implementation, testing and review to separate agents and follow their progress. |
| Repeat a team process | Connect tasks in **Workflows** and add approval steps where someone needs to make a decision. Use **Automations** for recurring tasks. |

## Quick start

Already have a team workspace? Open the URL your team gave you, sign in and start at step 2.

To try a self-hosted workspace, install Docker with Compose and run this from the repository root:

```bash
docker compose up --build -d
```

1. Once the services are ready, open [MateOne](http://127.0.0.1:3000) and register, sign in, or click **Continue Locally (Skip Login)**.
2. Open **Settings → Model Providers** (or the bottom-left **Model Providers** icon) and check for an available model. If the list is empty, add a provider and configure its API key, or [connect a local model service (Chinese)](docs/CLI_AND_BRIDGE.md).
3. Click **New**, choose a model near the message box and try the example below.

Docker starts the workspace and its supporting services (`postgres`, `mateone-rust`, `mateone-java`, `mateone-web`), without installing model weights or mounting your host project directory automatically. In Docker-only mode (when no local Rust daemon is running on `127.0.0.1:8081–8084`), switch **Settings → Backend & Local Runtime** to **Remote Backend Only**. To work directly with files, Git or coding CLIs on your computer, follow the [local and desktop setup guide (Chinese)](docs/DEPLOYMENT.md).

## Try a design review

Imagine you’re designing a notes app. Paste this into a new conversation:

> Users have 10 seconds to undo deleting a note. What happens if someone deletes two notes in a row and refreshes the page before the countdown ends? Identify the missing decisions, recommend how the interface should behave and write three testable acceptance criteria.

If you have two models available, enable **Arena** and choose a model for each side before sending. With one model, send the prompt directly.

<p align="center">
  <img src="docs/public/screens/en-arena.png" alt="MateOne Arena side-by-side comparison" width="840" />
</p>

Check whether each answer explains **which note gets restored, whether the timers run independently and what survives a refresh**. Adopt the clearer answer, then ask for a state transition table with the user action, visible feedback and resulting data state.

## Choose a connection mode

In **Settings → Backend & Local Runtime**, choose a mode based on where you want tasks to run. You can also switch UI language (`English`, `简体中文`, `日本語`, `Español`, `한국어`) under **Settings → Appearance & Language**.

| Mode | When to use it | Where requests go |
| --- | --- | --- |
| **Hybrid (Remote + Local)** *(default)* | Your team shares a backend and you code on your computer. | The Java backend manages sessions and workflows. The workspace also connects directly to your local Rust engine (`8081–8084`). |
| **Remote Backend Only** | You want browser access to models and tools your team provides (or Docker all-in-one without a local host daemon). | Requests go through the configured backend and its linked services. |
| **Local Offline** | You want to run strictly with models or coding CLIs installed on your computer. | The workspace talks only to your local Rust runtime. Available features depend on your local setup. |

**Check the context before sending.** Attached files and Git diffs may travel with your prompt to the selected model. A CLI running locally can still contact a cloud service. Check the model endpoint and CLI configuration before sharing private code.

## Dual-Plane Architecture

Java manages accounts, permissions, sessions and workflows. Rust handles model routing, CLI execution, device connections and tool calls. In hybrid mode, the workspace can reach both directly. The dashed arrow shows how Java can also call configured Rust services.

[![MateOne request paths from web and desktop clients to Java, Rust, storage and tools](docs/public/architecture.png)](docs/public/architecture.svg)

## Learn more

- **Use the workspace** · [User guide (Chinese)](docs/USER_GUIDE.md) · [Local CLIs and model bridge (Chinese)](docs/CLI_AND_BRIDGE.md)
- **Deploy and integrate** · [Local development, desktop and team deployment (Chinese)](docs/DEPLOYMENT.md) · [API reference](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribute** · [Contributing guide](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [All documentation](docs/README.md)

MateOne is licensed under [Apache 2.0](LICENSE).
