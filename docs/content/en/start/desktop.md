# Open a project on your computer

A browser is enough for team models. Use the desktop app for local files, Git and signed-in tools such as Codex. It checks for an existing local engine before starting one.

## Find an installer

[GitHub · Source code](https://github.com/mateaix/mateone) · [GitHub Releases · Desktop releases](https://github.com/mateaix/mateone/releases) · [Gitee Releases · Mirror](https://gitee.com/mateos/mateone/releases)

Pick the package matching your OS and CPU architecture and verify against `SHA256SUMS.txt` from Releases:

| Platform & CPU | Installer | First-launch note |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Developer ID signed & Apple notarized; drag MateOne into Applications. |
| macOS (Intel) | `.dmg` (`x86_64`) | Developer ID signed & Apple notarized; drag MateOne into Applications. |
| Windows (64-bit) | `.exe` (NSIS) | Open the installer and verify checksums against `SHA256SUMS.txt`. |
| Linux (64-bit) | `.deb` / `.rpm` (`x86_64`) | Install `.deb` via `apt` on Debian/Ubuntu, or `.rpm` via `dnf` on Fedora/RHEL. |

**No matching installer or an unexpected publisher?** Stop and check the release and CPU architecture. Use the [source build](install.md) to try the web workspace, or build the desktop window below.

Starting from `v0.2.0`, **Settings → General and Appearance → Desktop Updates** provides Ed25519-signed in-app auto-updates via GitHub Releases with Gitee fallback. Users on `v0.1.0` should install the latest `v0.2.x` release directly over it once; settings and `~/.mateone/` data are preserved.

## First launch

For solo work on your own computer, click **Skip Sign-In (Local Mode)**—no Java or database required. Files, Git diffs, 30 local CLIs (16 ACP warm-pooled), Ollama/Magpie, local memory, and background Cron schedules all work locally.

For a team account, expand **Remote Java Backend** on the login screen, confirm the server URL, and sign in. The desktop app does not download model weights or start your team's Java backend.

![Check local services under Settings → General and Appearance.](../../../public/screens/en-settings.webp)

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
