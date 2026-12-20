# インストールと起動

自分の PC だけで使うなら Java やデータベースは不要です。共有アカウントやチーム承認が必要なときだけ Docker で一式を起動します。

[デスクトップ版](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)

## サービスを起動する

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

端末を開いたまま [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) にアクセスし、[モデルを接続](../models/models.md)します。添付なしで「OK とだけ答えて」と送り、応答を確認します。ローカル CLI でも質問やコードをクラウドに送信する場合があります。

### 配布版を使う

macOS または Linux（x86_64、ARM64）では Releases に CLI アーカイブ、`mateone-web-dist.tar.gz`、`SHA256SUMS.txt` が揃っていれば、スクリプトを確認してリポジトリ直下で実行します。揃っていない場合は上記のソース版を使います。

```bash
bash scripts/install.sh && "$HOME/.local/bin/mateone" start --open
```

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

各サービスの起動後に [MateOne](http://127.0.0.1:3000) を開き、登録またはログイン（ローカル試用は「ローカルモードでスキップ」）して設定からモデルを選択します。

![チームでログインするかローカルで続行](../../../public/screens/ja-login.webp)

> 初期設定は信頼できる開発環境でのみ使用してください。コンテナはホストのプロジェクトを自動でマウントせず、モデルもダウンロードしません。

Docker のみなら設定でバックエンドのみを選び、添付なしの短文を送ってモデルから返事が届くことも確認します。

## 手元のプロジェクトを使う

Compose が `8081–8084` を使用するため、同じ PC で別のエンジンを起動できません。手元のリポジトリを使うには `docker compose stop` で停止して上記の個人用環境を起動します。ハイブリッドでは別のホストにチーム用バックエンドを置き、手元のデスクトップ版で `/files` に README があるか確認します。

## 停止と再開

`mateone start` や手元のエンジンは端末で Ctrl + C を押して終了します。Docker の停止は `docker compose stop`、再開は `docker compose start` です。

**翌日また使うには？** ソース版では `make start` を再実行します。`dist/index.html` があると再利用されるため、画面を変更した場合は先に再ビルドします。

```bash
npm --prefix apps/web run build && make start
```
