# Agent Notes

This file is the shared guidance for coding agents working in this repository.
The rule in `.claude/rules/repository.md` points Claude Code here without
maintaining a second copy of the project instructions.

## Repository Identification (Critical)

Never infer repository identity from the folder name. Always resolve the GitHub repo directly:

```bash
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner)
```

Use `-R "$REPO"` (or `--repo "$REPO"`) on `gh` commands when ambiguity is possible.

## Branch and Commit Rules

- Do not commit or push directly to `main`; work on a branch.
- Name feature branches `<type>/<topic>` using a Conventional Commits type.
  Reverts use `revert/<topic>`; GitHub's generated `revert-...` names do not pass
  the same branch policy.
- Use conventional commits.
- Do not force-push unless explicitly requested.
- Do not add AI attribution/co-author footers.

## Review Feedback (Critical)

Fix valid findings from pull request review comments, scoped to the feedback,
and run the relevant validation (`bun run compile`, `bun run unit`,
`bun run ci-headless` as needed) before committing and pushing. Then reply in
each original review thread with
`agent-tool pr threads reply <comment-id> --body-file <reply-file>`,
saying what changed and naming the fixing commit. Never reply with top-level PR
comments or `gh pr review`. Resolve a thread only when its finding is fully
addressed.

## Repo Validation Commands

Use the exact-pinned `@a2f0/agent-tool` npm package through
`bun run agent-tool`. Its managed skills in `.agents/skills` and
`.claude/skills` own the PR workflow; `agent-tool.json` supplies title and
required CI policy. Dependency maintenance follows the shared
`update-dependencies` skill and
[deployment preview policy](docs/dependency-maintenance.md). Update installed
skills and the generated harness permission rules (`.claude/settings.json`,
`.codex/rules/agent-tool.rules`, `.agent-tool-permissions.json`) with
`bun run agents:sync` after changing the dependency pin or the
`permissions.executables` classes in `agent-tool.json`, and check them with
`bun run agents:check`. Do not edit managed skills or generated rules locally.
`scripts/checks/check-agent-skills-in-sync.mjs` keeps skills present in both
`.agents/skills` and `.claude/skills` identical through the pre-commit hook.

Keep README focused on purpose, setup, and normal usage. Maintain reusable upgrade
procedures and active constraints in
[dependency maintenance](docs/dependency-maintenance.md), with operational
runbooks in [deployment operations](docs/deployment.md). Update or remove obsolete
guidance. Put each run's version inventory, audit findings, validation, and preview
evidence in its PR; do not append upgrade journals to README or maintenance docs.

Primary checks in this repo:

- `bun run lint:md`
- `bun run flags:check`
- `bun run compile`
- `bun run unit`
- `bun run ci-headless`
- `bun run agents:check`

Pre-commit hook entrypoint:

- `pre-commit run --all-files`

## Output capture

Run Bun tests through `bun run agent-tool bun test --log [-- args...]`, and
other finite, noisy commands, such as installs, builds, linters, package
scripts, and Git commands that run hooks, through
`bun run agent:run --label <name> -- <command> [args...]`. Each keeps complete
output in a private log, preserves the exit status, and prints a compact
receipt, with a bounded excerpt of the log on failure. Read more with
`bun run agent:logs <log-path>`, raising `--tail-lines` or `--max-bytes` as
needed, or with a targeted search of the log. A zero exit does not rule out
warnings: inspect required warnings, timings, and artifacts before accepting a
check. Run reviews, version preparation, audits, infrastructure previews, and
run-group checks directly so their results stay visible, and run interactive
tools and servers directly too. Never narrow a suite or silence warnings to
reduce output.

For example, run
`bun run agent-tool bun test --log -- --timeout 60000 packages/backend/src`
for one package's unit tests, `bun run agent:run --label unit -- bun run unit`
for the whole unit suite, or
`bun run agent:run --label hooks -- pre-commit run --all-files`.
`bun run check` is an agent-tool run group that records its pre-commit, flag,
unit, and browser steps itself, so run it directly. Inspect complete deployment
preview evidence before publication.

## Disk space

Never stop, wait, or ask because the disk is low or full. Before each heavy
build or test suite, and whenever a command fails with `No space left on
device`, run `bun run agent-tool space --ensure 20 --apply` and continue. It
removes only regenerable caches and build output, so it needs no approval,
whatever a saved memory about deleting says; give subagents the same rule. When
it is not enough, follow the `space-cleanup` skill.

## Shipping and Production Verification

Use the shared `$ship-pr` skill. Run Markdown lint, compilation, unit tests,
format/lint, and pre-commit checks before shipping; run browser tests locally
when application or browser behavior changes. CI runs the full browser suite.
`main` does not require an up-to-date branch: integrate the base with a normal
merge only when GitHub reports a conflict, and never force-push.

Keep `@a2f0/skyline` on its latest npm release while shipping. Before the first
review, run `bun run skyline:update` on the feature branch. When it moves the
pin, commit `packages/frontend/package.json` and `bun.lock` as
`chore(deps): update @a2f0/skyline to <version>`, run browser tests locally,
include that commit in the reviewed HEAD, and mention the update in the PR
description. A release published after the first review waits for the next
shipped PR. `bun run skyline:check` reports whether the pin is current without
changing it; CI does not run it, so an upstream release never fails a build.
The Home skyline renders with the frontend's `three` through
`@a2f0/skyline/three`, so keep `three` within the skyline's `three` peer range
when updating either; the staging browser tests fail if the viewer loads its
own copy.

Review with an independent agent from a different model/provider than the one
that wrote the change (Antigravity CLI `agy`, Claude Code, Codex, or OpenCode),
reporting any fallback.
Require a complete non-blocking verdict on the final commit. Validate, commit, and re-review repairs until findings are addressed.
Report the reviewer, fallback, verdict, repair count, and reviewed commit.

Handle review comments on the PR with the reply rules above. Use the shared
exact-head squash helper; invoke `node_modules/.bin/agent-tool pr merge` directly
when passing an empty subject because `bun run` drops empty arguments. Per
`agent-tool.json`, it requires `code-quality` from `Github Actions` on the
reviewed head. A base that moved during CI needs no integration. Every push to
`main` runs `code-quality` again, and both deploy jobs need it, so a break from
combined merges fails before it deploys; the next `$ship-pr` run starts from
`agent-tool repo base-health` and repairs it.

After merging to `main`, wait for `.github/workflows/main.yml` to deploy
that merge commit successfully. Smoke-test Home and Company at phone and desktop
sizes, and verify navigation, routes, and the Home skyline match the committed
feature flag matrix for each deployed environment. Check the production
storefront API returns JSON. Mobile browser checks should emulate viewport and
touch input, including narrow portrait, landscape, and viewport height changes.
Verify branch identities and merge ancestry before deleting shipped branches.

## State machines

Make implicit state machines explicit when you write or change code: one closed
state type (a discriminated union, enum, or sealed type) carrying each state's
data, typed events, and one pure transition function, with effects run on
entering a state and async work tagged so only the current request can finish.
Follow the `explicit-state-machines` skill for what to convert, what to leave
alone, and how to prove behavior did not change; `agent-tool state-machines`
lists leads. Reviews flag new implicit machines.

In this repository the tag is `status`. Frontend machines are pure modules
beside their components in `packages/frontend/src/store/` (`checkoutFlow.ts`,
`storefrontAvailability.ts`) with `node:test` table tests; components drive
them with `useReducer`. Order and alert status in `packages/backend` is closed
by D1 `CHECK` constraints, and every write is a compare-and-set
`UPDATE ... WHERE status IN (...)`; keep new writers in that form.

## Markdown Linting

Markdown lint is enforced in CI and hooks:

- Script: `bun run lint:md`
- Tool: `markdownlint-cli2`
- Config: `.markdownlint-cli2.jsonc`

## Issue Handling

Do not create GitHub issues unless the user explicitly requests it.

## Development and operations guides

Follow [development](docs/development.md) for setup, hook installation, architecture,
and script locations. Use the pinned Bun on PATH in agent shells; do not run
`mise trust`. Keep public package command names stable when moving helpers.
[Feature flags](docs/feature-flags.md) owns rollout configuration and independent
flag coverage. [Deployment operations](docs/deployment.md) owns environments,
analytics, provisioning, and guarded publication. Keep procedures in these guides
and policy here.
