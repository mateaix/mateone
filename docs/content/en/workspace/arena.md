# Compare answers

Send one prompt to two models. Each side makes a separate request and may incur a charge.

## Set up both sides

**Composer** → **Arena** → A / B

Enable Arena below the composer. Pick a model for A and another for B. Start with a text task so two agents cannot edit the same files at once.

![Arena · Choose both models before sending](../../../public/screens/en-arena.webp)

## Evaluate the answers

Use the [notes example](../start/intro.md#send-your-first-message). Which note is restored? Do the timers run independently? What survives a refresh?

```text
Compare two designs for Undo after deletions at 0s and 6s.
At 9s restore the second note. List the remaining buttons at 9s, 10s and 16s.
Label any assumption about reloading the page.
```

## Continue the conversation

Adopt the clearer answer and ask for a state transition table. If one side fails, check its permissions and quota before retrying.

Save any useful details from the other side before clicking Adopt Answer. MateOne writes the selected answer to the conversation and closes the comparison. It does not merge both replies. If one request fails, retry just that side.

## When answers disagree

Once both answers arrive, choose **Start Consensus Debate**. Each side reads the other’s proposal. A judge then summarizes the disagreement. The judge can also be model A. These calls may cost extra and share responses between models. Check the original brief before adopting the verdict. If it says nothing about refresh, keep that decision open. [Split work in Agent Teams](orca.md) when you need different tasks.
