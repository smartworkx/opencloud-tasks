# opencloud-tasks

OpenCloud web extension for tasks: lists and edits CalDAV VTODOs in the user's Radicale collections, through OpenCloud's `/caldav` proxy and the user's existing login.

Status: skeleton only, nothing built yet.

Started from [opencloud-eu/web-app-skeleton](https://github.com/opencloud-eu/web-app-skeleton) (Apache-2.0). Setup, build and install: see the [OpenCloud extension docs](https://docs.opencloud.eu/docs/next/dev/web/extension-system/).

## Quick add from a phone

`https://cloud.example.com/tasks?add=inbox` opens the project `inbox` with the cursor in the Add task field; any open project name works. In Chrome on Android: open the link, then menu > Add to Home screen > Create shortcut (not Install, which opens OpenCloud's start page).

## Alerts

**Turn on alerts** (in the sidebar) sends task reminders and event alarms to this device as web push, also with no tab open. It shows when the app config has `vapidPublicKey` and needs the `alerts` sender from [opencloud-compose](https://github.com/joriswijlens/opencloud-compose/tree/main/alerts).

## MCP server

Lets an AI assistant work with your tasks by the same rules as the extension: `list_projects`, `list_tasks`, `add_task`, `update_task`, `complete_task`, `add_project`, `close_project`, `park_project` (Convert to task). It runs locally over stdio and needs Node 22.18 or newer.

Run `pnpm install` in this repository, then register the server with your MCP client. For Claude Code:

```sh
claude mcp add opencloud-tasks --scope user \
  --env CALDAV_URL=https://cloud.example.com/caldav/ \
  --env CALDAV_USER=your-user \
  --env CALDAV_TOKEN=your-app-token \
  -- node /path/to/opencloud-tasks/mcp/index.ts
```

The token is an OpenCloud app token; the server needs app authentication enabled (`PROXY_ENABLE_APP_AUTH=true` and the `auth-app` service).

Against the local dev stack: `CALDAV_URL=https://localhost:9200/caldav/`, user and token `admin`, plus `NODE_TLS_REJECT_UNAUTHORIZED=0` for its self-signed certificate (never set that for a real server).
