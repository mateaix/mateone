# Local Codex and model servers

Use the CLI settings for any of the **30 supported local coding tools** (16 ACP warm-pooled, including Codex, Claude Code, Gemini CLI, Kimi Code, WorkBuddy, CodeBuddy, Taiyi, DeepSeek Harness, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, and Plandex) with ACP-only filtering, auto-detected model tags, single/batch quick tests, broken-shim filtering, and native image delivery. Use the local app importer for model servers.

## Reuse your Codex login

**More → Model Providers → Local CLI Peers** → Codex → **In Chat**

Run these in the terminal you normally use. If signed out, run `codex login`.

```bash
codex --version
codex login status
```

In Model Providers, open Local CLI Peers and rescan. Enable **In Chat** for Codex and choose **Native CLI Auth**.

![Auto leaves model selection to Codex.](../../../public/screens/en-cli.webp)

If the tool is missing, find its executable with `command -v codex` or `where.exe codex` on Windows. Enter only the executable path and rescan.

## Use GPT-6.3 Astra

When Codex already defaults to `gpt-6.3-astra`, choose **Auto (CLI Default)**. Clear any older explicit selection. Choose Codex CLI below the composer in a new chat and start with a read-only request.

![Check the tool and authentication mode before sending.](../../../public/screens/en-native.webp)

Running `codex -m gpt-6.3-astra` tests that terminal session only. It does not change MateOne defaults.

## Import a local model

Load a model in Ollama or LM Studio first. Choose Import from local app and check the address and model count before importing.

![The sample has one model available in Ollama.](../../../public/screens/en-local.webp)

Default ports are Magpie 3425, Ollama 11434, LM Studio 1234 and llama.cpp 8088; Docker containers also discover host Ollama and LM Studio automatically. If offline, check the service. If the count is zero, load a model and rescan. Saving an account connection also needs a backend.

Run the check for your server on the machine that hosts it. These examples use default ports. An empty list means the server responded but returned no model IDs.

```bash
# Ollama
curl -fsS http://127.0.0.1:11434/api/tags

# LM Studio
curl -fsS http://127.0.0.1:1234/v1/models
```

If the terminal can list models but the workspace cannot, check the bridge URL in [Connection settings](../start/settings.md).

## Connect Magpie

Start Magpie and enable a model or routing group. In Model Providers, import from local apps and choose Magpie. If it is already listed, select the provider and click **Sync Magpie Models**. Pick the returned ID in a new chat and send a short test without project files.

Check `http://127.0.0.1:3425/api/hello` to identify the gateway. Discovery queries `/v1/models`. For a custom port, adjust the OpenAI-compatible base URL `http://127.0.0.1:3425/v1` and supply credentials if required. Magpie may forward requests to cloud services. Check the destination before sharing code. Install coding CLIs separately.

[Magpie · Connect Magpie](https://usemagpie.ai/docs/integrate)
