# API プロバイダーを接続する

同じプロジェクトの API キーとモデル ID を使います。画像と JSON の `gpt-6.3-astra` は例です。自分のアカウントで利用できる ID に置き換えます。Codex にログイン済みなら [CLI を使えます](local.md)。

## 提供元を選ぶ

**その他 → モデルとプール → プロバイダー追加** → OpenAI

モデルの提供元の追加画面で OpenAI を検索し、キーを発行したサービスを選びます。

![OpenAI と Azure の設定は異なります。](../../../public/screens/ja-presets.webp)

接続名を OpenAI API とし、ドメインを確認してからキーを入力します。

![キーは専用の欄だけに入力します。](../../../public/screens/ja-provider.webp)

## プロトコルを合わせる

OpenAI への直接接続では `https://api.openai.com/v1` と `openai-responses` を使います。末尾に `/responses` を足さないでください。

![社内ゲートウェイでは管理者が指定した形式を選びます。](../../../public/screens/ja-protocol.webp)

`/chat/completions` は `openai-chat`、`/responses` は `openai-responses`、Messages は `anthropic`、Google GenAI は `google-genai` です。

## 接続を確認して保存する

接続テスト後にモデル数とプロトコルを確認します。個人用は遠隔呼び出しをオフにして保存し、新規チャットで 確認したモデル ID を選びます。

![1 件見つかった例です。送信も試してください。](../../../public/screens/ja-probe.webp)

一覧が取得できないサービスでは管理者に ID を確認し、[手動追加](manage.md)します。

## ファイルから取り込む

JSON ファイルを選択するか次の内容を貼り付けます。キーは取り込み後に設定画面で追加します。

```json
{
  "name": "OpenAI API",
  "protocolType": "openai-responses",
  "baseUrl": "https://api.openai.com/v1",
  "models": [
    "gpt-6.3-astra"
  ],
  "shareEnabled": false
}
```

![URL と共有設定を確認してから確定します。](../../../public/screens/ja-file.webp)

複数の設定は配列で指定します。途中で止まったら登録済みの項目を確認し、重複を避けます。

**共有設定に引用符を付けてもいいですか？** JSON の真偽値 `false` を使います。文字列 `"false"` は空でないため真と解釈されます。保存前に共有設定を確認します。
