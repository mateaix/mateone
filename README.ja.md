[![MateOne · 複数のエージェントをひとつに。](docs/public/readme/ja-cover.png)](docs/public/readme/ja-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Español](README.es.md) · [한국어](README.ko.md)　｜　[製品紹介](docs/content/ja/start/product.md) · [クイックスタート](#クイックスタート) · [デスクトップ版](docs/content/ja/start/desktop.md) · [技術構成](#技術構成)

[GitHub · ソースコード](https://github.com/mateaix/mateone) · [リリース](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **フルスタック OSS（Rust + Java）** · **個人利用は Java 不要** · **30 種の CLI（16 種 ACP）** · **ゼロテレメトリ** · **5 言語対応** · **Apache 2.0**

**MateOne は、クローズドなクラウドバックエンドを持たないフルスタック・オープンソースの AI エンジニアリングワークスペースです。** Arena でモデルや CLI を並列比較し、**30 種のローカル CLI**（ローカルの Ollama / LM Studio / Magpie を Rust ブリッジ経由で接続可能）を統一管理。Git 差分レビューからチーム承認フローまで一貫して手元で制御できます。

[最初の質問](docs/content/ja/start/intro.md) · [CLI を接続](docs/content/ja/models/local.md) · [差分を確認](docs/content/ja/workspace/review.md) · [承認を設定](docs/content/ja/workspace/workflow.md)

## MateOne の全体像

| 主な機能 | 標準でできること |
| --- | --- |
| **30 種の CLI＋ブリッジ** | 国内 9 種・海外 21 種の CLI（**16 種が ACP ウォームプール**＋Codex App Server）を自動検出し、設定済みモデル（TOML/JSON/YAML）を自動表示。**ACP のみ** フィルタ、単体/一括テスト、破損 shim の除外、ローカルモデル経由の駆動に対応。 |
| **プロ級 Arena PK・3 ラウンド合意ディベート** | クイック対戦プリセット（`ローカル vs クラウド` / `モデル vs CLI` / `CLI vs CLI`）、A ⇄ B 入替、**ブラインドモード**（相互批評・審判まで匿名化）、**差分ビュー**（差分のみ・折りたたみ展開）、速度差/倍率/tok-s/コスト集計バー、**W-L-T 勝率ランキング**、`.md` コピー/保存、`Alt+B` / `Alt+D`。 |
| **4 プロトコル対応マルチモーダル** | 画像貼り付け・ドラッグ・ライトボックス注釈に対応。Rust `llm-bridge` が **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** 間で画像を変換し、`codex` / `opencode` / `aider` / ACP にネイティブ送信。 |
| **並列エージェントチームと Worktree** | 独立した Git Worktree で並列作業し、ターンごとの変更セットを一括ロールバック。`/diff` 行コメントと危険操作の対話承認を内蔵。 |
| **ワークスペースの細部** | 追加ディレクトリ/Worktree 切替ポップオーバー、固定 Plan/Todo バー、対話型確認カード、音声入力、ストリーミング中の送信キュー、長文貼付の折りたたみ、Markdown / 2× PNG 書き出し、12 週間ヒートマップ、`⌘F` / `⌘/` / `⌘±`。 |
| **Java 不要の個人版 → OSS チーム基盤** | 個人は SQLite で即起動。チームはハイブリッドまたは Docker Compose（承認フロー・定期実行・目標・PR 追跡・IM ボット・RBAC・FinOps）へ同一リポジトリのまま拡張。 |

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

端末を開いたまま [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) にアクセスし、[モデルを接続](docs/content/ja/models/models.md)します。添付なしで「OK とだけ答えて」と送り、応答を確認します。ローカル CLI でも質問やコードをクラウドに送信する場合があります。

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

[MateOne](http://127.0.0.1:3000) · [インストール手順](docs/content/ja/start/install.md) · [接続モード](docs/content/ja/start/settings.md)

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

[初回ガイドを試す](docs/content/ja/start/intro.md) · [モデルを比較する](docs/content/ja/workspace/arena.md)

## 2 · コードを一緒に調べて直す

デスクトップ版でリポジトリを開き、**30 種のローカル CLI**（Claude Code、Codex、Gemini CLI、Kimi Code、Qoder、Qwen Code、Aider、Copilot、Goose、Amp、Droid、Cline、Kiro、Augment、Kilo、Crush、Vibe、OpenHands、Rovo Dev、Roo Code、Plandex など）から選んで調査します。

```text
削除処理、取り消し通知、タイマー解除の箇所をファイル名と関数名つきで挙げてください。
2 件目の削除が 1 件目のタイマーを打ち消していないか根拠を示してください。
まず失敗するテストを書き、実装を変える前に私の確認を待ってください。
```

少し調べるだけなら `@` で関係するファイルや注釈付きスクリーンショットを添付します。調査とテストを分けたいときは[エージェントチーム](docs/content/ja/workspace/orca.md)で個別の Worktree を割り当ててから実行してください。

[![Git Diff · 会話の横で差分と行コメントを確認](docs/public/readme/ja-diff.png)](docs/public/screens/ja-diff.webp)

修正後は `/diff` で各メモのタイマーが独立しているか、両方の削除を網羅するテストがあるかを確認します。**`/review` は未ステージの差分を即座に送信します。** クラウドモデルへ送る前に公開してよいコードか確認してください。

[ローカルツール](docs/content/ja/models/local.md) · [コードレビュー](docs/content/ja/workspace/review.md)

## 3 · チームで確認して届ける

**ページを再読み込みしたあとも取り消しは有効であるべきですか？** 実装もテストも「更新で消える」前提で作られていれば、全テスト通過でもリリース判断にはなりません。

1. ワークフローで文言チェックと回帰テストを並行して走らせ、実際の有効時間との食い違いを見つけます。
2. 承認ノードに両方の結果をまとめ、再読み込み後の仕様を責任者が判断します。
3. 承認後に後続のステップへ進み、定期チェックが必要なら[定期タスク](docs/content/ja/workspace/agents.md)として別途スケジュールします。

途中で席を外した場合は受信トレイの「入力待ち」から再開でき、急がない案件は 2 時間先送りできます。

[![Workflow · 並行チェックを人の承認ステップへ集約](docs/public/readme/ja-approval.png)](docs/public/screens/ja-approval.webp)

[承認フロー](docs/content/ja/workspace/workflow.md) · [定期タスク](docs/content/ja/workspace/agents.md)

## フルスタック OSS デュアルプレーンを選ぶ理由

| 比較項目 | 単一 CLI ラッパー | クライアント OSS＋クラウド閉鎖型 | **MateOne（フルスタック OSS）** |
| --- | --- | --- | --- |
| **サーバーソースコード** | なし / ローカルのみ | 非公開クラウド | **同一リポジトリで 100% Apache 2.0** |
| **オフライン・未ログイン利用** | 単一端末のみ | 主要チーム機能がクラウド必須 | **単体で完結（Java 不要 SQLite）** |
| **対応 CLI 数** | 1 種 | 一般に 3〜5 種 | **30 種（16 種 ACP 暖接続＋一括テスト）** |
| **Ollama/Magpie での CLI 駆動** | 環境変数を手動設定 | 制限あり | **Rust 4 プロトコル画像ブリッジ内蔵** |
| **Arena PK・合意ディベート** | なし | なし | **ブラインド・Diff・W-L-T・`.md` 出力** |
| **テレメトリ** | 製品により異なる | 公式版で既定有効が多い | **ゼロ SDK・ゼロ送信** |

## 接続モードの選び方

| 利用環境 | 選ぶモード | 処理の実行場所 |
| --- | --- | --- |
| 自分の PC だけで完結（Java・DB なし） | ローカル（Java 不要） | ローカルエンジンが選択したフォルダーを読み、インストール済みの CLI を実行します。 |
| チームアカウント＋手元のリポジトリ | ハイブリッド | Java がチーム会話と承認を管理し、手元の Rust エンジンがファイル・Git・CLI を処理します。 |
| ブラウザーまたはコンテナのみ | バックエンドのみ | チームサーバーが到達できるモデルとフォルダーだけを使用します。 |

[接続設定](docs/content/ja/start/settings.md) · [ローカルデータとバックアップ](docs/content/ja/engineering/storage.md)

## 技術構成

**チームの会話は見えるのに、なぜ手元のリポジトリが読めないことがあるのか？** ハイブリッドモードでは、チーム会話は Java、ファイルや Git はローカルの Rust エンジン（`8081–8084`）という別経路を通るためです。

[![Workspace・Java・Rust・ローカル保存の全体構成](docs/public/architecture.ja.png)](docs/public/architecture.ja.svg)

[仕組みを詳しく追う](docs/content/ja/engineering/architecture.md) · [インストーラーを作る](docs/content/ja/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## プライバシーとゼロテレメトリ

- **サードパーティ分析 SDK なし、テレメトリ送信なし、クラウドアカウント強制なし。**
- 認証情報は AES-256-GCM でローカル暗号化され、監査ログは改ざん検知ハッシュチェーンで保存されます。
- 送信前にローカル推論か外部 API / Magpie ルーティングかを常に確認できます。

## 関連ドキュメント

手元で Codex、Claude Code、Gemini CLI などを併用していますか？[Orca・T3 Code・AionUi・cmux・Happy・MateOne の比較](docs/content/ja/start/compare.md)もあわせてご覧ください。

すでに Magpie を使っている場合は、[Magpie を接続](docs/content/ja/models/local.md#magpie-を接続)するだけで有効なモデルとルーティンググループを同期できます。

- **ワークスペースを使う** · [日本語マニュアル一覧](docs/content/ja/start/home.md) · [30 種のローカル CLI とブリッジ](docs/CLI_AND_BRIDGE.md)
- **構築と API** · [インストール手順](docs/content/ja/start/install.md) · [API リファレンス](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **コントリビュート** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [全ドキュメント](docs/README.md)

## サポートと貢献

[不具合を報告](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [機能を提案](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [脆弱性を非公開で報告](SECURITY.md)

OS、接続モード、再現手順、期待する結果を添え、鍵や非公開のパス、コードを除いてください。初めての貢献には、導入時の問題を再現して[各言語のガイド](docs/README.md)に確認手順を追加する方法があります。

MateOne は [Apache 2.0 ライセンス](LICENSE) で公開されています（[NOTICE](NOTICE) も参照してください）。
