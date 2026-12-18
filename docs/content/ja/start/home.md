# MateOne · 複数のエージェントをひとつに

使い慣れた Codex と Claude Code で原因調査とテストを分担し、差分に直接コメントできます。

[使い始める](intro.md) [製品紹介](product.md) [モデル接続](../models/models.md)

## 01　プロジェクトへの接続

![01　プロジェクトへの接続](../../../public/diagrams/home-0.png)

**画面** チームの会話とローカルファイルは異なる経路を通ります。[技術構成](../engineering/architecture.md)

**Java** アカウント、会話、ワークフローを管理します。[接続設定](settings.md)

**Rust** Git、ファイル、CLI、MCP を扱います。Magpie の転送先も確認しましょう。[ローカルツール](../models/local.md)

## 02　不具合の調査を分担する

![02　不具合の調査を分担する](../../../public/diagrams/home-1.png)

**分担** 10秒のはずのボタンが6秒で消えます。実行前に権限と作業場所を確かめます。[チーム](../workspace/orca.md)

**実装** 2件目の削除で最初のタイマーが解除されるか調べます。[会話](../workspace/chat.md)

**テスト** 0秒と6秒に削除し、9秒で最初のメモを戻します。2件目には7秒残ります。[例](product.md)

**確認** 両者の報告を確認し、修正版で再テストします。[レビュー](../workspace/review.md)

## 最近の更新

- [Java なしの個人クイックスタート](install.md) 1コマンドまたは `mateone start --open` で手元だけで開始できます。
- [ローカルの定期実行](../workspace/agents.md) 個人モードでも背後の Cron で動き続け、タブを閉じても実行されます。
- [並行作業とキュー送信](../workspace/chat.md) 会話を切り替えても処理が続き、完了時の未読表示や中断時の出力保持に対応しました。
- [行コメント](../workspace/review.md#変更行にコメントする) 差分の行を選んで意見を送ります。
