# Connection and appearance

Open Settings at the bottom left to choose your language, theme, and connection mode—including whether you want to run MateOne personally without Java or connect to a team backend.

![General settings · Appearance above the two service planes](../../../public/screens/en-settings.webp)

## Choose a mode

- **Local (no Java needed):** best for solo work (`mateone start --open` or `/chat?mode=local` enters this mode directly). Chat, 30 local CLIs, Ollama/Magpie, Git diffs, local memory, companions, and background Cron schedules all run on your computer with zero telemetry.
- **Hybrid:** use team accounts, shared chats, and workflow approvals together with files and CLIs on your computer.
- **Backend only:** rely purely on team services; a remote server cannot directly read folders on your computer.

| Everyday capability | Local (Zero-Java) | Hybrid / Team backend |
| --- | --- | --- |
| Chat, Arena PK & Consensus Debate | Included | Included |
| Local files, `/diff` & 30 coding CLIs | Included | Included (Hybrid) |
| Companions, local memory & Cron schedules | Included (`~/.mateone/`) | Included (shared) |
| Team accounts, shared quotas & approvals | — | Included |

Test both connections separately: send a short message without files, then run `/files` on a known folder. If only `/files` fails, check the local runtime before changing API keys.

If the checks disagree, [troubleshoot by symptom](../support/help.md).

## Check what leaves your computer

A local CLI can still call a cloud service. Before attaching files or diffs, check your model endpoint and CLI account. For offline work, download the weights first and verify that tools do not contact outside services.

## Adjust reading preferences

On first visit, MateOne detects your browser language automatically, and you can switch anytime between English, Simplified Chinese, Japanese, Spanish, and Korean (saved locally). Choose light, dark, High Contrast Dark, Midnight OLED, or system appearance. Use the top-bar reading appearance popover to scale chat text (`90%–125%` via `⌘-` / `⌘+` / `⌘0`) and pick a user bubble style (Tinted, Outlined, or Minimal), customize sidebar navigation order/pins under the More menu, and view the 12-week activity heatmap inside Monitor. The documentation site stores its own language and theme separately.

**Why did the language change back?** A newer Runtime preference can override the browser copy. Reconnect the intended Runtime, choose the language again and reopen the same workspace.

## Built-in runtimes

Open Settings → General & Appearance → Built-in Runtimes to check availability, versions, and paths for `Node.js`, `Python 3`, `uv / uvx`, `Git`, and `Blender 3D` in one place—without opening a terminal.

- **One-click install:** On macOS (`brew`) and Windows (`winget`), click **Install** right beside any missing runtime; when no package manager is available, an official download link is provided.
- **Inline install inside projects:** If a project needs `node`, `python3`, or `blender` when you click **Start**, the project runner bar shows an inline **Install** button and automatically rechecks once installed.
