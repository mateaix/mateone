# デスクトップ版の配布

利用者と同じ OS、CPU の端末で作成します。Mac ではまずアプリ単体で動作を確かめ、別の Mac へのインストールには DMG を使います。

## ビルド環境

リポジトリのルートで Node.js 22.12 以降、npm、安定版 Rust と [Tauri の前提条件](https://v2.tauri.app/start/prerequisites/)を確認します。

![OS ごとに出力形式を選びます。](../../../public/diagrams/desktop-build.ja.png)

[SVG](../../../public/diagrams/desktop-build.ja.svg) · [PNG](../../../public/diagrams/desktop-build.ja.png)

```bash
node --version
npm --version
rustc -vV
npm --prefix apps/web ci
npm --prefix apps/desktop install
```

`rustc -vV` の host を両方のプログラムに使います。製品名とバージョンは `apps/desktop/src-tauri/tauri.conf.json` で確認できます。

## エンジンの準備

ウィンドウを管理する mateone-desktop に、ファイルや Git を扱う mateone を同梱します。同じ端末で順に実行し、失敗したら古いファイルをコピーせずに原因を調べてください。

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

Tauri の externalBin は binaries/mateone です。Apple シリコンなら末尾に -aarch64-apple-darwin が付きます。Windows では .exe を残します。エンジンの更新後は再度実行します。

macOS または Linux ではパッケージ作成前にコピーした実行ファイルでバージョンを確認します。

```bash
"apps/desktop/src-tauri/binaries/mateone-$target" version
```

## 形式を選ぶ

該当する OS のコマンドだけ実行します。Tauri が apps/web/dist を組み込みます。Java とデータベースは別途用意します。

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

`--target` 指定時の出力先は `apps/desktop/src-tauri/target/<target>/release/bundle/` です。Mac は macos/ と dmg/、Windows は nsis/、Linux は deb/ を開きます。MSI が必要なら `--bundles msi` に変更します。

## 配布前の確認

開発サーバーや既存のエンジンがない端末で、設定の4サービスと `/files` を確認します。テスト会話を作り、終了してから開き直し、[ローカルデータ](storage.md)を確認します。次は Apple シリコンの例です。

```bash
bundle=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle
file "$bundle"/macos/MateOne.app/Contents/MacOS/*
hdiutil verify "$bundle"/dmg/*.dmg
codesign --verify --deep --strict --verbose=2 "$bundle/macos/MateOne.app"
```

DMG の検証だけではアプリの署名を確認できません。署名エラー時は同梱ファイルと署名順を見直し、再ビルドしてください。公開タグを打つ前に次の 3 点も確認します。

- **バージョンと識別子の固定**：`tauri.conf.json`、`apps/desktop/package.json`、`rust/Cargo.toml`、`apps/web/package.json`、`java/pom.xml` の版数を揃え、`apps/desktop/package-lock.json` を管理下に置き、`identifier` は公開後に変更しません。
- **完全終了と CLI 検出**：Finder など GUI から起動して Homebrew/npm 経由の CLI を認識でき、アプリ終了後に `mateone` プロセスが残らないことを確かめます。
- クリーンな環境で macOS の署名と公証、または Windows の発行元を確認します。ブロックされた場合は配布物を確認し、正しい署名で再ビルドします。

[Tauri · Sidecar](https://v2.tauri.app/develop/sidecar/) · [macOS](https://v2.tauri.app/distribute/sign/macos/) · [Windows](https://v2.tauri.app/distribute/windows-installer/) · [AppImage](https://v2.tauri.app/distribute/appimage/)

## 失敗したとき

sidecar が見つからない場合はファイル名と CARGO_TARGET_DIR、画面のビルド失敗時は `npm --prefix apps/web run build` の出力を確認します。開発機だけで動く場合は[技術構成](architecture.md)で既存サービスの再利用を確認します。

## 自動リリース、署名、クリーンアップ

macOS（Developer ID 署名済み arm64/x64）、Windows（x64 NSIS）、Linux（x64）の `0.1.0` 正式パッケージを固定手順で作成するには、統合スクリプトを実行します。バージョン整合性の検証、sidecar・`.app`・`.dmg` の署名、`release-artifacts/SHA256SUMS.txt` の生成、一時ファイルとビルドキャッシュの自動削除までを一貫して行います。詳細は [PACKAGING.md](../../../../apps/desktop/PACKAGING.md) と [CODESIGNING.md](../../../../apps/desktop/CODESIGNING.md) を参照してください。

```bash
bash scripts/desktop-release.sh --all
bash scripts/desktop-notarize-macos.sh
bash scripts/desktop-clean.sh
bash scripts/desktop-publish-github.sh --push-tags
```
