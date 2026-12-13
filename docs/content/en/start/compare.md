# Choosing a tool

Undo should last ten seconds. A user says the button vanished after six. Do you need a clearer rule, competing patches or one small fix? This guide compares documented workflows. Orca is a separate desktop app. MateOne’s built-in Orca team works without installing it.

- [Compare answers](#compare-answers)
- [Compare patches](#compare-patches)
- [Make one change](#make-one-change)
- [Hand off the result](#hand-off-the-result)

## Compare answers

[Open WebUI](https://docs.openwebui.com/features/chat-conversations/chat-features/multi-model-chats/) lets you ask multiple models, continue from one answer or merge replies. In [MateOne Arena](../workspace/arena.md), ask both sides the same question.

```text
I delete Report at 0 seconds and Budget at 6. At 9 seconds, where can I click to restore Report?
Which parts of your answer are assumptions?
```

![Select two models before sending.](../../../public/screens/en-arena.png)

If one model replaces the first button and the other keeps both, choose Start Consensus Debate. Each side critiques the other before a judge summarizes. The judge may be the left model. Additional calls share replies across models and may cost extra. Once you agree on the rule, you can stop without granting file access.

## Compare patches

[Orca’s parallel workflow](https://orca.dev/docs/recipes/parallel-agents) runs the same task in three isolated worktrees so you can compare diffs and pick a branch. In [MateOne teams](../workspace/orca.md), assign worktrees explicitly before concurrent edits. Broadcast the same request for competing fixes, or ask one member to trace timer cleanup while another writes a regression test. Plan & Run starts immediately. Check the timeline for missing reports before relying on a summary.

![Choose a team preset or define roles.](../../../public/screens/en-orca.png)

## Make one change

[Aider](https://aider.chat/docs/git.html) commits edits by default and provides `/undo`. In MateOne, inspect staged and unstaged changes with `/diff`. [Review](../workspace/review.md) sends unstaged changes immediately. The team worktree Diff shows only unstaged changes. Check new files, staged changes and commits separately. Merge commits pending files, merges into the original checkout’s active branch and requests cleanup.

## Hand off the result

Write down the expected outcome. Restore Report at nine seconds. Budget should remain recoverable until second sixteen. Record the tested branch and actual test result. Flag refresh behavior as undecided. For recurring releases, put this check in a [workflow](../workspace/workflow.md) with an approver.
