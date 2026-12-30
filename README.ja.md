[![MateOne · 複数のエージェントをひとつに。](docs/public/readme/ja-cover.png)](docs/public/readme/ja-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Español](README.es.md) · [한국어](README.ko.md)　｜　[製品紹介](docs/content/ja/start/product.md) · [クイックスタート](#クイックスタート) · [デスクトップ版](docs/content/ja/start/quickstart.md) · [技術構成](#技術構成)

[GitHub · ソースコード](https://github.com/mateaix/mateone) · [リリース](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **クライアント・サーバー同倉公開（Rust + Java）** · **個人利用は Java 不要** · **30 種の CLI（16 種 ACP）** · **テレメトリなし** · **5 言語対応** · **Apache 2.0**

**あらゆるコーディング CLI を好きなモデルで——並べて比較し、機密はローカルで自動マスク、チーム運用まで完全セルフホスト。**

内蔵 Rust ブリッジ経由で **30 種のローカル CLI**（Claude Code、Codex、Gemini、Kimi、Aider など）を既存サブスク・API キー・ローカル Ollama / Magpie で駆動し、送信前に機密情報をローカルで自動マスクします。Arena での並列比較、独立 Git Worktree での作業、ローカル差分レビューまで完結し、RBAC や IM 承認が必要なときだけ同一 Apache 2.0 リポジトリの Java サーバーを追加できます。

[最初の質問](docs/content/ja/start/quickstart.md) · [CLI を接続](docs/content/ja/models/supported-clis.md) · [差分を確認](docs/content/ja/workspace/diff-review.md) · [承認を設定](docs/content/ja/workspace/automation-and-goals.md)

![MateOne v0.3.3 実機デモ — 30 種の AI CLI と Diff、コード/Git、Rust 製マルチ DB 自動マスク、SSH 対抗レビュー、API テスト、知識ベース、Artifacts](docs/public/readme/mateone-demo.gif)

## MateOne で AI チームが協調する仕組み

1 つの目標を 3 つの独立 Git Worktree へ分割し、人の承認ゲートを経て検証済みパッチとして統合します。

[![マルチエージェント協調 — 1 つの目標、3 つの独立 Worktree、1 つの検証済みパッチ](docs/public/readme/ja-orchestration.png)](docs/public/readme/ja-orchestration.svg)

## MateOne の全体像

| 項目 | 今すぐ使える機能 |
| --- | --- |
| **シナリオアプリ・プロジェクト・端末不要実行** | 3D アイコン付き 11 種のシナリオアプリ、組み合わせセット、`/app` カスタム作成とパートナー連携を内蔵。各プロジェクトに専用フォルダーと透過ローカル Git スナップショット／隔離コピーを用意し、**ターミナル不要**で Node / Python / 静的 HTML / Blender 工程をワンクリック起動（ライブログ・`SIGTERM` 正常停止）、Cron 式不要の定期実行（`毎日 08:30` / `平日 09:00` / `毎時`）、`Node.js`・`Python 3`・`uv/uvx`・`Git`・`Blender 3D` の検出と導入（`brew` / `winget`）に対応。右インスペクターで画像と Three.js `.glb` 3D モデルをそのまま表示できます。 |
| **30 種の CLI＋ブリッジ** | 国内 9 種・海外 21 種の CLI（16 種 ACP ウォームプール＋Codex App Server）を自動検出し、TOML/JSON/YAML から既定モデルを取得。破損 shim を除外し、**ACP のみ**フィルタや単体/一括テスト、ローカルモデル経由の駆動に対応。 |
| **Arena 比較・合意ディベート** | `ローカル vs クラウド` / `モデル vs CLI` / `CLI vs CLI` プリセットと A ⇄ B 入替を内蔵。**ブラインド**は相互批評・審判まで匿名化し、差分ビュー（差分のみ・折りたたみ展開）、速度/コスト集計、**W-L-T ランキング**、`.md` コピー/保存、`Alt+B` / `Alt+D` に対応。 |
| **4 プロトコル対応マルチモーダル** | 画像の貼付・ドラッグとライトボックス注釈に対応。Rust `llm-bridge` が **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** 間で画像を変換し、`codex` / `opencode` / `aider` / ACP にそのまま渡します。 |
| **並列エージェントチームと Worktree** | 独立した Git Worktree で並列編集し、**Split / Unified 差分表示**（フィルタ・ターン後自動更新）、折り返し/端末プリフィル対応コードブロック、リッチ巻き戻しプレビュー、フラットなツール実行カード・承認確認を内蔵。 |
| **普段使いの操作性** | 2 ペインモデル選択と推論強度バー、サンドボックス HTML プレビュー・Markdown/HTML/PDF 成果物カード、チャット内並列 Squad、パートナー/グループ実行可視化（履歴・経過タイマー・ツール状態）、プロアクティブスキルと MCP 実行環境（`team_*` / `plugin_*`）、ビジュアル Cron、公式アイコン付き **8 大 IM プラットフォーム**、12 週間ヒートマップ。 |
| **個人単体 → エンタープライズ運用** | 個人は Java 不要の SQLite で即起動。チームはハイブリッド / Docker Compose でマルチテナント RBAC、Flyway V6/V7 永続化、ガバナンス設定、認証付き SSE リアルタイム同期、IM 承認通知、SSH/クラウドサンドボックス実行、ROI 集計を利用できます。 |
| **SSH 運用ワークベンチと自宅ゲートウェイ** | 純 Rust 製 SSH ワークベンチ（`/ssh`、C 依存なし）。SSH 設定自動同期、キーリング/SSH Agent 認証、踏み台/ポート転送、マルチタブ/分割 `xterm.js` WebGL 端末、SFTP ドラッグ送信・LF/CRLF 編集、高リスク遮断と**敵対的レビュー**門禁、監査台帳・録画再生、一括実行、13 個の `ssh_*` MCP ツールを内蔵。単一ポートの自宅リモート接続はペアリング解除・Wake-on-LAN（WOL）・SSH 鍵管理に対応します。 |
| **ブラウザ操作・デスクトップ操作・Android ADB** | Chrome/Edge MV3 拡張機能（`apps/chrome-extension`）と隔離 Chrome CDP を同梱し、`sidebar` 既定や未接続時の自動フォールバック・URL 補完に対応。macOS / Windows / Linux 3 OS の Computer Use（13 関数パリティ・多言語エイリアス可視起動・誤操作防止）と Android ADB で計 43 個の自動化 MCP ツール（`:8084/mcp` 合計 89 個）を公開し、CLI と直連クラウド/ローカル/BYOK モデルの両方から呼び出せます。 |
| **デスクトップ自動更新** | `v0.2.0` 以降、Ed25519 署名検証付きのアプリ内自動更新に対応しています（GitHub Releases 主系 + Gitee `docs/releases/latest-gitee.json` フォールバック）。 |
| **純 Rust コード & Git ワークベンチ（`/git`）** | IDE 不要の 4 タブ統合画面（`mateone-git-studio`）：コミット＆2 ペイン Diff（右クリックで削除・破棄・`.gitignore` 追加）、SVG トポロジー履歴、マルチタブ仮想コードリーダー（Blame・`⌘P`/`⌘⇧F`/`⌘F`/`⌘⇧O`・タブ右クリック一括閉じる・LRU 上限）、統合 PR タブ。巨大リポジトリ最適化とコミット後の自動更新に対応。 |
| **Artifacts・自動承認・アイケア緑・出力** | `/artifacts` スタジオ（`mateone-artifact-engine`・隔離 `/a/{ref}/`・Three.js PBR 3D）、`既定 / 自動承認 / フルアクセス / プラン` 権限モード、アイケア緑テーマと全体フォント拡大（`90%–125%`）、**CJK 対応テーブル**と全画面表示、完全 GFM HTML 出力とネイティブ PDF 印刷に対応。Web メインバンドルを **−56.8% gzip** 削減。 |
| **マルチ DB・API/QA・ツールキット（`v0.3.2`）** | OpenSSL 不要の[マルチ DB ワークベンチ](docs/content/ja/workspace/workbench-tools.md)（7 DB・ER 図・3 層監査・7 つの `db_*` MCP ツール）、[API・QA スタジオ＆統合ログ](docs/content/ja/workspace/workbench-tools.md)、**⌘K オフラインツールキット**（埋め込み全画面）、OS 右クリック連携の[コード & Git](docs/content/ja/workspace/diff-review.md)、[デバイス状態](docs/content/ja/workspace/automation-and-goals.md)、`/goal`・埋め込みワークフロー・強制終了自動再開・Codex プリウォーム対応。 |
| **Knowledge Vault・ネイティブ FFI（`v0.3.3`）** | Obsidian 互換ローカル **Knowledge Vault**（`~/.mateone/vault/`・`[[wikilink]]`・DLP・ハイブリッド検索・新 MCP ツール 3 個で計 **`89` 個**）、macOS ネイティブ CG/AX FFI（Computer Use 最大 1000× 高速化）と構造化 JSON 概要、ホスト中心 SSH 運用・全幅デュアル SFTP（`Ctrl+\``）・監視 7 項目強化、IDEA 級グローバル検索・大規模 Worktree 高速化、カラー JSON API Studio、`UiWorkbenchShell` および **Quiet Mineral & Ink** 5 テーマ対応。[v0.3.3 ノート](docs/releases/en/0.3.3.md)。 |

## クイックスタート

### ソースから個人用に起動

Git、Make、安定版 Rust、Node.js 22.12 以上、npm を用意します。すでにソースコードがある場合は、次の 2 行を省略できます。

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

リポジトリのルートで実行します。

```bash
npm --prefix apps/web ci
make start
```

端末を開いたまま [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) にアクセスし、[モデルを接続](docs/content/ja/start/quickstart.md)します。添付なしで「OK とだけ答えて」と送り、応答を確認します。ローカル CLI でも質問やコードをクラウドに送信する場合があります。

### Docker Compose でチーム利用

チームで試す場合は信頼できる開発ネットワークでリポジトリ直下から別途起動します。DB とエンジンのポートが公開されるため、先に `.env` の認証情報を変更してください。

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

[MateOne](http://127.0.0.1:3000) · [インストール手順](docs/content/ja/start/quickstart.md) · [接続モード](docs/content/ja/support/config-schema.md)

> 「削除後 10 秒以内なら取り消せると書いてあるのに、6 秒でボタンが消えてしまう。」

## 1 · 案を比較する

**0 秒で「週報」、6 秒で「予算」を削除。9 秒目に元に戻せるのはどちらのメモですか？**

**Arena**（`ローカル vs クラウド` / `モデル vs CLI` / `CLI vs CLI` プリセット対応）を開き、両方に 6・9・10 秒目の画面状態を尋ねます。`Alt+B` の**ブラインドモード**でバイアスを外し、`Alt+D` の**差分ビュー**（差分のみ）で前提の違いを確認できます。

| 設計案 | 9 秒目に「予算」を戻したあと |
| --- | --- |
| 新しい通知が前の通知を上書きする | 「週報」の取消ボタンは 6 秒目で消えており、10 秒待てずに失われます。 |
| メモごとに独立してタイマーを持つ | 「週報」を戻す猶予があと 1 秒残ります。「予算」を戻しても影響しません。 |

[![Arena · 同じ質問に対して 2 つのモデルを比較](docs/public/readme/ja-arena.png)](docs/public/screens/ja-arena.webp)

それぞれのメモに 10 秒必要なら、受け入れ条件は明確です。**9 秒目に「予算」を戻しても、10 秒目まで「週報」の取消ボタンが残ること。**

両方の回答が揃ったら、速度差・類似度・トークン数・コストの集計バーを確認し、引き分け記録や勝者採用で **W-L-T ランキング** を更新したり、`.md` レポートを出力できます。さらに **合意ディベートを開始** で相互レビューを行い、再読み込み時の挙動など未定義の前提を洗い出します。

[初回ガイドを試す](docs/content/ja/start/quickstart.md) · [モデルを比較する](docs/content/ja/workspace/arena.md)

## 2 · コードを一緒に調べて直す

デスクトップ版でリポジトリを開き、**30 種のローカル CLI**（Claude Code、Codex、Gemini CLI、Kimi Code、Qoder、Qwen Code、Aider、Copilot、Goose、Amp、Droid、Cline、Kiro、Augment、Kilo、Crush、Vibe、OpenHands、Rovo Dev、Roo Code、Plandex など）から選んで調査します。

```text
削除処理、取り消し通知、タイマー解除の箇所をファイル名と関数名つきで挙げてください。
2 件目の削除が 1 件目のタイマーを打ち消していないか根拠を示してください。
まず失敗するテストを書き、実装を変える前に私の確認を待ってください。
```

少し調べるだけなら `@` で関係するファイルや注釈付きスクリーンショットを添付します。調査とテストを分けたいときは[エージェントチーム](docs/content/ja/workspace/automation-and-goals.md)で個別の Worktree を割り当ててから実行してください。

![エージェントチーム · 独立した Git Worktree で並列実行](docs/public/readme/ja-team.png)

修正後は会話のすぐ隣で `/diff` を開き、各メモのタイマーが独立しているか、両方の削除を網羅するテストがあるかを確認します。**`/review` は未ステージの差分を即座に送信します。** クラウドモデルへ送る前に公開してよいコードか確認してください。

[![Git Diff · 会話の横で差分と行コメントを確認](docs/public/readme/ja-diff.png)](docs/public/screens/ja-diff.webp)

[ローカルツール](docs/content/ja/models/supported-clis.md) · [コードレビュー](docs/content/ja/workspace/diff-review.md)

## 3 · チームで確認して届ける

**ページを再読み込みしたあとも取り消しは有効であるべきですか？** 実装もテストも「更新で消える」前提で作られていれば、全テスト通過でもリリース判断にはなりません。

1. ワークフローで文言チェックと回帰テストを並行して走らせ、実際の有効時間との食い違いを見つけます。
2. 承認ノードに両方の結果をまとめ、再読み込み後の仕様を責任者が判断します。
3. 承認後に後続のステップへ進み、定期チェックが必要なら[定期タスク](docs/content/ja/workspace/automation-and-goals.md)として別途スケジュールします。

途中で席を外した場合は受信トレイの「入力待ち」から再開でき、急がない案件は 2 時間先送りできます。

[![Workflow · 並行チェックを人の承認ステップへ集約](docs/public/readme/ja-approval.png)](docs/public/screens/ja-approval.webp)

[承認フロー](docs/content/ja/workspace/automation-and-goals.md) · [定期タスク](docs/content/ja/workspace/automation-and-goals.md)

## 他の AI コーディングツールとの違い

| 比較項目 | 単一 CLI ラッパー | クライアント OSS＋クラウド閉鎖型 | **MateOne** |
| --- | --- | --- | --- |
| **サーバーソースコード** | なし / ローカルのみ | 非公開クラウド | **同一リポジトリで Apache 2.0（Rust + Java）** |
| **ログインなしの利用** | 単一端末のみ | チーム機能がクラウド必須 | **単体で完結（Java 不要 SQLite）** |
| **対応 CLI 数** | 1 種 | 一般に 3〜5 種 | **30 種（16 種 ACP 暖接続＋一括テスト）** |
| **Ollama/Magpie での CLI 駆動** | 環境変数を手動設定 | 制限あり | **Rust 4 プロトコル画像ブリッジ内蔵** |
| **Arena 比較・合意ディベート** | なし | なし | **ブラインド・Diff・W-L-T・`.md` 出力** |
| **テレメトリ** | 製品により異なる | 公式版で既定有効が多い | **分析 SDK なし・利用データ送信なし** |

## 接続モードの選び方

| 利用環境 | 選ぶモード | 処理の実行場所 |
| --- | --- | --- |
| 自分の PC だけで完結（Java・DB なし） | ローカル（Java 不要） | ローカルエンジンが選択したフォルダーを読み、インストール済みの CLI を実行します。 |
| チームアカウント＋手元のリポジトリ | ハイブリッド | Java がチーム会話と承認を管理し、手元の Rust エンジンがファイル・Git・CLI を処理します。 |
| ブラウザーまたはコンテナのみ | バックエンドのみ | チームサーバーが到達できるモデルとフォルダーだけを使用します。 |

[接続設定](docs/content/ja/support/config-schema.md) · [ローカルデータとバックアップ](docs/content/ja/security/data-privacy.md)

## 技術構成

**チームの会話は見えるのに、なぜ手元のリポジトリが読めないことがあるのか？** ハイブリッドモードでは、チーム会話は Java、ファイルや Git はローカルの Rust エンジン（`8081–8084`）という別経路を通るためです。

[![Workspace・Java・Rust・ローカル保存の全体構成](docs/public/architecture.ja.png)](docs/public/architecture.ja.svg)

[仕組みを詳しく追う](docs/content/ja/support/architecture-dev.md) · [インストーラーを作る](docs/content/ja/support/architecture-dev.md) · [Architecture notes](ARCHITECTURE.md)

## プライバシーとローカルデータ

- **利用統計を収集しません。** ソースビルド・デスクトップ版とも分析 SDK やバックグラウンド送信、強制クラウドログインを含みません。
- **認証情報はローカル暗号化。** API キーは AES-256-GCM で保存し、実行記録は SHA-256 ハッシュチェーンで整合性を確認できます。
- **送信先を常に明示。** 送信前にローカル推論かクラウド API / Magpie ルーティングかを確認できます。

## 関連ドキュメント

手元で Codex、Claude Code、Gemini CLI などを併用していますか？[Orca・T3 Code・AionUi・cmux・Happy・MateOne の比較](docs/content/ja/start/product.md)もあわせてご覧ください。

すでに Magpie を使っている場合は、[Magpie を接続](docs/content/ja/models/supported-clis.md)するだけで有効なモデルとルーティンググループを同期できます。

- **ワークスペースを使う** · [日本語マニュアル一覧](docs/content/ja/start/home.md) · [13 篇の実践ガイド（プロンプト・レビュー）](docs/content/ja/playbooks/prompt-engineering.md) · [敵対的レビュー](docs/content/ja/playbooks/adversarial-review.md) · [30 種のローカル CLI とブリッジ](docs/CLI_AND_BRIDGE.md) · [Blender 3D と MCP](docs/content/ja/workspace/blender-mcp.md)
- **構築と API** · [インストール手順](docs/content/ja/start/quickstart.md) · [API リファレンス](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **コントリビュート** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [v0.3.1 Release Notes](docs/releases/en/0.3.1.md) · [v0.3.0 Release Notes](docs/releases/en/0.3.0.md) · [Security](SECURITY.md) · [全ドキュメント](docs/README.md)

## サポートと貢献

[不具合を報告](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [機能を提案](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [脆弱性を非公開で報告](SECURITY.md)

OS、接続モード、再現手順、期待する結果を添え、鍵や非公開のパス、コードを除いてください。初めての貢献には、導入時の問題を再現して[各言語のガイド](docs/README.md)に確認手順を追加する方法があります。

MateOne は [Apache 2.0 ライセンス](LICENSE) で公開されています（[NOTICE](NOTICE) も参照してください）。
