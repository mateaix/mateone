# 変更履歴

MateOne の正式リリース内容とアップグレード案内をまとめています。詳細な変更記録やインストーラーは [GitHub Releases](https://github.com/mateaix/mateone/releases)、[Gitee Releases](https://gitee.com/mateos/mateone/releases)、またはリポジトリの [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md) をご覧ください。

## v0.3.3 — 2026-12-30

詳細：[docs/releases/en/0.3.3.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.3.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.3.md)

- **Obsidian 互換ローカル Knowledge Vault**：`~/.mateone/vault/` 双方向 Markdown + `[[wikilink]]` グラフ同期、DLP 事前脱敏、ハイブリッド検索（BM25 + Semantic + PPR + ACT-R + MMR）、低リスク自動進化と競合受信箱、グラフビュー、SSH/DB 自動結晶化、3 個の新 MCP ツール（`:8084/mcp` 合計 **`89` 個**）を追加。
- **macOS ネイティブ CG/AX FFI と構造化 MCP 概要**：`computer_list_windows` を `20,000 ms` から **`21.3 ms`**（フィルタ **`4.6 ms`**）、`computer_get_window_state` を **`15.5 ms`**、`computer_status` を **`4.9 ms`** に高速化し、43 個の自動化 MCP ツールに構造化 JSON 概要を付与。
- **SSH 運用再設計とホスト監視 7 項目強化**：ホスト中心の段階的表示、100% 幅デュアル SFTP＋折りたたみ式共有ボトム端末（`Ctrl+\``）、単一ペイン既定のマルチ端末タブ、監視バー重複整理・仮想マウント除外・コンテナログ/AI 診断・OS 別ログプリセット・サービス `Start`・プローブループ修正・ワンクリック接続を実装。
- **コード/Git・マルチ DB・API Studio 深化**：IDEA 級グローバル曖昧検索、リーダー右クリックと選択範囲 AI 解説、Worktree 折りたたみと 180 行 Diff ウィンドウ化、Rust `spawn_blocking` + `porcelain=v2`（`317 ms` → `194 ms`）、`status` 先読み重複排除、SQL コンソール/AI 問数強化、API Studio の `User-Agent`/`gzip`/Chrome cURL/`queryParams` 修正（実 API 12/12 通過）およびカラー JSON 折りたたみ検索を追加。
- **`UiWorkbenchShell` と Quiet Mineral & Ink 配色**：共通フルブリードヘッダーと 5 テーマのセマンティックトークンを統一し、`#38bdf8` やライトモード低コントラスト色を撤去。5 言語 Diátaxis ドキュメント（236 ページ）に刷新。

## v0.3.2 — 2026-12-29

詳細：[docs/releases/en/0.3.2.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.2.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.2.md)

- **純 Rust コード & Git ワークベンチ**：仮想化コミット・2 カラム Diff（右クリック削除・`.gitignore`）、SVG トポロジー図、マルチタブリーダー（Blame・8 タブ LRU・右クリック一括閉じ）、統合 PR、自動再読込、14 グループの OS 右クリック連携。
- **純 Rust マルチ DB と 3 層セキュリティ監査**：OpenSSL 不要で PostgreSQL、MySQL、SQLite、ClickHouse、Redis、MSSQL、MongoDB に対応し、自動検出、複数タブ SQL、仮想化グリッド、ER 図、診断、AST SQL ガード、マスク、TOCTOU 承認、SHA-256 監査台帳、7 つの `db_*` MCP ツールを追加。
- **API・QA スタジオ、コンテナ/K8s、統合ログ**：HTTP ランナー、HAR 比較、PRD 受け入れリスト、Docker/K8s 監視、TraceID 対応の統合ログ検索を追加。
- **⌘K オフラインツールキット**：JWT、Cron、JSON Diff、正規表現、変換、ローカルポートの 6 ツールを収録し、ピル最小化と右側ワークベンチ埋め込み全画面に対応。
- **Artifacts 3D とデバイス状態**：隔離実行環境、Three.js PBR 3D コメントピン、11 個の `artifact_*` MCP ツール（合計 **86 個**）、SSE デバイス同期、QR ペアリング、WOL を追加。
- **`/goal` ループ・体験・性能**：旧独立ページを仲間/グループ + `/goal` と埋め込み `/workflow` に整理し、4 権限モード、受信箱修正、強制終了後の自動再開、Codex プリウォーム、Office/PPTX プレビュー、アイケアグリーン、ネイティブ PDF 印刷、CJK 対応表を搭載。

## v0.3.1 — 2026-12-27

詳細：[docs/releases/en/0.3.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.1.md)

- **クロスプラットフォーム SSH 運用ワークベンチ（`/ssh`）**：純 Rust 構成（C 依存なし）で SSH 設定自動同期、キーリング/SSH Agent 認証、踏み台/ポート転送、マルチタブ/分割 WebGL 端末、SFTP ドラッグ送信・LF/CRLF 編集、高リスク遮断と敵対的レビュー門禁、監査台帳・録画再生、一括実行、13 個の `ssh_*` MCP ツールに対応しました。
- **リモート接続と自宅ゲートウェイ**：単一ポートの Rust リモートアクセスエンジンを追加し、自宅 PC への遠隔アクセス、ペアリング解除ゲート、Wake-on-LAN（WOL）、SSH ピア鍵管理、ロックフリー計測、ゼロバッファプロキシ、常駐自動起動に対応しました。
- **ブラウザ自動化（拡張機能＋隔離 Chrome＋3 ターゲット）**：MV3 拡張機能を同梱（6 桁ペアリング、WS 初回フレーム認証、ドメイン制御、リダイレクト遮断、タブ保護、安全アップロード、観測、クイッククリップ）し、隔離 Chrome CDP・自動フォールバック・URL 補完・18 個の `browser_*` MCP ツールを備えました。
- **Computer Use と Android ADB 自動化**：macOS / Windows / Linux 13 関数の完全パリティ、アプリ可視起動と多言語エイリアス、ウィンドウ/AX 検査、画面キャプチャ、入力制御、誤操作防止ガード、一時停止スイッチ、Android ADB（`computer_*` 18 + `android_*` 7、計 73 MCP ツール）を追加しました。
- **直連モデルのネイティブ MCP ツール呼び出し**：クラウド・ローカル・BYOK モデルでもローカル MCP ツール呼び出しループに対応し、ストリーミング `tool_calls` 組立、`structuredContent` 優先取得、base64 画像省略、自動フォールバックを実装しました。
- **クラウドゲートウェイ・UI 改善・依存更新**：チャネル配信/割引表示、モデル選択のソース別ブランドアイコン、3 OS タイトルバーとレイアウト調整、開始プロンプト省略表示、スケジューラ P0 修正、依存パッケージ更新を実施しました。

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

- **`v0.3.2` から `v0.3.3` への更新**：`~/.mateone/` ローカルデータと完全互換。初回同期で `~/.mateone/vault/` が自動初期化され既存 SQLite メモリも保持されます（`:8084/mcp` は **`89` 個**に拡張）。
- **`v0.3.0` から `v0.3.1` への更新**：アプリ ID と `~/.mateone/` データは互換のまま維持されます。macOS は同一証明書署名版への更新でアクセシビリティ・画面収録権限（TCC）を保持でき、`chrome-extension/` もアプリ内に同梱されます。
- **`v0.2.x` から `v0.3.0` への更新**：DB スキーマの破壊的変更はありません（Flyway V1–V7 継続）。macOS・Windows 版は「設定 → デスクトップ更新」から Ed25519 署名検証付きのワンクリック自動更新を利用できます（GitHub 主系 + Gitee ミラー）。
- **`v0.1.0` から `v0.2.x` への更新**：`v0.1.0` には自動更新機能が内蔵されていないため、一度だけ最新インストーラーを上書き実行してください。アプリ識別子と `~/.mateone/` データはそのまま保持されます。
- **インストーラーとチェックサム**：対応環境や検証手順は[デスクトップアプリガイド](../start/quickstart.md)を参照してください。
- **ソース起動とチーム運用**：Java 不要のローカル起動や Docker Compose 構成は[インストールガイド](../start/quickstart.md)をご覧ください。
- **リリースビルド手順**：署名・公証・公開ワークフローは[デスクトップパッケージング](architecture-dev.md)にまとめています。
