# インストールと起動

自分の PC だけで使うなら Java やデータベースは不要です。共有アカウントやチーム承認が必要なときだけ Docker で一式を起動します。

[デスクトップ版](desktop.md) · [GitHub](https://github.com/mateai/mateone) · [Releases](https://github.com/mateai/mateone/releases)

## サービスを起動する

### 個人用クイックスタート（Java 不要・約 15 秒）

単体バイナリを入れて起動すると、チャット、15 種類の CLI、Ollama、Git 差分レビュー、バックグラウンド Cron タスクまで手元だけで動きます。

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

ブラウザーで [http://127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) が開き、ログイン画面なしでそのまま使い始められます。

### チーム環境・コンテナ起動（Docker Compose）

ビルド待ちを省く場合はビルド済みイメージを使えます（`mateone-rust + mateone-web` の Java なし構成にも対応）：

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
```

ソースからビルドする場合はリポジトリ直下で次を実行します。

```bash
docker compose up --build -d
docker compose ps
```

各サービスの起動後に [MateOne](http://127.0.0.1:3000) を開き、登録またはログイン（ローカル試用は「ローカルモードでスキップ」）して設定からモデルを選択します。

![チームでログインするかローカルで続行](../../../public/screens/ja-login.png)

> 初期設定は信頼できる開発環境でのみ使用してください。コンテナはホストのプロジェクトを自動でマウントせず、モデルもダウンロードしません。

Docker のみなら設定でバックエンドのみを選び、添付なしの短文を送ってモデルから返事が届くことも確認します。

## 手元のプロジェクトを使う

`mateone start` またはデスクトップアプリならローカルエンジンも一緒に起動します。Docker 側の画面から手元のリポジトリや CLI を扱う場合は、Rust を用意して次を実行したままにします。

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

ハイブリッドを選び直して再読み込みします。本機とコンテナはいずれも標準で **8081–8084** ポートを使い、`mateone start` でポートを変更したときも画面へ自動反映されます。

## 停止と再開

`mateone start` や手元のエンジンは端末で Ctrl + C を押して終了します。Docker の停止は `docker compose stop`、再開は `docker compose start` です。
