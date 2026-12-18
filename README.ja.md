[![MateOne · 複数のエージェントをひとつに。](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Español](README.es.md) · [한국어](README.ko.md)　｜　[製品紹介](docs/content/ja/start/product.md) · [クイックスタート](#クイックスタート) · [デスクトップ版](docs/content/ja/start/desktop.md) · [技術構成](#技術構成)

> Java 不要の個人モード（約 15 秒起動） · 15 種類のローカル CLI · 5 言語 UI · Apache 2.0

**MateOne はオープンソースの AI ワークスペースです。** ブラウザー上で 2 つのモデルに同じ要件書を別々にレビューさせ、違いが出たら互いの見落としを指摘し合えます。デスクトップ版ではローカルリポジトリの調査、Git 差分の確認、担当ごとの並行作業と検証まで進められます。

手元で Codex、Claude Code、Gemini CLI などを併用していますか？[Orca・T3 Code・AionUi・cmux・Happy・MateOne の比較](docs/content/ja/start/compare.md)もあわせてご覧ください。

すでに Magpie を使っている場合は、[Magpie を接続](docs/content/ja/models/local.md#magpie-を接続)するだけで有効なモデルとルーティンググループを同期できます。

> 「削除後 10 秒以内なら取り消せると書いてあるのに、6 秒でボタンが消えてしまう。」

## 1 · 案を比較する

**0 秒で「週報」、6 秒で「予算」を削除。9 秒目に元に戻せるのはどちらのメモですか？**

**Arena** を開き、両方のモデルに 6 秒目・9 秒目・10 秒目の画面状態を書き出させると、最初のボタンが消える瞬間の前提違いが一目で分かります。

| 設計案 | 9 秒目に「予算」を戻したあと |
| --- | --- |
| 新しい通知が前の通知を上書きする | 「週報」の取消ボタンは 6 秒目で消えており、10 秒待てずに失われます。 |
| メモごとに独立してタイマーを持つ | 「週報」を戻す猶予があと 1 秒残ります。「予算」を戻しても影響しません。 |

[![Arena · 同じ質問に対して 2 つのモデルを比較](docs/public/screens/ja-arena.png)](docs/public/screens/ja-arena.png)

それぞれのメモに 10 秒必要なら、受け入れ条件は明確です。**9 秒目に「予算」を戻しても、10 秒目まで「週報」の取消ボタンが残ること。**

両方の回答が揃ったら **合意ディベートを開始** で相互レビューを行い、再読み込み時の挙動など仕様に書かれていない前提が抜けていないか確認します。

[初回ガイドを試す](docs/content/ja/start/intro.md) · [モデルを比較する](docs/content/ja/workspace/arena.md)

## 2 · コードを一緒に調べて直す

デスクトップ版でリポジトリを開き、先ほどのルールをそのまま渡してコードから事実を確かめます。

```text
削除処理、取り消し通知、タイマー解除の箇所をファイル名と関数名つきで挙げてください。
2 件目の削除が 1 件目のタイマーを打ち消していないか根拠を示してください。
まず失敗するテストを書き、実装を変える前に私の確認を待ってください。
```

少し調べるだけなら `@` で関係するファイルだけを添付します。調査とテストを分けたいときは[エージェントチーム](docs/content/ja/workspace/orca.md)で役割を割り当て、同時編集する前に個別の Worktree を用意してから実行してください。

[![Git Diff · 会話の横で差分と行コメントを確認](docs/public/screens/ja-diff.png)](docs/public/screens/ja-diff.png)

修正後は `/diff` で各メモのタイマーが独立しているか、両方の削除を網羅するテストがあるかを確認します。**`/review` は未ステージの差分を即座に送信します。** クラウドモデルへ送る前に公開してよいコードか確認してください。

[ローカルツール](docs/content/ja/models/local.md) · [コードレビュー](docs/content/ja/workspace/review.md)

## 3 · チームで確認して届ける

**ページを再読み込みしたあとも取り消しは有効であるべきですか？** 実装もテストも「更新で消える」前提で作られていれば、全テスト通過でもリリース判断にはなりません。

1. ワークフローで文言チェックと回帰テストを並行して走らせ、実際の有効時間との食い違いを見つけます。
2. 承認ノードに両方の結果をまとめ、再読み込み後の仕様を責任者が判断します。
3. 承認後に後続のステップへ進み、定期チェックが必要なら[定期タスク](docs/content/ja/workspace/agents.md)として別途スケジュールします。

途中で席を外した場合は受信トレイの「入力待ち」から再開でき、急がない案件は 2 時間先送りできます。

[![Workflow · 並行チェックを人の承認ステップへ集約](docs/public/screens/ja-approval.png)](docs/public/screens/ja-approval.png)

[承認フロー](docs/content/ja/workspace/workflow.md) · [定期タスク](docs/content/ja/workspace/agents.md)

## クイックスタート

用途に合わせて起動方法を選べます。

### パターン A · 個人でそのまま使う（Java 不要・DB 不要）

チャット、15 種類のローカル CLI、Ollama/Magpie、ファイル・差分レビュー、ローカル記憶、バックグラウンドの Cron 定期実行まで、すべて手元の PC だけで動きます。

- **デスクトップ版 (`.dmg` / `.exe` / `.deb`)**：[Releases](https://github.com/mateai/mateone/releases) からダウンロードできます。初回起動の補足は[デスクトップ版ガイド](docs/content/ja/start/desktop.md)をご覧ください。
- **端末から単体バイナリで起動**：

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

ソースコードが手元にある場合：

```bash
make start      # 静的 Web を用意して http://127.0.0.1:5173/chat?mode=local を開く
make dev-local  # Vite HMR + Rust（JDK 不要のローカル開発）
```

### パターン B · チームで運用する（アカウント管理・共有枠・承認）

ローカルビルドなしで起動できるビルド済みイメージを用意しています：

```bash
docker compose -f docker-compose.prebuilt.yml up -d
```

ソースからビルド／開発スタックを一式起動する場合：

```bash
cp .env.example .env
docker compose up --build -d
```

```bash
make doctor     # 環境・ポート・Ollama・インストール済み CLI を診断
make dev        # フルスタック起動（Rust :8081-8084 + Java :18080 + Web :5173）
```

[MateOne](http://127.0.0.1:3000) が開いたらサインイン（または「ローカルモードでスキップ」）し、[モデルを接続](docs/content/ja/models/models.md)して質問を送ってみてください。コンテナのみを使う場合は「バックエンドのみ」、ローカルのリポジトリや CLI を使う場合は[デスクトップ版ガイド](docs/content/ja/start/desktop.md)を参照してください。

## 接続モードの選び方

| 利用環境 | 選ぶモード | 処理の実行場所 |
| --- | --- | --- |
| 自分の PC だけで完結（Java・DB なし） | ローカル（Java 不要） | 15 種類の CLI、Ollama/Magpie、Git 差分、ローカル記憶、Cron 定期実行を `~/.mateone/` 上で実行します。 |
| チームアカウント＋手元のリポジトリ | ハイブリッド | Java がチーム会話と承認を管理し、手元の Rust エンジンがファイル・Git・CLI を処理します。 |
| ブラウザーまたはコンテナのみ | バックエンドのみ | チームサーバーが到達できるモデルとフォルダーだけを使用します。 |

[接続設定](docs/content/ja/start/settings.md) · [ローカルデータとバックアップ](docs/content/ja/engineering/storage.md)

## 技術構成

**チームの会話は見えるのに、なぜ手元のリポジトリが読めないことがあるのか？** ハイブリッドモードでは、チーム会話は Java、ファイルや Git はローカルの Rust エンジン（`8081–8084`）という別経路を通るためです。

[![Workspace・Java・Rust・ローカル保存の全体構成](docs/public/architecture.png)](docs/public/architecture.svg)

[仕組みを詳しく追う](docs/content/ja/engineering/architecture.md) · [インストーラーを作る](docs/content/ja/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## 関連ドキュメント

- **ワークスペースを使う** · [日本語マニュアル一覧](docs/content/ja/start/home.md) · [ローカル CLI とモデル設定](docs/content/ja/models/local.md)
- **構築と API** · [インストール手順](docs/content/ja/start/install.md) · [API リファレンス](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **コントリビュート** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [全ドキュメント](docs/README.md)

MateOne は [Apache 2.0 ライセンス](LICENSE) で公開されています（[NOTICE](NOTICE) も参照してください）。
