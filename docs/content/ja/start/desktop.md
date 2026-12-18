# デスクトップでプロジェクトを開く

チームのモデルだけならブラウザーで利用できます。手元のファイル、Git、Codex を使う場合はデスクトップ版が便利です。起動時に既存のエンジンを確認します。

## インストーラーの入手

[GitHub · ソースコード](https://github.com/mateai/mateone) · [GitHub Releases · リリース](https://github.com/mateai/mateone/releases)

お使いの OS・CPU に合うパッケージを選び、配布ページの `SHA256SUMS.txt` で整合性を確認してください。

| OS・CPU | 形式 | 初回起動時の補足 |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Applications にコピーして起動します。未公証のプレビュー版で警告が出る場合は一度 `xattr -dr com.apple.quarantine /Applications/MateOne.app` を実行します |
| macOS (Intel) | `.dmg` (`x86_64`) | 同上の手順で起動できます |
| Windows (64-bit) | `.exe` (NSIS / `.msi`) | SmartScreen が表示された場合は「詳細情報 → 実行」を選びます |
| Linux (64-bit) | `.deb` / `.AppImage` (`x86_64`) | Debian/Ubuntu は `.deb`、その他は実行権限を付けて `.AppImage` を起動します |

ソースがある場合は下の手順か `mateone start --open` でも起動できます。

## 初回起動

自分だけで使う場合はログイン画面で「ローカルモードでスキップ」を選ぶだけで開始できます（Java や DB は不要で、15 種類の CLI、Ollama/Magpie、Git 差分、ローカル記憶、Cron 定期実行が手元で動きます）。

チーム利用時はログイン画面で Java サーバーの URL を確認してサインインします。モデルや Java サーバーは別途用意してください。

![設定でローカルサービスの接続状態を確認します。](../../../public/screens/ja-settings.png)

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
