# Install and run

Skip installation if your team already hosts MateOne. For a personal trial, start the full stack with Docker.

[Desktop app](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) (Public access unavailable)

## Start the workspace

Install Docker with Compose. Open a terminal in the repository root, next to `docker-compose.yml`. The first build downloads dependencies.

```bash
docker compose up --build -d
docker compose ps
```

When the database, Java, Rust and Web services are running, open [MateOne](http://127.0.0.1:3000), register or sign in, then open Settings → Model Providers.

If you only run Docker and have no local engine, select Remote Backend Only in Settings.

![Sign in with your team account or continue locally](../../../public/screens/en-login.png)

> Keep the default setup on a trusted development network. Replace default credentials before exposing services. Containers do not automatically mount your projects or download model weights.

With Docker alone, select Backend Only. Send a short message without attachments. A working sign-in page confirms the web app loads. A reply confirms the selected model can handle a request.

## Connect a local project

Check whether the desktop app already started the local engine. Otherwise, install Rust and run this from the repository root. Keep the terminal open.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Choose hybrid or local mode. Check that local services point to `127.0.0.1` on ports 8081–8084. The containers use 4900–4903.

## Stop and restart

Run `docker compose stop` from the repository root and `docker compose start` to resume. Press Ctrl + C in the Rust terminal to stop a manually started engine.
