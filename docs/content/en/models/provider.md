# Connect GPT-6.3 Astra by API

Use an API key and an available model ID from the [OpenAI model catalog](https://developers.openai.com/api/docs/models). To keep using your Codex login, follow [Local tools](local.md).

## Choose a preset

Go to **Model Providers → Add Provider** and search for OpenAI. Choose the preset that issued your key.

![OpenAI, subscriptions and Azure use different settings.](../../../public/screens/en-presets.png)

Name the connection “OpenAI API” and check the domain before entering a key.

![Put the key in the API Key field, never in a message.](../../../public/screens/en-provider.png)

## Match the protocol

For direct OpenAI access, leave `https://api.openai.com/v1` and `openai-responses` in place. Do not append `/responses` again. For a team gateway, keep its path prefix.

![Match the format to the endpoint your service supports.](../../../public/screens/en-protocol.png)

Use `openai-chat` for `/chat/completions`, `openai-responses` for `/responses`, `anthropic` for Anthropic Messages or `google-genai` for Google GenAI.

## Probe and save

Click **Probe Models**. Recheck the detected protocol and count. Leave remote calls off for a private source. Save and select `gpt-6.3-astra` in a new chat.

![Example response with one model. Test a real message separately.](../../../public/screens/en-probe.png)

If the gateway does not list models, confirm the ID with its administrator and [add it manually](manage.md).

## Import a file

Choose **Import from file**. Load a JSON file or paste the example. Check the URL first. Add your own key in Edit Provider after import.

```json
{
  "name": "OpenAI API",
  "protocolType": "openai-responses",
  "baseUrl": "https://api.openai.com/v1",
  "models": [
    "gpt-6.3-astra"
  ],
  "shareEnabled": false
}
```

![Preview the settings before confirming.](../../../public/screens/en-file.png)

For multiple providers use an array. If an import stops midway, check which entries already exist before retrying. Keep keys out of shared files.
