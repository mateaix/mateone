# Troubleshooting

First identify which part failed. A missing local file and a model that cannot respond have different causes.

## The site won’t open

For `make start`, check the URL printed in the terminal (default port `5173`). If a port is busy, check for a running desktop engine or Compose stack before restarting. [Installation guide](../start/install.md)

Run `docker compose ps` and check the web port mapping for 3000. If the page loads but sign-in fails, inspect `docker compose logs --tail=60 mateone-java`.

For the full Compose stack, run these commands at the repository root. Check the web logs for page errors and the Java logs for sign-in failures.

```bash
docker compose ps
docker compose logs --tail=60 mateone-web
docker compose logs --tail=60 mateone-java
```

## The model list is empty

Check the connection mode, provider, visibility and quota. Test local models in their own app before [checking the connection](../models/models.md).

- `401` / `403` — Check which service rejected the request. Verify the workspace login or provider access accordingly.
- `404` — Check the model ID and endpoint for repeated path segments.
- `429` — Check quota and rate limits. Wait before retrying with one short message.
- **Local model cannot read images** — Confirm the selected model supports vision (for example `gemma4`) rather than a text-only model (such as `deepseek-r1`), or switch to a vision-capable cloud/CLI route.
- **CLI shows `[CLI_LOGIN_REQUIRED]` or is missing** — Run the displayed login command or switch credential mode to **Bridge Proxy**; if installed in your terminal, ensure it is not a broken cross-architecture shim and enter its full binary path.

## Local files are missing

Verify the folder and engine ports. These commands check the default local bridge and runtime.

```bash
curl http://127.0.0.1:8081/health
curl http://127.0.0.1:8082/health
```

If 8082 is unavailable, [start the engine](../start/install.md#connect-a-local-project). If both checks pass, confirm the folder is local and the app has read permission.

When chat works but files do not, remember that 8081 serves the model bridge and 8082 serves files and Git. If both respond, check the selected folder. A blank diff can simply mean all edits are staged.

![Check Bridge and Runtime in Advanced & Developer Settings.](../../../public/screens/en-ports.webp)

**Does an empty process list mean nothing is running?** If Monitor also shows `Failed to fetch`, it could not read process data. Check Runtime on the configured port and refresh before starting a duplicate job.

![Monitor with Runtime disconnected. The counters cannot confirm task status.](../../../public/screens/en-diagnostics.webp)

If `/files` works but `/review` finds no edits, [check staged changes](../workspace/review.md).

## Report an issue

Include your OS, mode, steps and expected result. Remove tokens, emails, private paths and project content from screenshots and logs.

```text
OS and version / connection mode / app version
Steps with sample data
Expected / actual result / time and time zone
Redacted error / relevant service port
```
