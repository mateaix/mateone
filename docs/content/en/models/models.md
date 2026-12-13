# Choose a model source

Open **Settings → Model Providers**. If you already use Codex in a terminal, start with the local CLI. You only need an API key for a separate API connection.

![Select a source on the left to inspect its models.](../../../public/screens/en-models.png)

## Start with what you have

- Signed in to Codex? [Reuse your CLI login](local.md).
- Have an API key? [Add a provider](provider.md).
- Running Ollama or LM Studio? [Import a local model](local.md#import-a-local-model).
- Using a team workspace? Try the assigned source first. See [Accounts](accounts.md) to manage subscriptions.

## Two ways to run Astra

![Choose the local tool or a model under your API provider.](../../../public/screens/en-picker.png)

**Codex CLI (CLI)** runs the local tool using its credentials and model preferences. **OpenAI API: gpt-6.3-astra** uses the saved API provider. Even if the model is the same, billing, tools and permissions can differ.

## Verify the selection

Start a new chat and ask for a one-word reply without attachments. Verify the selected source and check its usage records for billing. If only the provider name appears, [check the model ID](manage.md).

![Check the selected provider and model below the composer before sending.](../../../public/screens/en-selected.png)

> Screenshots show MateOne with example data. Availability depends on your account.
