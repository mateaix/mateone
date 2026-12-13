# Connect a model

Use a provider supplied by your team, your own key or a model already running on your computer.

![Model Providers · Choose a source on the left and inspect it on the right](../../../public/screens/en-models.png)

## Team and personal accounts

1. Go to Settings → Model Providers and select the source your team configured.
2. For a personal key, choose Add Provider and enter the endpoint and key in the configuration form. Never paste secrets in chat.
3. Test the connection and check that the model is visible. Return to New and select it below the message box.

“Reachable” means the endpoint answered. It does not confirm access to every model. Check the exact model ID and visibility switch, then send a short test message. A 403 may indicate missing permissions. A 429 can mean a rate or quota limit.

## Local models

Start Ollama or LM Studio and verify that a model responds there. Check your local engine connection and refresh the model list. You can also enter `/connect` and ask to scan for local models.

## Coding CLIs

Install the CLI and sign in from a terminal first. Check its detection status under local CLI peers. Native authentication uses the CLI’s account. With Bridge, check the destination and billing account.
