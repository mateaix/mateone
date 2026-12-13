# Chat and context

Give the model just the files, changes or memories it needs for this task.

## Attach a file

Choose a project with the folder button, type `@` and find a file. Check its tag before sending. Leave out keys and environment files.

## Use slash commands

Type `/` to open the menu. Some commands run immediately and others fill in a draft. Read the description before choosing.

![Command menu · Check the action type before choosing a command](../../../public/screens/en-palette.png)

- `/files` opens the file browser. `/diff` shows Git changes.
- `/plan` prepares an implementation plan. `/test` helps identify test cases.
- `/new` starts a separate conversation.

If two files share a name, check their paths. Use `/clear` to remove a draft and its attachments. Use `/new` to leave the current discussion behind. Before choosing `/review`, read the warning in [Review changes](review.md).

## Ask for evidence

Try “Use only the two attached files. Where does the login error message come from? Name the function and tell me what evidence is missing.”

## Invoke AI Companions (`@`) and Engineering Guardrails

- **Real Companion Execution**: Attaching a Companion with `@` displays its resolved execution route (e.g. `→ Codex CLI`) on the chip, injects the companion's role prompt as true system instructions, and auto-routes to its bound local CLI so it inspects real files rather than guessing. Mentioning two companions (`@A @B`) runs both side-by-side in comparison mode for one-click adoption.
- **Permission Gates, Worktrees & Rollback**: Approve or deny pending CLI tool calls directly in the stream (`Allow Once` / `Allow Always` / `Deny`), review per-turn Git ChangeSets, revert a turn cleanly in one click, or spin up an isolated Git worktree from the **Diff** drawer tab.
- **Live Telemetry & Monitor**: Your selected model persists across reloads and tabs, while the header telemetry pill links straight to the **Monitor** drawer tab for live token, cost, and runtime process metrics.
