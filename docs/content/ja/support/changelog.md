# 変更履歴

MateOne の正式リリース内容とアップグレード案内をまとめています。詳細な変更記録やインストーラーは [GitHub Releases](https://github.com/mateaix/mateone/releases)、[Gitee Releases](https://gitee.com/mateos/mateone/releases)、またはリポジトリの [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md) をご覧ください。

## v0.3.0 — 2026-12-25

詳細：[docs/releases/en/0.3.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.0.md)

- **シナリオアプリと 3D アイコン体系**：11 種の内蔵アプリ（Blender 3D 制作を含む）、3 つの組み合わせセット、32 種の 3D アイコン × 10 パレット、実チャット内での `/app` カスタム作成とパートナー連携に対応しました。
- **管理対象プロジェクトと透過ローカル Git**：専用フォルダーの自動作成とディスク検出、ターンごとのローカルスナップショット、隔離コピー（Git Worktree）のワンクリック統合、クリーンな作業ツリーでの最新スナップショット差分表示、大容量 3D バイナリの自動 `.gitignore` を追加しました。
- **端末不要のワンクリック起動・Cron 不要の定期実行・内蔵ランタイム**：Node / Python / 静的 HTML / Blender 工程を自動判定し、ライブログと `SIGTERM` 正常停止を提供。プロジェクト画面のプリセット定期実行カードと、`brew` / `winget` 対応の内蔵ランタイム管理（`Node.js`・`Python 3`・`uv / uvx`・`Git`・`Blender 3D`）を追加しました。
- **実 MCP ランタイムとマルチモーダル 3D プレビュー**：外部 `stdio` / `http` / `sse` MCP ゲートウェイ集約とガイド付き設定、アプリ ⇄ プラグイン ⇄ スキル ⇄ MCP の相互連携、右インスペクターでの画像・Three.js `.glb` プレビューに対応しました。
- **CLI / ACP 安定化とテスト整合**：`ToolLoopDetector` 重複排除、純粋チャットのサンドボックス隔離、Magpie 優先ルーティング、誤判定防止、シークレットプレースホルダー整理、`MarketplaceControllerTest`（14 プラグイン）整合を実施しました。

## v0.2.1 — 2026-12-24

詳細：[docs/releases/en/0.2.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.1.md)

- **2 ペインモデル選択、推論強度バー、成果物カード**：準備完了 CLI 優先の検索付きモデルピッカー、推論強度バー、サンドボックス HTML ライブプレビュー、Markdown / HTML / PDF 成果物カード、サイドバー結果スニペット、次ステップ提案を追加しました。
- **プロアクティブスキル、MCP プレイグラウンド、マーケット連携**：常駐機能ポップオーバー、`SKILL.md` インポート・編集、MCP ツール実行環境を追加し、プラグイン・エージェント市場の詳細モーダル（8 ロールパック・ワンクリック導入・定型プロンプト）を強化しました。
- **チャット内並列 Squad と命名整理**：チャット内で 2 役の並列チームを実行し自動要約する機能を追加。MCP ツールを `team_*` / `plugin_*` に改名し、主要ルートを `/teams` に統一しました（`/orca` 互換維持）。
- **パートナー作成・履歴管理**：インプレースのパートナー / グループ作成モーダル（AI 下書き、NFKC 重複検出、Markdown プレビュー）、主セッション自動再開、専用履歴ポップオーバー、代替モデル選択、プラグイン紐づけ、削除確認モーダル、ピン留めを追加しました。
- **グループ実行可視化と制御強化**：ライブ発言カード（経過タイマー・ツール/思考状態）、文言を統一した「@のみ応答」通知を追加。空トピックでのパートナー情報保持、タブ強調修正、アバター表示、自動スクロール、新規タスクのキュー移行、中断時の部分保存、`停止済み` バッジ、実 CLI キャンセルに対応しました。
- **低解像度レイアウト最適化**：サイドバー展開時の `1024px–1279px` 表示でグループ 3 カラム、7 つのマスター詳細画面、カードグリッド、コンパクトタブの崩れと切り詰めを解消しました。

## v0.2.0 — 2026-12-22

詳細：[docs/releases/en/0.2.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.0.md)

- **30 種のローカル CLI と 4 プロトコル画像ブリッジ**：対応 CLI を 30 種（うち 16 種が ACP ウォームプール対応）へ拡張し、破損 shim フィルタ、ネイティブシステム指示ルーティング、一括読み取り専用テストを追加しました。Rust `llm-bridge` は OpenAI Chat / Responses / Anthropic / Gemini 間で画像を相互変換します。
- **コードレビュー・Diff・チャット体験の改善**：分割 / 統一 Git Diff ビュー、ファイルフィルタ、明暗対応セマンティック配色、長文コードブロックの自動折りたたみと端末プリフィル、フラットなツール呼び出し要約、巻き戻し確認プレビュー、複数行 LaTeX 描画、実コンテキスト使用率リング、メッセージ単位のモデル表示を追加しました。
- **Arena 比較の強化**：プリセット対戦、左右入れ替え、全工程ブラインドモード、行単位の差分表示、サマリー指標バー、引き分け記録と W-L-T ランキング、Markdown エクスポートに対応しました。
- **8 つの IM プラットフォームと視覚的自動化**：Feishu/Lark、DingTalk、WeCom、WeChat (iLink)、Slack、Telegram、Discord、iMessage（macOS ローカル）の公式アイコンを整備し、ビジュアル Cron ビルダー、スクリプト実行モード、グローバル履歴タイムラインを追加しました。
- **署名付きデスクトップ自動更新**：Tauri v2 の Ed25519 署名検証付き自動更新を統合し、GitHub 主系 / Gitee ミラーのデュアルマニフェストと 5 言語対応の「設定 → デスクトップ更新」パネルを追加しました。
- **エンタープライズ制御プレーン強化**：`401` 時の `refreshToken` 自動更新、マルチテナント RBAC ガード、Flyway V6/V7 テーブル、認証付き SSE リアルタイム同期、IM 承認通知配信、非同期 SSH / クラウドサンドボックス実行に対応しました。

## v0.1.0 — 2026-12-20

詳細：[docs/releases/en/0.1.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.1.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.1.0.md)

- **デュアルプレーン作業空間**：ローカル Rust 実行プレーン（`:8081–:8084`）と任意の Java 21 制御プレーン、React 19 UI、Tauri v2 デスクトップ構成による初回正式リリースです。
- **Java 不要の個人モード**：単一バイナリで Web UI と 4 つのローカル Rust サービスを起動し、ブラウザ自動起動とポート注入に対応しました。
- **初期 15 CLI と Arena 比較**：ローカルツール検出、並列比較、合意ディベート、SQLite FTS5 ローカルメモリ、Git Diff レビュー、バックグラウンド並列ストリーミング、5 言語 UI を備えました。
- **永続ローカル Cron スケジューラ**：`~/.mateone/schedules.json` に保存される Rust 製スケジューラにより、標準 5 フィールド Cron と連続失敗時の自動休眠をサポートしました。
- **署名済みデスクトップ配布物**：Developer ID 署名・Apple 公証済み macOS（Apple Silicon / Intel）、Windows x64 NSIS、Linux x64 `.deb` / `.rpm` を公開しました。

## アップグレードとダウンロード

- **`v0.2.x` から `v0.3.0` への更新**：DB スキーマの破壊的変更はありません（Flyway V1–V7 継続）。macOS・Windows 版は「設定 → デスクトップ更新」から Ed25519 署名検証付きのワンクリック自動更新を利用できます（GitHub 主系 + Gitee ミラー）。
- **`v0.1.0` から `v0.2.x` への更新**：`v0.1.0` には自動更新機能が内蔵されていないため、一度だけ最新インストーラーを上書き実行してください。アプリ識別子と `~/.mateone/` データはそのまま保持されます。
- **インストーラーとチェックサム**：対応環境や検証手順は[デスクトップアプリガイド](../start/desktop.md)を参照してください。
- **ソース起動とチーム運用**：Java 不要のローカル起動や Docker Compose 構成は[インストールガイド](../start/install.md)をご覧ください。
- **リリースビルド手順**：署名・公証・公開ワークフローは[デスクトップパッケージング](../engineering/packaging.md)にまとめています。
