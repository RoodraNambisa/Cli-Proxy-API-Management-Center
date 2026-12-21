# CPA management panel

Use the [console map](docs/console_CN.md) and [engineering guide](docs/engineering_CN.md) to locate the owner of a change. Read the [repository and release rules](docs/governance_CN.md) before publishing.

## Change boundaries

- Keep services independent of screens, editors and React stores. Keep feature imports acyclic. Separate shared rules from presentation.
- Preserve credential identity and connection generation across asynchronous operations. Test partial failure, cancellation and stale responses.
- Follow [configuration changes](docs/config-iteration_CN.md) and [YAML round trips](docs/yaml-documents_CN.md). Preserve unknown fields and unsaved edits. Update all supported locales for visible strings.
- Follow the [management contract](docs/management-contract_CN.md) for changes to server routes, capabilities or defaults.

## Verification

Use [.node-version](.node-version). Run `npm run check:lock` before `npm ci --ignore-scripts`. Run focused tests, then `npm run check` and `npm run build`. Check the paired server for coordinated releases and test relevant keyboard and mobile interactions.

## Shared instructions

Track root and nested `AGENTS.md` files with the code they govern. Keep only directory-specific differences in nested files. Update the guide, tests and checks together. Use synthetic examples and review all outgoing files, commits and artifacts for sensitive data.
