# ローカルの Codex とモデル

端末のツール（Codex・Claude Code・Gemini・Kimi・Aider・Copilot・Goose・Kiro・Augment・Kilo・Crush・Vibe・OpenHands・Rovo Dev・Roo Code・Plandex など **30 種、16 種が ACP 暖接続**）は CLI 設定から接続します。ACP のみフィルタ、自動モデル検出、単体/一括テスト、ネイティブ画像送信に対応しています。モデルサーバーはローカルアプリから取り込みます。

## Codex の認証を使う

**その他 → モデルとプール → ローカル CLI ピア** → Codex → **チャット有効**

普段の端末で確認し、未認証なら `codex login` を実行します。

```bash
codex --version
codex login status
```

ローカル CLI を再スキャンし、Codex のチャット利用を有効にします。認証は「ネイティブ認証」を選びます。

![自動を選ぶと Codex の既定値を使います。](../../../public/screens/ja-cli.webp)

見つからない場合は `command -v codex`、Windows は `where.exe codex` で実行ファイルを調べ、パスを指定して再スキャンします。

## GPT-6.3 Astra を選ぶ

Codex の既定値が `gpt-6.3-astra` なら以前の固定選択を Auto に戻します。新規チャットで Codex CLI を選び、読み取りだけの依頼で試します。

![入力欄の下でツールと認証方式を確認します。](../../../public/screens/ja-native.webp)

`codex -m gpt-6.3-astra` はその端末セッションだけに適用されます。

## ローカルモデルを取り込む

Ollama や LM Studio でモデルを読み込み、ローカルアプリの取り込み画面でアドレスと件数を確認します。

![この例では Ollama に 1 件あります。](../../../public/screens/ja-local.webp)

既定ポートは Magpie 3425、Ollama 11434、LM Studio 1234、llama.cpp 8088 です。Docker 利用時はホスト側の Ollama や LM Studio も自動検出されます。オフラインならサービスを起動し、0 件ならモデルを読み込んで再検索します。アカウントへの保存にはサーバー接続が必要です。

サーバーのある端末で該当するコマンドを実行します。例は既定のポートです。空の一覧なら通信は成功していますが、モデル ID は返っていません。

```bash
# Ollama
curl -fsS http://127.0.0.1:11434/api/tags

# LM Studio
curl -fsS http://127.0.0.1:1234/v1/models
```

端末で一覧が表示されても画面に出ない場合は[接続設定](../start/settings.md)でブリッジの URL を確認します。

## Magpie を接続

Magpie を起動してモデルを有効にし、プロバイダー設定でローカルアプリから取り込みます。登録済みなら Magpie のモデルを同期し、新しい会話で短い質問を送ります。既定の接続先は `http://127.0.0.1:3425/v1` です。ポートや認証を変更した場合は設定を合わせてください。クラウドへ転送される場合があるので送信先を確認してください。CLI は別途インストールします。

[Magpie · Magpie を接続](https://usemagpie.ai/docs/integrate)
