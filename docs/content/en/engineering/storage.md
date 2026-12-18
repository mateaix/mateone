# Local data

If chats disappear after switching connections, check the account, backend, mode and Runtime address before clearing data.

## Locate the workspace

Local mode or a desktop with no backend URL routes supported requests to local storage. Cloud models still need a connection. Check the offline database counts in Settings and query the configured Runtime port.

```bash
curl -fsS http://127.0.0.1:8082/v1/local-store/health
```

`dbPath` normally points to `~/.mateone/local-workspace.json`. The same folder also stores local memory (`memory.db`) and background Cron schedules with run history (`schedules.json`). `MATEONE_DATA_DIR` overrides the directory. Some fallback records may live only in browser or WebView storage, so back up the whole `~/.mateone` folder before upgrading.

## Back up before upgrading

Quit the app and stop any external daemon before copying the file to protected storage. It can contain messages, paths and API keys. Keep it out of Git and support tickets. Test a copy in an isolated directory. Back up project files separately.

## Sync to the backend

The action appears outside local mode when the backend is reachable and Runtime has pending chats.

![Two of five chats are pending. Verify the account and server first.](../../../public/screens/en-store.png)

Sync creates remote copies of unmarked ordinary chats including titles, directories, models and messages. Arena sessions are excluded. Later edits do not automatically sync both ways. Keep a separate backup.

## Verify the transfer

Compare titles and the first and last messages with the originals. The counter tracks sessions and cannot confirm each message. Check for partial remote copies before retrying.
