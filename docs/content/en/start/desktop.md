# Open a project on your computer

A browser is enough for team models. Use the desktop app for local files, Git and signed-in tools such as Codex. It checks for an existing local engine before starting one.

## Find an installer

[GitHub · Source code](https://github.com/mateai/mateone) · [GitHub Releases · Desktop releases](https://github.com/mateai/mateone/releases)

Pick the package matching your OS and CPU architecture and verify against `SHA256SUMS.txt` from Releases:

| Platform & CPU | Installer | First-launch note |
| --- | --- | --- |
| macOS (Apple Silicon M1–M4) | `.dmg` (`aarch64`) | Drag into Applications; for unsigned preview builds blocked by Gatekeeper, run `xattr -dr com.apple.quarantine /Applications/MateOne.app` once |
| macOS (Intel) | `.dmg` (`x86_64`) | Same Gatekeeper note for unsigned preview builds |
| Windows (64-bit) | `.exe` (NSIS, optional `.msi`) | Double-click to install; for unsigned preview builds click **More info → Run anyway** on SmartScreen |
| Linux (64-bit) | `.deb` / `.AppImage` (`x86_64`) | Install `.deb` via `apt` on Debian/Ubuntu, or `chmod +x` and run `.AppImage` |

From a source checkout, follow **Run from source** below or run `mateone start --open`.

## First launch

For solo work on your own computer, click **Skip Sign-In (Local Mode)**—no Java or database required. Files, Git diffs, 15 local CLIs, Ollama/Magpie, local memory, and background Cron schedules all work locally.

For a team account, expand **Remote Java Backend** on the login screen, confirm the server URL, and sign in. The desktop app does not download model weights or start your team's Java backend.

![Check local services under Settings → General and Appearance.](../../../public/screens/en-settings.png)

Choose hybrid mode for shared accounts and local files. Start a chat, select a project folder and type `/files`. See [Local tools](../models/local.md) for Codex or [Troubleshooting](../support/help.md) if the folder is empty.

## Run from source

Install Node.js, npm, Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Run the following in the repository root for a native build.

```bash
npm --prefix apps/web ci
npm --prefix apps/desktop install
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli
```

After building the engine, choose the commands for your platform.

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p apps/desktop/src-tauri/binaries
cp rust/target/release/mateone "apps/desktop/src-tauri/binaries/mateone-$target"
npm --prefix apps/desktop run dev
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item rust/target/release/mateone.exe "apps/desktop/src-tauri/binaries/mateone-$target.exe"
npm --prefix apps/desktop run dev
```

The desktop command starts the web server. Free port 5173 first. To package the app run `npm --prefix apps/desktop run build` and check `apps/desktop/src-tauri/target/release/bundle/`.

[Desktop packaging](../engineering/packaging.md) · [Architecture](../engineering/architecture.md) · [Local data](../engineering/storage.md)
