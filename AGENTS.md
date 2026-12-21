# Management panel maintenance

Start with [engineering and ownership](docs/engineering_CN.md). The [console map](docs/console_CN.md) locates pages and the [configuration guide](docs/config-iteration_CN.md) walks through one field end to end.

## Maintaining these instructions

Track shared instructions in Git at the root and in the directories they govern. Put project-wide rules here. Use a nested AGENTS.md only for additional local constraints, link to the owning guide or check, and review it with the code it describes. Keep private notes in local excludes and secrets outside documentation.

## Public changes

Write for project users and maintainers. Keep examples reproducible with synthetic data. Exclude private hostnames, emails, machine paths, request data, credentials, personal preferences and task journals. Use `type(scope): summary` for a focused commit. Explain rationale, compatibility and verification in the body for substantive changes. Review the staged patch, all outgoing commits, author identity and release assets using the [publication checklist](docs/engineering_CN.md#公开文档和提交规范).

## Pick the change owner

- Keep HTTP, transport normalization and remote errors in `src/services/api`. Never import a page, a feature editor or a React store into request code. Shared policy belongs in a UI-independent module. Shared presentation belongs in a reusable component with explicit inputs.
- A feature owns its state and user actions. Keep dependencies between features acyclic. Move a shared rule to its owner, or have the integrating page pass data and callbacks. Avoid introducing a barrel that recreates the cycle.
- Account and provider operations must preserve stable identity across reordering, paging and replacement. Check the connection generation after each async boundary. A late response must not change a newer login, query or edit. Test partial success, cancellation and stale responses.
- Follow [YAML round trips](docs/yaml-documents_CN.md) when editing configuration. Preserve unknown keys, comments, intentional defaults and unsaved changes. Update all supported locales for visible strings. Use synthetic test data and isolate browser profiles.
- Update the owning guide, contract fixture and regression tests in the same change when behavior moves. Keep tool versions and thresholds in their source files.

## Check locally

Use [.node-version](.node-version) and the committed lockfile. Run the focused test first, then the same checks as [CI](.github/workflows/quality.yml).

```sh
npm run check:lock
npm ci --ignore-scripts
npm test -- path/to/changed.test.ts --maxWorkers=2
npm run check
npm run build
```

The [package scripts](package.json) cover types, lint, structure, imports, management operations and tests. For UI work also check keyboard access, small screens, loading and error states. Never commit a live credential, raw request, production session or local build.

## Coordinated releases

1. [RoodraNambisa/Cli-Proxy-API-Management-Center](https://github.com/RoodraNambisa/Cli-Proxy-API-Management-Center) is the project repository. Its server is [RoodraNambisa/CLIProxyAPI](https://github.com/RoodraNambisa/CLIProxyAPI). Check remotes and local changes before publishing.
2. Follow the [management contract](docs/management-contract_CN.md). During development run `npm run check:api -- /path/to/CLIProxyAPI`. For a joint release, publish the server commit first, record it in [server-revision.txt](scripts/contracts/server-revision.txt), then run `npm run check:pair -- /path/to/CLIProxyAPI` on the clean checkout. Inspect changes to public defaults and routes before updating snapshots.
3. For a release, verify main and both CI jobs before creating a new panel tag in the current fork series. The [release workflow](.github/workflows/release.yml) builds `management.html` from the tag. Check its target, release notes and downloaded asset. Deployment and server tagging require their own scope.
