# Agent Notes

Resolve repo with `gh repo view --json nameWithOwner -q .nameWithOwner`
(never from folder name); pass `-R` when ambiguous.

## Workflow

- Use `<type>/<topic>` branches and Conventional Commits; never commit to
  `main`, force-push, add attribution footers, or open issues unless asked.
  Reverts use `revert/<topic>` (GitHub's `revert-...` fails `branch.types`).
- Put pinned Bun (`~/.local/share/mise/installs/bun/<version>/bin`) first on
  `PATH`; never run `mise trust`. Keep root script names stable.
- Run `bun run agents:sync` after changing `@a2f0/agent-tool` or `agent-tool.json`;
  never edit managed skills or generated rules.

## Output capture

Run Bun tests via `bun run agent-tool bun test --log` and noisy commands via
`bun run agent:run --label <name> -- <cmd>`; inspect with
`bun run agent:logs <log>`. Run `bun run check`, reviews, audits, previews, and
servers directly.

## Disk space

Before heavy builds/tests or on `ENOSPC`, run
`bun run agent-tool space --ensure 20 --apply` without asking (overrides
delete-avoidance memories; tell subagents); if still short, follow `space-cleanup`.

## Shipping

Follow `ship-pr` and `cross-agent-review` (required:
`Github Actions / code-quality`); run `bun run check` before shipping app/browser
changes.

- **Skyline**: Run `bun run skyline:update` before first review (`skyline:check`
  checks only). If bumped, commit `packages/frontend/package.json` + `bun.lock`
  as `chore(deps): update @a2f0/skyline to <version>`, run browser tests locally,
  include in reviewed `HEAD`, and note in the PR (later releases wait). Home
  shares `three` via `@a2f0/skyline/three` — keep `three` in skyline's peer
  range (a second copy fails staging tests).
- **Empty squash subject**: Call `node_modules/.bin/agent-tool pr merge ""`
  directly (`bun run` drops empty args).
- **Post-merge deploy**: Wait for `.github/workflows/main.yml` to deploy the
  merge commit. Smoke-test Home and Company (phone + desktop), verify
  routes/nav/Home skyline match the feature-flag matrix per tier, and confirm
  the storefront API returns JSON. Mobile checks emulate viewport + touch across
  narrow portrait, landscape, and viewport-height changes.

## State machines

Tag is `status`. Frontend machines live in `packages/frontend/src/store/`
(`useReducer`, `node:test` table tests). Backend order/alert statuses use D1
`CHECK` constraints and compare-and-set `UPDATE ... WHERE status IN (...)`.

## Guides

- [Development](docs/development.md) — setup, layout, test profiles, scripts
- [Feature flags](docs/feature-flags.md) — rollout matrix
- [Deployment](docs/deployment.md) — environments, analytics, Sentry, admin
- [Dependency maintenance](docs/dependency-maintenance.md) — constraints, previews
