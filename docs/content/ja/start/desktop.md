# デスクトップでプロジェクトを開く

チームのモデルだけならブラウザーで利用できます。手元のファイル、Git、Codex を使う場合はデスクトップ版が便利です。起動時に既存のエンジンを確認します。

## インストーラーの入手

[GitHub · ソースコード](https://github.com/mateaix/mateone) · [GitHub Releases · リリース](https://github.com/mateaix/mateone/releases)

どちらの公開 URL も現在 404 で、公開インストーラーを確認できません。チーム配布版は OS と CPU に合わせて選んでください。ソースがあれば下の手順で起動できます。

## 初回起動

チーム利用時はログイン画面で Java サーバーの URL を確認します。ローカルだけならログインをスキップできます。モデルや Java サーバーは別途用意します。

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
