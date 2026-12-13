# インストールと起動

チームで共有する URL があればインストールは不要です。自分で試す場合は Docker を使います。

[デスクトップ版](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) (現在一般公開されていません)

## サービスを起動する

Compose 付きの Docker を用意し、`docker-compose.yml` のあるリポジトリ直下で実行します。

```bash
docker compose up --build -d
docker compose ps
```

各サービスの起動後に [MateOne](http://127.0.0.1:3000) を開き、登録またはログインして設定からモデルの提供元を選択します。

Docker のみなら設定でバックエンドのみを選びます。

![チームでログインするかローカルで続行](../../../public/screens/ja-login.png)

> 初期設定は信頼できる開発環境でのみ使用してください。コンテナはホストのプロジェクトを自動でマウントせず、モデルもダウンロードしません。

Docker だけならバックエンドのみを選びます。ログイン画面が出たら、添付なしの短文を送ってモデルから返事が届くことも確認します。

## 手元のプロジェクトを使う

デスクトップアプリがエンジンを起動しているか確認します。未起動なら Rust を用意し、リポジトリ直下で次を実行して端末を開いたままにします。

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

ハイブリッドかローカルを選択します。本機は 127.0.0.1 の 8081–8084、コンテナは 4900–4903 を使います。

## 停止と再開

停止は `docker compose stop`、再開は `docker compose start` です。手動で起動した Rust は Ctrl + C で終了します。
