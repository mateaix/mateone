# 技術構成

チームの会話が読めても `/diff` が失敗する場合、どの端末が Git を実行しているか確認しましょう。

## 画面の読み込み

Tauri は開発時に 5173、配布版では内蔵の React を使います。状態確認と再起動は IPC、Git やファイルの操作は `apps/web/src/lib/localRuntime.ts` 経由の HTTP です。

![緑はプロセス管理、橙はローカル通信、青はバックエンド通信です。](../../../public/diagrams/ja-desktop.png)

[SVG](../../../public/diagrams/ja-desktop.svg) · [PNG](../../../public/diagrams/ja-desktop.png)

## 起動と終了

デスクトップ版の `apps/desktop/src-tauri/src/lib.rs` は両方の `/health` が HTTP 200 と所定のサービス名を返す場合に既存エンジンを使います。8083 と 8084 は別に確認します。

- `8081` → `mateone-llm-bridge`
- `8082` → `mateone-agent-runtime`

起動時は `MATEONE_CLI_BIN`、アプリと同じ場所の実行ファイル、release、debug、`PATH` の順で探します。停止するのは自分の子プロセスだけです。片方だけ成功したらポートの競合を調べます。

## サービスの確認

ひとつの `mateone daemon` が、デスクトップ・単体 CLI・コンテナで共通の既定ポート **8081–8084** で次の 4 サービスを起動します。`mateone start` では加えて **5173** で Web 画面も配信し、使用中のポートを自動で画面へ渡します。

- 8081 llm-bridge はモデル検出とプロトコル変換
- 8082 agent-runtime は Git、ファイル、CLI、ローカル保存、プロジェクト起動管理（`project_runtime`）、内蔵ランタイム検出・導入（`toolchains`）、画像・3D ファイル配信（`media_routes`）
- 8083 relay は端末のペアリングと接続状態
- 8084 mcp-gateway は MCP ツールの一覧と実行

```bash
curl -fsS http://127.0.0.1:8081/health
curl -fsS http://127.0.0.1:8082/health
curl -fsS http://127.0.0.1:8083/health
curl -fsS http://127.0.0.1:8084/health
```

Git だけ失敗するときは 8082 とフォルダーの権限を調べます。

## 差分からレビューまで

ローカルとハイブリッドでは最初に Runtime に問い合わせます。ローカルでは失敗時にエラーを返します。ハイブリッドでは一部の処理をサーバーで再試行でき、その場合はサーバー側にも作業コピーが必要です。`/review` でクラウドモデルを使うと未ステージの差分が外部に送信される場合があります。

![アカウントや会話を管理する Java から見た localhost はサーバー自身です。](../../../public/architecture.ja.png)

[SVG](../../../public/architecture.ja.svg) · [PNG](../../../public/architecture.ja.png)

## ソースをたどる

Java 側は mateone-interfaces から mateone-application、mateone-domain へ進みます。保存先は `apps/web/src/lib/localWorkspaceStore.ts`、API は `rust/crates/agent-runtime/src/server.rs`、同梱方法は[配布手順](packaging.md)を参照してください。
