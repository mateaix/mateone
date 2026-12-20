# Chat and context

Give the model just the files, changes or memories it needs for this task.

## Attach a file

Choose a project with the folder button (which opens the quick workspace popover for Extra Dirs multi-directory context, Git Worktrees, recent projects, and the full folder picker), type `@` and find a file. Check its tag before sending. Leave out keys and environment files. You can also paste or drag images with inline lightbox annotation (pen, rectangle, arrow), collapse long pastes into preview cards, use voice dictation in the composer or inline editor, and browse prompt history with `↑`/`↓`.

## Use slash commands

Type `/` to open the menu. Some commands run immediately and others fill in a draft. Read the description before choosing.

![Command menu · Check the action type before choosing a command](../../../public/screens/en-palette.webp)

- `/files` opens the file browser. `/diff` shows Git changes.
- `/plan` prepares an implementation plan. `/test` helps identify test cases.
- `/new` starts a separate conversation.

If two files share a name, check their paths. Use `/clear` to remove a draft and its attachments. Use `/new` to leave the current discussion behind. Before choosing `/review`, read the warning in [Review changes](review.md).

**How can I check a command without sending code?** Type `/diff` and choose the row labeled `/diff`. The list can also show `/review`, which sends the changes for review immediately.

![Compare the two matching commands before selecting one.](../../../public/screens/en-inspect.webp)

## Ask for evidence

Try “Use only the two attached files. Where does the login error message come from? Name the function and tell me what evidence is missing.”

## Ask a companion to review a change

Type `@` and choose a companion. Check the engine on its label before sharing files. Mention two companions for independent answers, or [split the work in Agent Teams](orca.md) for separate assignments.

Read the command and path before granting permission. For a one-time operation, choose **Allow Once**. Inspect the turn’s changes before reverting, especially if you edited the same files later.

You can switch to another conversation while a turn runs—the background task finishes safely and marks an unread dot in the sidebar. Send a follow-up while the assistant is still replying to queue it next, or stop early without losing the partial output already generated. Clickable `path:line` links jump straight into the Inspector (or reveal/open on desktop), SVG and Mermaid blocks open in a fullscreen lightbox, a pinned Plan/Todo bar and interactive clarification cards track progress, and multi-select export saves messages as Markdown or a 2× PNG card. Use `⌘F` for in-chat search and `⌘/` for the shortcut cheat sheet. Click the top usage pill to view the context breakdown and open Monitor (including the 12-week activity heatmap).

## Retry after a model error

Check `/diff` and the terminal first. Retry resubmits the previous prompt. If another model is available, select it and choose Switch & Retry. Earlier edits remain in place. If only the test failed, ask to rerun just that test.
