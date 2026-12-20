# Meet MateOne

Ask a question, compare two answers and bring a coding agent into your project. You only need one working model for your first conversation.

![New conversation · Choose a model or CLI below the message box](../../../public/screens/en-chat.webp)

## Choose a starting point

- **Your team has a workspace:** sign in at the address they shared and choose New. If the list is empty, [connect a model](../models/models.md).
- [Start locally](install.md) with Rust and Node.js. You can try one model without a team account.
- **Already running a local agent?** Check the engine addresses in [Connection and appearance](settings.md).

## Send your first message

Pick a model, paste this example and press Enter. Shift + Enter adds a line break.

```text
Users have 10 seconds to undo deleting a note. Someone deletes two notes in a row, then refreshes.
Write three acceptance tests. Include the action, visible feedback and final state for each.
```

Follow up with “How should the two timers appear?” If you have a second model, [compare answers](../workspace/arena.md).

For a concrete test, delete “Report” at second 0 and “Budget” at second 6. Undo “Budget” at second 9. If each note has its own timer, “Report” should have just one second left. Ask which behavior after a refresh still requires a product decision.

![Example draft before sending. Choose the model below the message.](../../../public/screens/en-draft.webp)

## Find your way around

The sidebar holds your conversations. Use the composer to attach context and select a model. Open Code and Terminal at the top right to inspect files. The screenshots show local mode without a connected account or model.
