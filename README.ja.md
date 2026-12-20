[![MateOne · 複数のエージェントをひとつに。](docs/public/readme/ja-cover.png)](docs/public/readme/ja-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語** · [Español](README.es.md) · [한국어](README.ko.md)　｜　[製品紹介](docs/content/ja/start/product.md) · [クイックスタート](#クイックスタート) · [デスクトップ版](docs/content/ja/start/desktop.md) · [技術構成](#技術構成)

[GitHub · ソースコード](https://github.com/mateaix/mateone) · [リリース](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> 個人利用は Java 不要 · 15 種類の CLI と連携 · 5 言語対応 · Apache 2.0

**MateOne はモデル比較、ローカルのコーディングエージェント、チーム承認をまとめたオープンソースのワークスペースです。** Arena で要件の解釈を比較し、使い慣れた CLI で該当コードを探し、Git 差分を見て変更を採用するか判断できます。

[最初の質問](docs/content/ja/start/intro.md) · [CLI を接続](docs/content/ja/models/local.md) · [差分を確認](docs/content/ja/workspace/review.md) · [承認を設定](docs/content/ja/workspace/workflow.md)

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

**Arena** を開き、両方のモデルに 6 秒目・9 秒目・10 秒目の画面状態を書き出させると、最初のボタンが消える瞬間の前提違いが一目で分かります。

| 設計案 | 9 秒目に「予算」を戻したあと |
| --- | --- |
| 新しい通知が前の通知を上書きする | 「週報」の取消ボタンは 6 秒目で消えており、10 秒待てずに失われます。 |
| メモごとに独立してタイマーを持つ | 「週報」を戻す猶予があと 1 秒残ります。「予算」を戻しても影響しません。 |

[![Arena · 同じ質問に対して 2 つのモデルを比較](docs/public/readme/ja-arena.png)](docs/public/screens/ja-arena.webp)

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

## 関連ドキュメント

手元で Codex、Claude Code、Gemini CLI などを併用していますか？[Orca・T3 Code・AionUi・cmux・Happy・MateOne の比較](docs/content/ja/start/compare.md)もあわせてご覧ください。

すでに Magpie を使っている場合は、[Magpie を接続](docs/content/ja/models/local.md#magpie-を接続)するだけで有効なモデルとルーティンググループを同期できます。

- **ワークスペースを使う** · [日本語マニュアル一覧](docs/content/ja/start/home.md) · [ローカル CLI とモデル設定](docs/content/ja/models/local.md)
- **構築と API** · [インストール手順](docs/content/ja/start/install.md) · [API リファレンス](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **コントリビュート** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [全ドキュメント](docs/README.md)

## サポートと貢献

[不具合を報告](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [機能を提案](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [脆弱性を非公開で報告](SECURITY.md)

OS、接続モード、再現手順、期待する結果を添え、鍵や非公開のパス、コードを除いてください。初めての貢献には、導入時の問題を再現して[各言語のガイド](docs/README.md)に確認手順を追加する方法があります。

MateOne は [Apache 2.0 ライセンス](LICENSE) で公開されています（[NOTICE](NOTICE) も参照してください）。
