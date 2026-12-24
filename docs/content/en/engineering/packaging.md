# Desktop packaging

Build on the same OS and CPU architecture as the recipient. On Apple silicon, first test MateOne.app, then use the DMG to install it on a second Mac.

## Prepare the host

From the repository root, check Node.js 22.12 or later, npm, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Check Xcode tools on macOS, MSVC and WebView2 on Windows, or WebKitGTK 4.1 development packages on Linux.

![Choose one platform per build.](../../../public/diagrams/desktop-build.png)

[SVG](../../../public/diagrams/desktop-build.svg) · [PNG](../../../public/diagrams/desktop-build.png)

```bash
node --version
npm --version
rustc -vV
npm --prefix apps/web ci
npm --prefix apps/desktop install
```

Use the `host` from `rustc -vV` for both executables. Check the release version and identifier in `apps/desktop/src-tauri/tauri.conf.json`.

## Stage the engine

`mateone-desktop` manages the window. The bundled `mateone` executable handles Git, files and model requests. Tauri looks for `binaries/mateone` with a target suffix. Use one terminal and the default Cargo output directory. Stop on any error to avoid copying an old build.

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target "$target" &&
mkdir -p apps/desktop/src-tauri/binaries &&
cp "rust/target/$target/release/mateone" "apps/desktop/src-tauri/binaries/mateone-$target"
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target $target
if ($LASTEXITCODE -ne 0) { throw "Rust build failed" }
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item "rust/target/$target/release/mateone.exe" "apps/desktop/src-tauri/binaries/mateone-$target.exe"
```

On Apple silicon expect `mateone-aarch64-apple-darwin`. Keep the .exe extension on Windows. Repeat this step whenever the engine changes.

Before bundling on macOS or Linux, check that the staged binary runs and reports a version.

```bash
"apps/desktop/src-tauri/binaries/mateone-$target" version
```

## Build the installer

Run only the block for your OS. Tauri builds and embeds `apps/web/dist`. Java and the database are deployed separately.

**macOS**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles app,dmg
```

**Windows PowerShell**

```powershell
npm --prefix apps/desktop run build -- --target $target --bundles nsis
```

**Linux**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles deb
```

With `--target`, look in `apps/desktop/src-tauri/target/<target>/release/bundle/`. Without it the default is `target/release/bundle/` under src-tauri. Look in macos/ and dmg/ on Mac, nsis/ on Windows or deb/ on Linux. For MSI use `--bundles msi`. Linux also supports appimage and rpm with the appropriate packaging tools.

## Test before sharing

Install on a clean computer without a dev server or existing daemon. Check all four services in Settings, try `/files` in a scratch directory, then create a test chat and reopen the app to check [local data](storage.md). Install any external model tools separately.

On Apple silicon, select the intended DMG if several versions exist.

```bash
bundle=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle
file "$bundle"/macos/MateOne.app/Contents/MacOS/*
hdiutil verify "$bundle"/dmg/*.dmg
codesign --verify --deep --strict --verbose=2 "$bundle/macos/MateOne.app"
```

A valid disk image can still contain an incorrectly signed app. If verification fails, check the embedded executable and signing order, rebuild and verify again. Before tagging a public release, verify three final items:

- **Versions & lockfiles**: Align versions across `tauri.conf.json`, `apps/desktop/package.json`, `rust/Cargo.toml`, `apps/web/package.json`, and `java/pom.xml`, commit `apps/desktop/package-lock.json`, and keep `identifier` unchanged after launch.
- **Clean exit & GUI PATH**: Launch from Finder/Start menu and confirm Homebrew/npm/nvm CLIs are discovered; quit completely and verify no `mateone` background process remains.
- Verify macOS signing and notarization or the Windows publisher on a clean machine. If the OS blocks the installer, check the release files and rebuild with the correct signature.

[Tauri · Sidecar](https://v2.tauri.app/develop/sidecar/) · [macOS](https://v2.tauri.app/distribute/sign/macos/) · [Windows](https://v2.tauri.app/distribute/windows-installer/) · [AppImage](https://v2.tauri.app/distribute/appimage/)

## Troubleshoot the build

For a missing sidecar, check the suffix and `CARGO_TARGET_DIR`. If beforeBuildCommand fails, run `npm --prefix apps/web run build` separately. An rw. image may be temporary. If Git works only on your development machine, check for a reused daemon in [Architecture](architecture.md).

## Automated release, signing, and cleanup

For repeatable formal `v0.2.x` releases across macOS (Developer ID signed arm64/x64), Windows (x64 NSIS), and Linux (x64), use the fixed release script. It validates matching versions across manifests, builds and signs the macOS sidecar, `.app`, and `.dmg`, generates the Ed25519-signed updater manifest `latest.json` and `SHA256SUMS.txt` into `release-artifacts/`, and automatically removes temporary files and build caches afterward. See `apps/desktop/PACKAGING.md` and `apps/desktop/CODESIGNING.md` for certificate setup and cleanup options.

```bash
bash scripts/desktop-release.sh --all
bash scripts/desktop-notarize-macos.sh
bash scripts/desktop-clean.sh
bash scripts/desktop-publish-github.sh --push-tags
```
