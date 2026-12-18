# Install and run

You do not need Java or a database to use MateOne on your own computer. Start the full Docker stack only when your team needs shared accounts, quotas, and approvals.

[Desktop app](desktop.md) · [GitHub](https://github.com/mateai/mateone) · [Releases](https://github.com/mateai/mateone/releases)

## Start the workspace

### Personal quick start (no Java, ~15 seconds)

Install the prebuilt binary and start your local workspace—chat, 15 coding CLIs, Ollama, Git diffs, and background Cron schedules all run locally:

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

This opens [http://127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) directly without asking for a team account.

### Team workspace or containers (Docker Compose)

Use prebuilt images to skip local compilation (supports `mateone-rust + mateone-web` for zero-Java containers or the full team stack):

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
```

Or build from source in the repository root:

```bash
docker compose up --build -d
docker compose ps
```

When `postgres`, `mateone-java`, `mateone-rust`, and `mateone-web` are running, open [MateOne](http://127.0.0.1:3000), register or sign in, or click **Skip Sign-In (Local Mode)** to explore locally first.

![Sign in with your team account or continue locally](../../../public/screens/en-login.png)

> Keep the default setup on a trusted development network. Replace default credentials before exposing services. Containers do not automatically mount your projects or download model weights.

With Docker alone, choose **Remote Backend Only** in Settings and send a short message without attachments to verify the model replies.

## Connect a local project

Both `mateone start` and the desktop app launch the local engine for you. If the web app runs in Docker and needs access to repositories on your machine, install Rust and keep this running in the repository root:

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Switch to **Hybrid** mode and refresh. Local services and containers both default to ports **8081–8084**, and `mateone start` automatically forwards custom ports to the browser if you change them. Open a familiar folder and verify `/files` before asking an agent to review code.

## Stop and restart

Press Ctrl + C in the `mateone start` or daemon terminal to stop local services. For Docker, run `docker compose stop` to pause and `docker compose start` to resume.
