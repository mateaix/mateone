# Open a project on your computer

A browser is enough for team models. Use the desktop app for local files, Git and signed-in tools such as Codex. It checks for an existing local engine before starting one.

## Find an installer

[GitHub · Source code](https://github.com/mateaix/mateone) · [GitHub Releases · Desktop releases](https://github.com/mateaix/mateone/releases)

Both public URLs currently return 404. No public installer could be verified. If your team supplied a build, choose the package for your OS and processor. With a source checkout, follow the steps below.

## First launch

For a team account, expand Remote Java Backend on the login screen, check the server and sign in. To try local tools, choose Continue Locally. The app does not install models or start the team Java backend.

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
