# Connection and appearance

Open Settings at the bottom left. Choose the language, appearance and where requests run. Changing the theme leaves your connections alone.

![General settings · Appearance above the two service planes](../../../public/screens/en-settings.png)

## Choose a mode

- **Hybrid:** use shared sessions and workflows with files and CLIs on your computer.
- **Backend only:** rely on team services. A remote server cannot directly see your computer’s folders.
- **Local:** use installed models or CLIs. Features that require a backend may be unavailable.

Test the two connections separately. Send a message without a file, then open a familiar folder with `/files`. If only the second step fails, check the local runtime before changing provider credentials.

## Check what leaves your computer

A local CLI can still call a cloud service. Before attaching files or diffs, check your model endpoint and CLI account. For offline work, download the weights first and verify that tools do not contact outside services.

## Adjust reading preferences

Choose light, dark or system appearance and the interface language. The documentation site remembers its own settings in this browser.
