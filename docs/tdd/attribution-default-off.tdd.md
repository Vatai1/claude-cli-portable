# TDD Evidence: Claude attribution disabled by default

**Date:** 2026-12-14
**Branch:** connect-command
**Source:** user request (no plan file) — "make attribution disabled by default in the code"

## User journey

As a user of this portable build, I want commits and PRs to carry no Claude
co-authored-by attribution unless I explicitly opt in, so that attribution
does not depend on whatever `~/.claude/settings.json` happens to contain
(e.g. a flag written by a third-party installer).

## Behavior change

`getAttributionTexts()` and `getEnhancedPRAttribution()` in
`source/utils/attribution.ts` now return empty attribution unless:

- `settings.attribution.commit` / `settings.attribution.pr` is set (verbatim,
  sibling fields stay disabled), or
- deprecated `settings.includeCoAuthoredBy` is explicitly `true`.

Previously the default (unset flag) produced the trailer
`Co-Authored-By: <model> <noreply@anthropic.com>` and the PR byline.

## RED → GREEN

Command: `bun test utils/attribution.test.ts` (in `source/`)

- **RED** (before the fix, after fixing test-env auth placeholder):
  `2 pass / 4 fail` — failures showed the default-on trailer/byline being
  returned where empty strings were expected.
- **GREEN** (after the fix): `6 pass / 0 fail`, 12 expect() calls.

## Test specification

| # | What is guaranteed | Test | Result |
|---|--------------------|------|--------|
| 1 | No settings → empty commit and PR attribution | `attribution.test.ts` returns empty… | PASS |
| 2 | Unrelated settings with `includeCoAuthoredBy` unset → empty attribution | `attribution.test.ts` …unset | PASS |
| 3 | `includeCoAuthoredBy: false` → still empty (regression guard) | `attribution.test.ts` …false | PASS |
| 4 | `includeCoAuthoredBy: true` → default `Co-Authored-By: Claude … <noreply@anthropic.com>` trailer | `attribution.test.ts` opts in… | PASS |
| 5 | Custom `attribution.commit` verbatim; unset `pr` stays disabled | `attribution.test.ts` custom commit | PASS |
| 6 | Custom `attribution.pr` verbatim; unset `commit` stays disabled | `attribution.test.ts` custom pr | PASS |

Tests isolate from the developer's real config via `CLAUDE_CONFIG_DIR`
(temp dir) and a placeholder `ANTHROPIC_API_KEY` (model resolution goes
through the auth layer, which throws in `NODE_ENV=test` without any
credentials; no network is involved).

## Coverage and known gaps

No coverage tooling is configured in this repo (bun test only). The PR-side
enhanced attribution path (`getEnhancedPRAttribution`) shares the opt-in
check with the commit path but is not directly unit-tested; its early-return
logic was changed identically (`includeCoAuthoredBy !== true`).

## Merge evidence

- RED checkpoint: test file added, validated failing (2/4 pass/fail).
- GREEN checkpoint: implementation in `source/utils/attribution.ts` +
  schema descriptions in `source/utils/settings/types.ts`, validated 6/6.
