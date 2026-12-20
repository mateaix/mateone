# Compare answers

Send one prompt to two models. Each side makes a separate request and may incur a charge.

## Set up both sides

**Composer** → **Arena** → A / B

Enable Arena below the composer. Use quick matchup presets (`Local vs Cloud`, `Model vs CLI`, `CLI vs CLI`) or click `⇄ VS` to swap A and B. Start with a text task so two agents cannot edit the same files at once.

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

Save any useful details from the other side before adopting. Use the summary strip to inspect speed delta, multiplier, line similarity, tokens, and slot cost; press `Alt+B` for **Blind Mode** (masking model names and suppliers across PK, Round 2 critiques, and Round 3 judge) and `Alt+D` for inline **Diff View** (`Only Differences` + expandable identical folds). Mark a **Tie** or adopt the winner to update your local **W-L-T Leaderboard**, and copy or download the `.md` report. Adopting writes the selected answer to the conversation and closes the comparison without merging both replies. If one request fails, retry just that side.

## When answers disagree

Once both answers arrive, choose **Start Consensus Debate**. Each side reads the other’s proposal. A judge then summarizes the disagreement. The judge can also be model A. These calls may cost extra and share responses between models. Check the original brief before adopting the verdict. If it says nothing about refresh, keep that decision open. [Split work in Agent Teams](orca.md) when you need different tasks.
