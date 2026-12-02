# Calendrier — plugin Noyau

Calendar plugin for [Noyau](https://github.com/getnoyau): dated tasks on a month grid, public iCal / Webcal subscriptions that can be shared between accounts, and an `.ics` export of your tasks.

## Features

- Month grid with the dated tasks of every project, filter by project, selected-day panel grouped by project.
- Add a task on a day, mark it done, schedule an undated task or remove its date.
- Subscribe to public HTTPS iCal / Webcal feeds (Google Calendar, iCloud, Outlook…); share a calendar with other accounts through Noyau's share dialog (the feed address stays with its owner).
- Export of dated tasks as `noyau-todos.ics`.
- Works offline: the page and the last `/events` reply are kept on the device; subscription changes made offline are queued and sent when the network is back.
- MCP tool `calendar` (`days`, 1–90): events and due tasks of the coming days, for agents.

## Permissions

| Permission | Why |
| --- | --- |
| `todos:read`, `todos:write` | Show dated tasks, add, complete and schedule them |
| `projects:read` | Project filter and grouping |
| `network:*` | Fetch the iCal feeds you subscribe to (any public HTTPS host; private addresses are refused) |
| `storage:shared` | Subscriptions are kept for the whole instance, so they can be shared between accounts |
| `sharing` | Open Noyau's share dialog for a calendar |

## Install

Administration → Plugins → Catalogue → **Calendrier**. It can also be installed from this repository's Git URL.

## Develop

```sh
npm install
npm run build      # ui-src/ → ui/app.js, ui/app.css (committed)
npm run validate   # manifest check
npm test
```

`server.js` runs in Noyau's isolated plugin process; `ui/index.html` is the frame view, which talks to Noyau only through the `noyau:*` postMessage bridge (`ui-src/bridge.js`).

## License

AGPL-3.0-only. See [LICENSE](LICENSE).
