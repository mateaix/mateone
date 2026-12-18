# Managing local CLIs

Codex is editing files and Claude Code needs input. Which workspace helps you find the right process, resume the task or hand it over? Compare five open-source tools for local coding CLIs with MateOne.

- [Orca · Compare patches](#orca--compare-patches)
- [T3 Code · Continue on another device](#t3-code--continue-on-another-device)
- [AionUi · Discover local agents](#aionui--discover-local-agents)
- [cmux · Track terminals](#cmux--track-terminals)
- [Happy · Share a session](#happy--share-a-session)
- [MateOne · Assign roles](#mateone--assign-roles)

MateOne’s built-in Agent Teams feature works without installing the standalone Orca desktop application.

Approximate GitHub stars on 13 December 2026. This comparison uses project documentation and MateOne source code, without performance benchmarks.

## Orca · Compare patches

[Orca](https://github.com/stablyai/orca) [★ 179.4k](https://github.com/stablyai/orca/stargazers) provides a desktop workspace for parallel coding agents. Follow the [parallel workflow](https://orca.dev/docs/recipes/parallel-agents) to try two fixes for a disappearing Undo button in separate Git worktrees. Run the same test in each, compare diffs and comment on a line before choosing a branch.

## T3 Code · Continue on another device

[T3 Code](https://github.com/pingdotgg/t3code) [★ 99.3k](https://github.com/pingdotgg/t3code/stargazers) uses agents already signed in on your computer. Desktop, browser and phone clients connected to the same server share threads. Approve the next step from your phone or hand a task from Claude to Codex.

Try starting a read-only investigation on desktop. From a second device, ask which file contains the timer before allowing edits.

## AionUi · Discover local agents

[AionUi](https://github.com/iOfficeAI/AionUi) [★ 34.8k](https://github.com/iOfficeAI/AionUi/stargazers) detects installed agents such as Claude Code and Codex. Run them in parallel sessions with independent context.

In team mode a leader delegates subtasks. Members exchange results through a mailbox and a shared task board. Check which settings you can reuse the next time you need the same reviewer.

## cmux · Track terminals

[cmux](https://github.com/manaflow-ai/cmux) [★ 29.2k](https://github.com/manaflow-ai/cmux/stargazers) shows branches, working directories, listening ports and notifications in a macOS terminal sidebar. Jump from a notification to the session that needs input.

Claude Code teammates can work in separate panes. Check their paths before parallel edits because a split pane alone does not isolate files.

## Happy · Share a session

[Happy](https://github.com/slopus/happy) [★ 25.1k](https://github.com/slopus/happy/stargazers) lets you invite a colleague into the same agent session. Both participants can watch and steer it. It reuses existing Claude and Codex logins and lets you continue from a phone.

Agree on who sends the next instruction. For independent patches, use separate sessions and worktrees.

## MateOne · Assign roles

Check the executable paths and logins for your [local CLIs](../models/local.md). Bind a different engine and permissions to each [companion](../workspace/agents.md). In [Agent Teams](../workspace/orca.md), assign worktrees before concurrent edits. Plan & Run starts immediately.

![Choose a team preset and check each role.](../../../public/screens/en-orca.png)

Ask one member to trace the timer and another to test this rule. Delete Report at zero seconds and Budget at six. Restore Report at nine. Budget must still be recoverable until sixteen. Check the timeline for missing reports. If code and tests were written in separate worktrees, run the test against the patched revision before merging. [Check staged and new files](../workspace/review.md) separately.

Already using Magpie? [Connect its model gateway](../models/local.md#connect-magpie) separately from your coding CLI.
