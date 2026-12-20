# Manage the model list

Check the exact ID your provider accepts. A display alias does not change the model used for requests.

## Add a missing model

Use the ID returned by your provider in place of the sample `gpt-6.3-astra`. An alias changes only the label.

Choose your own saved provider, clear filters and check visibility.

![Look for the ID before adding it again.](../../../public/screens/en-list.webp)

Choose Add Model, enter the exact ID and optionally set a display alias. Use the limits supplied by the provider.

![The sample context size is a form default.](../../../public/screens/en-manual.webp)

The chat picker lists up to 12 visible IDs per custom provider. Hide unused entries if the one you want falls below that limit.

**Example with 13 IDs.** Hide the first visible model and reopen the picker. If the thirteenth appears, restore the original setting after testing. No new provider or key is needed.

## Adjust model settings

Click a row to copy its ID or change the alias, reasoning effort and image preferences.

![Example preferences and pricing, not a statement of model capabilities.](../../../public/screens/en-advanced.webp)

Overrides cannot expand provider limits or add image support. Prices affect estimates only. Reset defaults to undo local changes.

## Rotate a key

Choose Edit Provider. Leave the key blank only if the form says it keeps the current key. Save a replacement and test a new conversation.

![Create a separate source when switching to another domain.](../../../public/screens/en-edit.webp)

## Diagnose failures

![A saved list can remain visible even after a failed probe.](../../../public/screens/en-offline.webp)

Check the base path and protocol first. For 403 check permissions. For an unknown model compare IDs, including prefixes. If only attachments fail, test a short text message. See [Troubleshooting](../support/help.md).
