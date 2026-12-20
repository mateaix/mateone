# Choose a model source

If Codex already works in your terminal, try the local CLI first. For an API connection, use the credentials issued for that endpoint.

![Select a source on the left to inspect its models.](../../../public/screens/en-models.webp)

## Start with what you have

**Where is the provider list?** **More → Model Providers**

![The sidebar menu also links to team tools and settings.](../../../public/screens/en-more.webp)

- Signed in to Codex? [Reuse your CLI login](local.md).
- Have an API key? [Add a provider](provider.md).
- Running Ollama or LM Studio? [Import a local model](local.md#import-a-local-model).
- Using a team workspace? Try the assigned source first. See [Accounts](accounts.md) to manage subscriptions.

## Two ways to run Astra

![Choose the local tool or a model under your API provider.](../../../public/screens/en-picker.webp)

**Codex CLI (CLI)** runs the local tool using its credentials and model preferences. **OpenAI API: gpt-6.3-astra** uses the saved API provider. Even if the model is the same, billing, tools and permissions can differ.

## Verify the selection

Start a new chat and ask for a one-word reply without attachments. Verify the selected source and check its usage records for billing. If only the provider name appears, [check the model ID](manage.md).

![Check the selected provider and model below the composer before sending.](../../../public/screens/en-selected.webp)

> Screenshots show MateOne with example data. Availability depends on your account.

**Does a reply prove which source ran?** Open two new chats. Pick the CLI in one and the API provider in the other. Send “Reply OK” to each and check the source labels and usage records. Either request may incur charges.
