# Meet MateOne

Ask a question, compare two answers and bring a coding agent into your project. You only need one working model for your first conversation.

![New conversation · Choose a model or CLI below the message box](../public/screens/en-chat.png)

## Choose a starting point

- **Your team has a workspace:** sign in at the address they shared and choose New. If the list is empty, [connect a model](#connect-a-model).
- **Trying it on your computer?** Follow [Install and run](#install-and-run) to start with Docker.
- **Already running a local agent?** Check the engine addresses in [Connection and appearance](#connection-and-appearance).

## Send your first message

Pick a model, paste this example and press Enter. Shift + Enter adds a line break.

```text
Users have 10 seconds to undo deleting a note. Someone deletes two notes in a row, then refreshes.
Write three acceptance tests. Include the action, visible feedback and final state for each.
```

Follow up with “How should the two timers appear?” If you have a second model, [compare answers](#compare-answers).

## Find your way around

The sidebar holds your conversations. Use the composer to attach context and select a model. Open Code and Terminal at the top right to inspect files. The screenshots show local mode without a connected account or model.

# Install and run

Skip installation if your team already hosts MateOne. For a personal trial, start the full stack with Docker.

## Start the workspace

Install Docker with Compose. Open a terminal in the repository root, next to `docker-compose.yml`. The first build downloads dependencies.

```bash
docker compose up --build -d
docker compose ps
```

When the database, Java, Rust and Web services are running, open [MateOne](http://127.0.0.1:3000), register or sign in, then open Settings → Model Providers.

If you only run Docker and have no local engine, select Remote Backend Only in Settings.

![Sign in with your team account or continue locally](../public/screens/en-login.png)

> Keep the default setup on a trusted development network. Replace default credentials before exposing services. Containers do not automatically mount your projects or download model weights.

## Connect a local project

Check whether the desktop app already started the local engine. Otherwise, install Rust and run this from the repository root. Keep the terminal open.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Choose hybrid or local mode. Check that local services point to `127.0.0.1` on ports 8081–8084. The containers use 4900–4903.

## Stop and restart

Run `docker compose stop` from the repository root and `docker compose start` to resume. Press Ctrl + C in the Rust terminal to stop a manually started engine.

# Connection and appearance

Open Settings at the bottom left. Choose the language, appearance and where requests run. Changing the theme leaves your connections alone.

![General settings · Appearance above the two service planes](../public/screens/en-settings.png)

## Choose a mode

- **Hybrid:** use shared sessions and workflows with files and CLIs on your computer.
- **Backend only:** rely on team services. A remote server cannot directly see your computer’s folders.
- **Local:** use installed models or CLIs. Features that require a backend may be unavailable.

## Check what leaves your computer

A local CLI can still call a cloud service. Before attaching files or diffs, check your model endpoint and CLI account. For offline work, download the weights first and verify that tools do not contact outside services.

## Adjust reading preferences

Choose light, dark or system appearance and the interface language. The documentation site remembers its own settings in this browser.

# Connect a model

Use a provider supplied by your team, your own key or a model already running on your computer.

![Model Providers · Choose a source on the left and inspect it on the right](../public/screens/en-models.png)

## Team and personal accounts

1. Go to Settings → Model Providers and select the source your team configured.
2. For a personal key, choose Add Provider and enter the endpoint and key in the configuration form. Never paste secrets in chat.
3. Test the connection and check that the model is visible. Return to New and select it below the message box.

## Local models

Start Ollama or LM Studio and verify that a model responds there. Check your local engine connection and refresh the model list. You can also enter `/connect` and ask to scan for local models.

## Coding CLIs

Install the CLI and sign in from a terminal first. Check its detection status under local CLI peers. Native authentication uses the CLI’s account. With Bridge, check the destination and billing account.

# Chat and context

Give the model just the files, changes or memories it needs for this task.

## Attach a file

Choose a project with the folder button, type `@` and find a file. Check its tag before sending. Leave out keys and environment files.

## Use slash commands

Type `/` to open the menu. Some commands run immediately and others fill in a draft. Read the description before choosing.

![Command menu · Check the action type before choosing a command](../public/screens/en-palette.png)

- `/files` opens the file browser. `/diff` shows Git changes.
- `/plan` prepares an implementation plan. `/test` helps identify test cases.
- `/new` starts a separate conversation.

## Ask for evidence

Try “Use only the two attached files. Where does the login error message come from? Name the function and tell me what evidence is missing.”

# Compare answers

Send one prompt to two models. Each side makes a separate request and may incur a charge.

## Set up both sides

Enable Arena below the composer. Pick a model for A and another for B. Start with a text task so two agents cannot edit the same files at once.

![Arena · Choose both models before sending](../public/screens/en-arena.png)

## Evaluate the answers

Use the [notes example](#send-your-first-message). Which note is restored? Do the timers run independently? What survives a refresh?

## Continue the conversation

Adopt the clearer answer and ask for a state transition table. If one side fails, check its permissions and quota before retrying.

# Review changes

Check the files an agent will see before asking it to review your work. You need a local engine and a Git repository with changes.

## Check the folder

Choose the repository root and run `/diff`. Compare the file list with `git status --short`. Untracked files may be missing from the diff.

## Request a review

Check for credentials or private data before using `/review` to attach the diff. To focus on one file, select it with `@` and ask for analysis without edits.

## Verify findings

Ask for the file, trigger and reproduction steps for each issue. Read the referenced code, run the existing tests and check `/diff` again before committing.

# Agents and schedules

Save recurring instructions as a companion. Use automation to run work on a schedule.

## Create a companion

Type `/hire` and describe a role such as a documentation reviewer who flags missing prerequisites and broken links. Check its profile and model in the sidebar, then test a short paragraph.

## Schedule a task

Use `/task` with a time, source and outcome, such as a Monday summary of unresolved issues. Check the saved schedule, time zone and permissions in Automations.

## Try one run

Select Run Now and inspect the run history. Pause the schedule before changing its instructions or data source.

# Workflows and approvals

Save repeated tasks as a workflow. You need a connected backend and permission to run it.

## Start small

Open Workflows and create a workflow. For release notes, collect changes, check for omissions and ask someone to review. Use sample text on the first run.

Edit the JSON in the creation dialog. In the default example, Plan Task branches into Rust Audit and Java Audit. Human Gate waits for approval before Merge & Ship. Labels describe the flow. Actual actions depend on node configuration.

## Set dependencies

Run copy and compatibility checks in parallel if neither needs the other. Wait for both before summarizing. Add an approval step before actions that need a human decision.

## Follow a run

Choose the saved workflow and select Execute Run. Read the preceding output before approving. If a run fails, inspect the first failed node’s inputs and permissions.

# Troubleshooting

First identify which part failed. A missing local file and a model that cannot respond have different causes.

## The site won’t open

Run `docker compose ps` and check the web port mapping for 3000. If the page loads but sign-in fails, inspect `docker compose logs --tail=60 mateone-java`.

## The model list is empty

Check the connection mode, provider, visibility and quota. Test local models in their own app before [checking the connection](#connect-a-model).

## Local files are missing

Verify the folder and engine ports. These commands check the default local bridge and runtime.

```bash
curl http://127.0.0.1:8081/health
curl http://127.0.0.1:8082/health
```

If 8082 is unavailable, [start the engine](#connect-a-local-project). If both checks pass, confirm the folder is local and the app has read permission.

## Report an issue

Include your OS, mode, steps and expected result. Remove tokens, emails, private paths and project content from screenshots and logs.
