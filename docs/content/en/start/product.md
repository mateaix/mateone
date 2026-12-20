# Many agents. One workspace.

MateOne is an open-source AI workspace. Start with a bug report, compare two explanations and ask a coding agent to check the repository. Here’s how a ten-second promise can turn into a six-second window.

[Get started](intro.md) [Connect a model](../models/models.md) [Choose a tool](compare.md)

## Two deletions. What does Undo bring back?

“Allow Undo for ten seconds.” Delete Report at 0s, then Budget at 6s. At 9s you press Undo. Switch between these sample answers to test the promise.

- **Latest only** The new notification replaces the previous one.

  At 9s, Budget returns. Report lost its Undo button at 6s, four seconds early.

- **Independent timers** Each note keeps a named Undo button.

  At 9s, undo Budget. You still have a second to recover Report, too.

If you choose independent timers, write down the test. Deleting a second note must leave the first button and its original deadline intact.

**Reverse the test.** Restore Report at 9s instead. Budget should expire at 16s. If both buttons disappear, the timers are still coupled.

## Ask once, compare both answers

In Arena, select two models and ask what appears at 6, 9 and 10 seconds. Each side makes a separate request and may incur a charge.

![Choose the two models in Arena.](../../../public/screens/en-arena.webp)

If A gets the timing right but B mentions a page refresh, copy B’s question before accepting A. Only the accepted answer joins the chat. For a second pass, choose **Start Consensus Debate** and check which assumptions the two sides challenge. [Compare models](../workspace/arena.md)

## Check the actual code

Open your repository on desktop. You can [split the work in Agent Teams](../workspace/orca.md) if you want separate implementation and test reports. Ask a coding agent to locate the delete handler, notification and timer, then propose a failing test before editing. Use `/diff` to see whether the second deletion still cancels the first timer. `/review` sends unstaged changes immediately. Check what you can share before using a cloud model.

![Inspect the Git changes in the workspace.](../../../public/screens/en-diff.webp)

[Local tools](../models/local.md) · [Code review](../workspace/review.md)

## Decide what needs approval

With the team backend, run copy review and regression checks in parallel. Route both results to an approver. The next configured step determines what happens after approval.

![A human approval step in a workflow.](../../../public/screens/en-approval.webp)

[Test a scheduled task](../workspace/agents.md) · [Set up approvals](../workspace/workflow.md)

## Pick your starting point

Use a team model for your [first review](intro.md), [connect your API key](../models/provider.md) or open a repository in the [desktop app](desktop.md). Check [local data](../engineering/storage.md) for chat storage. Cloud models still receive requests.
