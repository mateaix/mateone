# Install and run

You do not need Java or a database to use MateOne on your own computer. Start the full Docker stack only when your team needs shared accounts, quotas, and approvals.

[Desktop app](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)

## Start the workspace

### Personal workspace from source

Install Git, Make, stable Rust, Node.js 22.12+ and npm. Clone the repository first, or skip these two commands if you already have the source.

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

Run these commands from the repository root.

```bash
npm --prefix apps/web ci
make start
```

Keep the terminal open. Visit [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [connect one model](../models/models.md) and send “Reply with OK” without attachments. A reply confirms the model connection. A local CLI using a cloud model may send prompts and code off your machine.

### Using a published build

On macOS or Linux (x86_64 or ARM64), check Releases for the CLI archive, `mateone-web-dist.tar.gz` and `SHA256SUMS.txt`. If all three are present, review and run the installer from the repository root. Otherwise use the source steps above.

```bash
bash scripts/install.sh && "$HOME/.local/bin/mateone" start --open
```

### Team workspace with Docker Compose

For a team, run this separately from the repository root on a trusted development network. Compose publishes database and engine ports. Set private credentials in `.env` before starting.

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

When `postgres`, `mateone-java`, `mateone-rust`, and `mateone-web` are running, open [MateOne](http://127.0.0.1:3000), register or sign in, or click **Skip Sign-In (Local Mode)** to explore locally first.

![Sign in with your team account or continue locally](../../../public/screens/en-login.webp)

> Keep the default setup on a trusted development network. Replace default credentials before exposing services. Containers do not automatically mount your projects or download model weights.

With Docker alone, choose **Remote Backend Only** in Settings and send a short message without attachments to verify the model replies.

## Connect a local project

Use one engine per host on ports `8081–8084`. Compose already binds them. To work on a host checkout, stop the local stack with `docker compose stop` and use the personal workspace above. For Hybrid mode, keep the team backend on a separate host and use the desktop engine. Check `/files` for the project README before requesting changes.

## Stop and restart

Press Ctrl + C in the `mateone start` or daemon terminal to stop local services. For Docker, run `docker compose stop` to pause and `docker compose start` to resume.

**How do I reopen the workspace tomorrow?** For a source build run `make start` again. After editing the web app, rebuild it first. The Make target reuses an existing `dist/index.html`.

```bash
npm --prefix apps/web run build && make start
```
