# Agents and schedules

Save recurring instructions as a companion. Use automation to run work on a schedule.

## Create a companion

Type `/hire` and describe a role such as a documentation reviewer who flags missing prerequisites and broken links. Check its profile and model in the sidebar, then test a short paragraph.

Choose one of 16 icons and eight colors, use an initial or add your own emoji. Clear the optional default model and save a new version to remove a previous choice.

![Preview the reviewer’s icon and color.](../../../public/screens/en-companion.webp)

![Draft a reviewer with /hire. Check the saved profile before scheduling a task.](../../../public/screens/en-hire.webp)

## Schedule a task

Use `/task` with a time, source and outcome, such as a Monday summary of unresolved issues. Check the saved schedule, time zone and permissions in Automations.

In personal / local mode, schedules are executed persistently in the background by the local Rust runtime (supporting shell commands and installed local CLIs) and automatically hibernate after five consecutive failures—they keep firing even after you close the browser tab.

![Check the schedule, engine and folder.](../../../public/screens/en-schedule.webp)

## Try one run

Select Run Now and inspect the run history. Pause the schedule before changing its instructions or data source.

A scheduled task needs its own instructions. Include the file name, checks and output format. For example, “Read README.md and quote each step missing a working directory. If you cannot open the file, report the path.” Check the run history for an actual result, not just a start time.

**Why did the local schedule stop?** Keep the computer awake and Runtime running. After five consecutive failures, check for `hibernated`. Fix the reported error and reactivate the task. Returning to `active` resets the failure count and recalculates the next run.

## Choose backup models

In the companion profile, choose a default model and up to five alternatives in priority order. Check access and data sharing rules for each provider before adding it.

[Test the instructions in chat](chat.md) before scheduling them. Use a [workflow](workflow.md) if a person must approve the next step.

## One-click run and zero-Cron schedules in projects

To launch a managed project or run it on a daily cadence, you do not need to open a terminal or write Cron syntax.

- **One-click startup:** Open **Projects** and pick a project. The runner bar automatically detects Node.js, Python, static HTML, or `.blend` projects with **Start**, **Open Web**, **Logs**, and **Stop** (sending `SIGTERM` for graceful shutdown so lock files are cleaned up before restarting).
- **Zero-Cron schedules:** Use the **Automatic Schedule** card right below the runner bar to choose presets (`Daily 08:30`, `Daily 09:00`, `Weekdays 09:00`, `Hourly`) with an auto-suggested command (`node src/cli.mjs` / `npm start`). Once enabled, you can trigger **Run Now**, **Pause** / **Resume**, or click **Manage All** to open Automations.
