# Agent Teams

Use [Arena](arena.md) for two answers to one question. Use Agent Teams when one member needs a code trace and another needs a regression test.

## Choose roles

![Open More in the sidebar to find Agent Teams and Workflows.](../../../public/screens/en-more.webp)

Open Agent Teams from More. Pick a preset or create a team. Check that each engine is installed and signed in before assigning work.

![Start with a team preset or define your own roles.](../../../public/screens/en-orca.webp)

## Decide who gets which task

Choose the planning mode and ask one member to locate the timer and another to list the visible Undo buttons at 0, 6, 9 and 10 seconds. Ask for a read-only pass first. **Plan & Run starts the workers immediately.** Draft the plan in chat first if you need to review it.

Use Broadcast to send identical instructions to everyone. Run one member separately for a targeted follow-up.

## Check the reports

A summary can appear with only some reports in. Compare the timeline with the assignments. If a member could not open the checkout, fix the path and rerun that member, then choose Synthesize. Use an approval request to settle open questions such as what happens on refresh.

## Review before merging

Assign separate worktrees before concurrent edits. Verify the actual repository and branch. Agent Teams uses a preset root that may differ from your chat folder. Check Diff and any commits. Merge requests a real merge and cleanup of the worktree. Check the target branch and tests first. See [workflow approvals](workflow.md).

Merge commits pending changes, including new non-ignored files, into the worker branch first. It then merges into the original checkout’s active branch. [Choose a tool](../start/compare.md)

Run these commands in the worker checkout, then in the target checkout. Stop if the branch is wrong or an unexpected file appears. Merge can include new files via `git add -A`.

```bash
git rev-parse --show-toplevel
git branch --show-current
git status --short --untracked-files=all
```
