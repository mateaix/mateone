# Local data

If chats disappear after switching connections, check the account, backend, mode and Runtime address before clearing data.

## Locate the workspace

Local mode or a desktop with no backend URL routes supported requests to local storage. Cloud models still need a connection. Check the offline database counts in Settings and query the configured Runtime port.

```bash
curl -fsS http://127.0.0.1:8082/v1/local-store/health
```

Use the parent directory of the returned `dbPath` for backups. The default file is `~/.mateone/local-workspace.json`. Set `MATEONE_DATA_DIR` before starting Runtime to change the directory. Include `memory.db` and `schedules.json`. Copying this directory does not include data held only in the browser or WebView.

## Back up before upgrading

Quit the app and stop any external daemon before copying the file to protected storage. It can contain messages, paths and API keys. Keep it out of Git and support tickets. Test a copy in an isolated directory. Back up project files separately.

## Sync to the backend

The action appears outside local mode when the backend is reachable and Runtime has pending chats.

![Two of five chats are pending. Verify the account and server first.](../../../public/screens/en-store.webp)

Sync creates remote copies of unmarked ordinary chats including titles, directories, models and messages. Arena sessions are excluded. Later edits do not automatically sync both ways. Keep a separate backup.

## Verify the transfer

Compare titles and the first and last messages with the originals. The counter tracks sessions and cannot confirm each message. Check for partial remote copies before retrying.
