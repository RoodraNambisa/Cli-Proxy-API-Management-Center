# CLI Proxy API Management Center

A single HTML page for managing [CLIProxyAPI](https://github.com/RoodraNambisa/CLIProxyAPI). This fork uses `/v0/management` and discovers available controls from the connected instance.

[中文文档](README_CN.md) · [Download management.html](https://github.com/RoodraNambisa/Cli-Proxy-API-Management-Center/releases/latest) · [Read-only OpenAPI](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-inspection.openapi.yaml) · [Task OpenAPI](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-tasks.openapi.yaml)

This project builds on the [upstream management center](https://github.com/router-for-me/Cli-Proxy-API-Management-Center). Extended controls require the corresponding fork APIs.

## Connect

Start CLIProxyAPI and open `/management.html` on its API port. If the instance sets `remote-management.access-path`, include that prefix before both the page and management API paths. Verify the suggested address and enter the management key. Configure keys for model clients separately under the client API key settings.

For remote access, check `remote-management.allow-remote`. Keep management credentials off shared browser profiles. Remove sensitive configuration, URLs and keys from reports.

## Find a setting

Press `Cmd K` or `Ctrl K` from the console. Use the arrow keys, Enter and Escape to navigate. Press `Cmd B` or `Ctrl B` to collapse the desktop sidebar.

| Task | Entry |
| --- | --- |
| Check service tiers across scopes | Search for `service_tier` or `routing.service-tier-policy`. Select a priority, credential or model to edit its policy. Catalog choices and outbound policy are separate controls. |
| Jump to an override | Search for `priority 5 Fast` or `priority -5 concurrency`. Missing priorities require an explicit add action. |
| Inspect credential activity | Search for `API channel` or `auth files`. Expand a row for details or use the pencil to edit it. List and card views are available. |
| Verify a saved model policy | In the credential or channel editor, enter the upstream model ID. The preview shows the expected value and policy source without generating a response. |
| Check limits | Search for `API Key` or `concurrency`. Key searches stay local and the live panel polls the current page only. |
| Check remaining quota | Open **Credentials**. Each row and card has a status switch. Expand a credential for quota observations and reset times. |
| Set the number of credentials to try per round | Search for `max-retry-credentials`. A blank priority override inherits the global value. Zero allows all available credentials in that priority. |
| Review usage | Choose a window for live traffic independently of the history range. Inspect request details, models, credentials, failures and costs. |
| Manage providers and maintenance | Use the provider and OAuth pages for connections. System information includes version checks, storage and maintenance tasks. Use temporary in-memory capture in Logs to inspect request contents. |

The form and YAML editor share a draft. Review the masked diff before saving. For a client key, use **Save limits** for concurrency, RPM and queue changes. Pending limits survive filters, pagination and section changes. Access changes save immediately. Save any manual source edits before updating key settings separately. On a version conflict, choose **Compare YAML** to review the server and draft in a read-only diff. Keep a copy of any edits before reloading. For servers without strong ETags, a final read narrows the race between review and submission. Atomic protection requires conditional writes on the server.

The credentials page uses the latest available observations and manual quota checks. A dash means no data, zero means exhausted, and a crossed-out value is stale. Opening the page does not start upstream quota checks. Select a row with the checkbox or change its enabled state with the switch. Enable a disabled parent channel before enabling a child.

In **Usage**, refreshing request details keeps the filters and returns to the first page with a new time window. With an updated server, subsequent pages exclude requests that finished after page one. Refresh to include them.

Usage by credential follows the selected date range. Expand a credential to compare its models for that period or switch to all time. Older servers return only all-time totals.

The history header, credentials, models and API breakdowns show average output tokens per second (TPS). Turn on the TPS column for individual requests. Log details show it when a matching usage record is available. TPS divides the sum of eligible output tokens by the sum of their execution times in seconds, including the wait for the first token. Reasoning tokens count once as part of output. Missing measurements do not lower the average.

Historical collection and persistence are independent. Live counters and queues reset on process restart. Supported instances store model prices through `/usage/prices`.

### Finding credentials and reviewing estimates

Search session bindings by name, email, channel or model. Check the account and scope before unbinding. Diagnostics and request capture use the same credential references. Older servers may require an exact ID.

In **Usage → Request details**, choose persistent protocol, outgoing mode, reported mode, deadline and renewal columns as needed. A successful send or echoed field alone cannot establish an active deadline.

Under **Usage → Model prices**, turn long-context billing and accelerated billing on or off independently. Long-context rates are on by default. Fast and Ultrafast share one switch, off by default, and use the actual outbound tier. Each option checks credential or API channel overrides, current priority and then global settings. Saving recalculates retained history. Custom prices are flat across tiers.

New server defaults disable request file logging and automatic Usage persistence. Explicitly enable Usage persistence to restore history across restarts.

## Develop and verify

Use the Node.js version in [.node-version](.node-version). The lockfile check runs before installation and needs no dependencies.

```sh
npm run check:lock
npm ci --ignore-scripts
npm run dev
```

Vite prints the local development address. The UI uses React, TypeScript, Zustand, React Router, SCSS Modules, Chart.js, CodeMirror and i18next. The top bar offers English, Simplified Chinese, Traditional Chinese and Russian.

```sh
npm run check
npm run build
npm run preview
```

The build inlines assets in `dist/index.html`. [The release workflow](.github/workflows/release.yml) builds a tagged version as `management.html`. Include reproducible steps, versions and test results when reporting issues. For layout changes, attach redacted desktop and mobile screenshots.

[Contributor guide and source map in Chinese](docs/console_CN.md) · [Architecture and maintenance in Chinese](docs/engineering_CN.md) · [Public contribution checklist in Chinese](docs/engineering_CN.md#公开文档和提交规范)

## License

MIT
