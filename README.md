# CLI Proxy API Management Center

Manage [CLIProxyAPI](https://github.com/RoodraNambisa/CLIProxyAPI) configuration, credentials, channels, usage and maintenance tasks from a single HTML file. The panel connects to `/v0/management` and shows controls supported by the connected instance.

[简体中文](README_CN.md) · [Download management.html](https://github.com/RoodraNambisa/Cli-Proxy-API-Management-Center/releases/latest) · [Management examples](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-console_CN.md) · [Developer index](docs/console_CN.md)

[Read-only OpenAPI](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-inspection.openapi.yaml) · [Task OpenAPI](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-tasks.openapi.yaml)

This project builds on the [upstream management center](https://github.com/router-for-me/Cli-Proxy-API-Management-Center). Extended controls require a compatible server. The linked server guides are in Chinese.

## Connect

1. Start CLIProxyAPI and open `/management.html` on the service port. If the server has a `remote-management.access-path` prefix, use it for both the page and the management API.
2. Verify the suggested address. You can also enter `http://localhost:8317` or a URL including the full management path.
3. Enter the management key for this instance. Configure model clients' `api-keys` separately under **Configuration → Credentials & Keys**.

Check `remote-management.allow-remote` for access from other devices. Avoid saving keys on shared devices. Remove credentials, private addresses and raw configuration from reports.

## Find a setting

Press `Cmd K` or `Ctrl K` and enter a page, option, priority or YAML field. Use the arrow keys to navigate, Enter to open and `Esc` to dismiss. On desktop, `Cmd B` or `Ctrl B` toggles the sidebar.

| Task | Search or open | What to do |
| --- | --- | --- |
| See where a model can run | Routing | Enter a model ID, select HTTP or WebSocket and inspect the preferred and fallback groups. |
| Adjust priority or weight | Routing | Select multiple rows or drag a credential between priorities. Review candidates before saving. |
| Check remaining quota or enable a credential | Credentials | Use the list or either card view. Expand the credential for observation sources and reset times. |
| Set how many credentials to try per round | `max-retry-credentials` | Set the global limit, then override by priority. A blank override inherits. Zero allows all available credentials in that priority. |
| Recover from a refresh problem | Credentials | Expand a Codex credential, inspect its last refresh and reauthorize that credential if needed. |
| Review service tiers | `service_tier` or `routing.service-tier-policy` | Check global, priority, credential and model policies and the tiers visible to clients. |
| Edit priority 5 | `priority 5 Fast` | Jump to the override. Add a missing rule explicitly. |
| Find Fast overrides | `Force Fast` | Search results show matching priorities. |
| Check concurrency and RPM | `concurrency`, `priority 5 concurrency` or `API Key` | Review global, priority and client limits. Credential request limits use fixed windows. |
| Edit a channel or file | `API channels` or `auth files` | Use the pencil to edit. Expand the row or card for status, proxy, limits and details. |
| Connect a provider | AI Providers or OAuth Login | Search by model or channel. Check authentication type and status together. |
| Check load and costs | Usage | Set the live window separately. Review history by trend, request, model, API, credential or failure. |
| Inspect one account | Quota or Codex Analytics | Choose an available credential and a date range. Check the provider and source file. |
| Maintain the instance | System Information or Logs Viewer | Inspect version, storage and active tasks. Temporarily capture request contents in memory for diagnostics. |

### Preview routing

1. Open **Routing** (`#/routing`). Under **Request options**, select a client and session to inspect an earlier choice. Preview reads the current state without generating a model response.
2. Start with the preferred group. Expand a credential to check limits, cooldowns and model matches. An inherited tier follows its parent until overridden.
3. Review the candidate list before and after proposed changes, including drafts outside the filter. On conflict, reload and check the latest state. After a partial save, resolve only the remaining changes.

The preview reflects a point in time. Capacity, session bindings and random, round-robin or weighted selection can change the eventual route. See [routing rules and APIs](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/routing-preview_CN.md).

### Credentials and quotas

Use checkboxes for batch selection and switches to enable or disable credentials. Enable a disabled parent channel first. Lists help with bulk operations. Cards show live metrics and proxy details. Compact mode keeps the main actions, status and quota visible.

Quota comes from the latest valid observation or a manual refresh. `5h` and `7d` indicate the five-hour and seven-day windows. `—` means unavailable, `0%` means exhausted and a crossed-out value is stale. Opening the page does not query every upstream. Expand the credential or use the refresh menu to update the current page.

### Find a request

Under **Usage → Requests**, search retained records in the selected range by request ID, session ID, email, file name, channel or credential index. Use **More filters** for an exact match on the CPA log request ID.

- Open a request to view and copy the client IP recorded by the server, or enable the **Client IP** column. Search accepts part of an address. For an exact match, enter a full IPv4 or IPv6 address under **More filters**. The panel sends the exact address in a request header when supported. Older servers use a query parameter that proxy access logs may record.
- The table keeps each address and its copy button on one line. If requests all show a gateway address, use **Check current source** under **Network & Routing → Compression and connection limits → Trusted reverse proxies**. Verify that the proxy overwrites forwarding headers and trust only its direct peer address. Restart CPA and check a new request. Existing records keep their original addresses.
- Expand a request to see its final upstream target and compare retries under **Attempts**. Search also matches recorded targets. Addresses include only the scheme, host, port and recognized route template. Select **Include upstream targets once** to include them in the next export.
- Use **More filters → Execution** to find upstream protocols, WebSocket fallback, reconnections and target changes. A request can match any recorded attempt.
- Request CSV and JSON exports omit client IPs by default. Select **Include client IP this time** before exporting. The option resets after each download. Older requests without a recorded IP remain blank.
- **Client API key** identifies the caller. Search by note or visible suffix. **Upstream credential** selects the account or channel that handled the request. Search also finds credentials used during retries.
- **Incomplete** describes one upstream response. Open it or enable **Incomplete reason**. For **New input received**, choose **Same session** to find later responses. Older records without a precise reason show an unknown reason.
- **More filters** includes historical source and execution state. On narrow screens it also contains path, client key and upstream credential. Remove an active filter with its close button.
- Refresh keeps filters and opens page one with a new snapshot. Later pages use the same snapshot. Refresh again to include newly completed requests. Exports include only the current page. If an older server cannot confirm a filter, update it or remove that filter.

### Recover a Codex credential

Loading, inference verification and token refresh are recorded separately. For an unknown refresh outcome, check credential status first. Reauthorize the original account and workspace when needed. Optional inference verification sends a real request and can consume quota. See [refresh and backups](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/codex-refresh_CN.md).

### Service tiers

To use Fast at priority 5 with one model on Standard, search for `priority 5 Fast`, choose **Force Fast** and save. Edit that credential or channel, set the upstream model to **Force Standard**, save, then open **Preview saved tier policy**.

Enter the upstream model ID. If required, add the public model name used by the client. Preview shows the expected outbound value and its source without generating a response. Unset overrides inherit. Client catalog choices and outbound policy are separate. Request details record the actual settings at execution time.

### Find accounts and review estimates

Under **Credentials → More actions → Session bindings**, search by name, email, file name, channel or model. Check the account and scope before unbinding. Capture, logs, usage and routing support credential names. Use the original identifier for a legacy record with no name.

- Expand **Settings** on a model row to change its tier, in-session reasoning updates or compatibility options. Reverting changes to their initial values clears the unsaved-changes prompt.
- In **Usage → Requests**, select persistent protocol, outbound mode, reported mode, deadline and renewal columns. A sent or echoed parameter alone cannot establish an active deadline. See [persistent work](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/persistent-work_CN.md).
- **Usage → Model prices → Billing rules** enables long-context pricing by default. Fast and Ultrafast share one switch, off by default, based on the actual outbound tier. Credential or channel overrides take precedence over priority and global settings. Saving recalculates retained history. Missing details can leave a partial estimate. A custom price overrides the model’s tiered rates. See [pricing](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/usage-model-prices_CN.md).
- In Codex settings, the realtime model list shows the WebSocket endpoints for transcription and translation. Request details distinguish reported duration from estimates based on forwarded audio.
- Under **Codex → Project API keys · Voice and audio**, enable Live, Realtime and file audio independently. List original model IDs on an OpenAI-compatible or Codex API channel. Project calls may incur charges. Choose `X-CPA-Media-Channel: project` or `cpa_channel=project` on shared endpoints. Omitting both keeps Codex OAuth or Grok speech synthesis.
- Project Live accepts `gpt-live-1.1` and `gpt-live-1.2`. Use 1.2 for video. Connect to `GET /v1/live/sessions` for WebSocket audio. Send `session.start` with `session.model` and wait for `session.started` before sending audio. Codex OAuth Live continues to use WebRTC. Provider secrets, delegated tools, Instant Connect and storage have separate switches, all off by default.
- In **Codex → WebRTC media transport**, choose Direct, Automatic or Relay. Automatic opens a control connection for Codex OAuth and only retries through a relay after confirming the first call ended. Project Live and Realtime voice prefer direct media with control when supported. Otherwise CPA selects relay in advance and submits a single offer. Request details show the chosen path and any gaps in usage. See the [voice and audio guide (Chinese)](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/media_CN.md).

### Save and restore

The visual editor edits the first YAML document. Source mode shows all documents. Review the [YAML rules](docs/yaml-documents_CN.md), [instance identity](docs/server-id_CN.md) and [field updates](docs/config-fields_CN.md) when working across windows or switching servers.

- Both editors share a draft. Review the masked diff before saving.
- For client keys, choose **Save limits** for concurrency, RPM and queue changes. Pending edits survive filters, pagination and section changes. Filter to view only pending limits. Provider, priority and credential-testing permissions save immediately. Save manual source edits before updating keys separately.
- On conflict, select **Compare YAML** to view the server and draft side by side. Keep a copy of your edits before reloading. Without a strong `ETag` the panel checks once more before saving, but another writer may still update the file.
- Credential history follows the selected range. Expand **View Models** to compare that period with all time. Older servers provide only all-time totals.
- The history header, credential, model and API breakdowns show average TPS. Add TPS to individual request columns. First-token latency remains in the details. Logs show TPS when linked to a usage record.
- [TPS](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-console_CN.md#输出速度) divides eligible output tokens by total execution seconds, including time to first token. Reasoning tokens already count toward output. Requests without valid output or elapsed time are excluded.
- Historical collection and persistence are independent. Request disk logging and automatic Usage snapshots default to off on new servers. Enable persistence explicitly to restore history across restarts. Live concurrency, queues and RPM reset on restart. Servers supporting `/usage/prices` store model prices.
- If a control is missing, check the instance role, version and capabilities. The panel uses compatible paths for older servers and enables previews as supported.

## Develop and verify

Use the Node.js version in [.node-version](.node-version). Install dependencies when setting up the project or after the lockfile changes. The development server prints the local URL.

```sh
npm run check:lock
npm ci --ignore-scripts
npm run dev
```

Choose local checks using the [engineering guide](docs/engineering_CN.md). For documentation changes, review accuracy, links, translations and privacy. For code, run relevant tests, type checking and lint on affected files as needed. For example, when editing the release notes generator, run the following commands.

```sh
npm test -- scripts/release-notes.test.mjs
npm run type-check
```

Use `npm run check` for broad refactors as needed. To verify a build, run `npm run build` and preview it with `npm run preview`. The `npm run build:panel` command only bundles the panel. Branch pushes and pull requests do not trigger GitHub Actions. The [version tag workflow](.github/workflows/release.yml) publishes `dist/index.html` as `management.html`. See the [configuration guide](docs/config-iteration_CN.md) for configuration round trips and release notes.

The panel uses React, TypeScript, Vite, Zustand, React Router, CodeMirror, Chart.js, SCSS Modules and i18next. It supports Simplified Chinese, Traditional Chinese, English and Russian. Read the [contribution guide](docs/governance_CN.md) before submitting changes. Include versions and reproduction steps in bug reports and redact screenshots.

## License

MIT
