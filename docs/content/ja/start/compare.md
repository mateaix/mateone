# ローカル CLI の管理

Codex が編集中に Claude Code が入力待ちになりました。ローカルの複数の CLI を管理できるオープンソース製品を、作業の進め方で比較します。

- [Orca · 修正案の比較](#orca--修正案の比較)
- [T3 Code · 端末を替えて続ける](#t3-code--端末を替えて続ける)
- [AionUi · ローカル CLI の検出](#aionui--ローカル-cli-の検出)
- [cmux · ターミナル管理](#cmux--ターミナル管理)
- [Happy · 同僚とセッションを共有](#happy--同僚とセッションを共有)
- [MateOne · 役割分担](#mateone--役割分担)

MateOne のエージェントチーム機能は外部の Orca アプリなしで使えます。

2026年12月13日時点の GitHub スター概数です。公開資料と MateOne のソースに基づく比較で、性能測定は行っていません。

## Orca · 修正案の比較

[Orca](https://github.com/stablyai/orca) [★ 179.4k](https://github.com/stablyai/orca/stargazers) の[並行作業例](https://orca.dev/docs/recipes/parallel-agents)では、別々の Git 作業ツリーで同じ不具合を修正します。各案に同じテストを実行し、デスクトップで差分を確認して採用するブランチを選びます。

## T3 Code · 端末を替えて続ける

[T3 Code](https://github.com/pingdotgg/t3code) [★ 99.3k](https://github.com/pingdotgg/t3code/stargazers) はパソコンでログイン済みの CLI を使います。同じサーバーに接続したデスクトップ、ブラウザー、スマートフォンで会話を続けられます。

スマートフォンで次の操作を承認したり、Claude の作業を Codex に引き継いだりできます。

## AionUi · ローカル CLI の検出

[AionUi](https://github.com/iOfficeAI/AionUi) [★ 34.8k](https://github.com/iOfficeAI/AionUi/stargazers) はインストール済みの Claude Code や Codex を検出し、独立した会話を並行して実行できます。

チームではリーダーが作業を分け、メンバーは共有タスクボードとメールボックスで結果を交換します。

## cmux · ターミナル管理

[cmux](https://github.com/manaflow-ai/cmux) [★ 29.2k](https://github.com/manaflow-ai/cmux/stargazers) は macOS のサイドバーにブランチ、作業場所、ポート、通知を表示します。通知から入力待ちの端末に移動できます。

Claude Code のメンバーを分割表示できます。同時編集前には各作業ディレクトリを確認します。

## Happy · 同僚とセッションを共有

[Happy](https://github.com/slopus/happy) [★ 25.1k](https://github.com/slopus/happy/stargazers) では同じセッションに同僚を招待し、双方がエージェントの作業を確認して指示できます。スマートフォンでも続行できます。

別々の修正案が必要ならセッションと作業ツリーを分けます。

## MateOne · 役割分担

[ローカル CLI](../models/local.md) のパスと認証を確認し、担当ごとにエンジンと権限を設定します。[チーム](../workspace/orca.md)で並行編集する前に個別の作業ツリーを割り当てます。

![テンプレートから担当を選びます。](../../../public/screens/ja-orca.png)

一人がタイマーを修正し、もう一人がテストを作ります。0秒で週報、6秒で予算を削除し、9秒で週報を復元しても予算は16秒まで復元できることを確認します。報告の抜けを確認し、修正版でテストを再実行します。[Magpie の接続](../models/local.md#magpie-を接続)は CLI とは別に設定できます。
