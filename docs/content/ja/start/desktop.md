# デスクトップでプロジェクトを開く

チームのモデルだけならブラウザーで利用できます。手元のファイル、Git、Codex を使う場合はデスクトップ版が便利です。起動時に既存のエンジンを確認します。

## インストーラーの入手

[GitHub · ソースコード](https://github.com/mateaix/mateone) · [GitHub Releases · リリース](https://github.com/mateaix/mateone/releases) · [Gitee Releases · ミラー](https://gitee.com/mateos/mateone/releases)

お使いの OS・CPU に合うパッケージを選び、配布ページの `SHA256SUMS.txt` で整合性を確認してください。

| OS・CPU | 形式 | 初回起動時の補足 |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Developer ID 署名・Apple 公証済み。「アプリケーション」へ移動します。 |
| macOS (Intel) | `.dmg` (`x86_64`) | Developer ID 署名・Apple 公証済み。「アプリケーション」へ移動します。 |
| Windows (64-bit) | `.exe` (NSIS) | インストーラーを開き、`SHA256SUMS.txt` で検証します。 |
| Linux (64-bit) | `.deb` / `.rpm` (`x86_64`) | Debian/Ubuntu は `.deb`（`apt`）、Fedora/RHEL 系は `.rpm`（`dnf`）を使用します。 |

**対応する配布物がない、または発行元が違う場合**はインストールを中止してバージョンと CPU を確認します。[ソース版](install.md)でウェブ画面を試すか、以下の手順でデスクトップ版をビルドします。

`v0.2.0` 以降、「設定 → 一般と外観 → デスクトップ更新」から Ed25519 署名検証付きのアプリ内自動更新（GitHub Releases 主系 + Gitee フォールバック）を利用できます。`v0.1.0` から移行する場合は最新の `v0.2.x` リリースを一度上書きインストールしてください（設定と `~/.mateone/` データは保持されます）。

## 初回起動

自分だけで使う場合はログイン画面で「ローカルモードでスキップ」を選ぶだけで開始できます（Java や DB は不要で、30 種類の CLI（16 種 ACP）、Ollama/Magpie、Git 差分、ローカル記憶、Cron 定期実行が手元で動きます）。

チーム利用時はログイン画面で Java サーバーの URL を確認してサインインします。モデルや Java サーバーは別途用意してください。

![設定でローカルサービスの接続状態を確認します。](../../../public/screens/ja-settings.webp)

チームとローカルを併用する場合はハイブリッドを選択し、プロジェクトを選んで `/files` を実行します。[Codex の設定](../models/local.md)と[問題解決](../support/help.md)も参照してください。

## ソースから起動

Node.js、npm、Rust と [Tauri の依存関係](https://v2.tauri.app/start/prerequisites/)を用意し、リポジトリ直下で実行します。

```bash
npm --prefix apps/web ci
npm --prefix apps/desktop install
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli
```

エンジンのビルド後、使用する OS のコマンドを実行します。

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

Web サーバーは自動で起動するので 5173 番ポートを空けます。配布用は `npm --prefix apps/desktop run build` を実行し、`apps/desktop/src-tauri/target/release/bundle/` を確認します。

[デスクトップ版の配布](../engineering/packaging.md) · [技術構成](../engineering/architecture.md) · [ローカルデータ](../engineering/storage.md)
