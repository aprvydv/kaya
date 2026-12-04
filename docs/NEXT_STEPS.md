# Next steps (paused December 2026)

KAYA is on hold. This page records where things stand so work can pick up cleanly.

## State at pause

- **`main` is green**: on Linux, Windows and macOS, CI runs Rust fmt/clippy/tests, UI typecheck/lint/tests/build, Playwright browser smoke tests, and npm/RustSec/licence audits.
- **WAV parsing** is hardened and identical in Rust and the browser, with a shared corpus of 183 cases and mutation fuzzing (#13, `docs/WAV_PARSING.md`).
- **Repository settings**:
  - `main` is protected: PRs only, all 9 CI checks required, 0 approvals so a solo maintainer can merge, no force-push or deletion.
  - Dependency graph is on.
- **Dependabot** runs monthly and only proposes low-risk updates: npm minor/patch, Cargo patch, Actions minor/patch. See `.github/dependabot.yml`.

## Resume checklist

1. `git pull`, then `cd apps/desktop && npm ci && npm test && npm run e2e`, and `cargo test --workspace --locked` from the root, to confirm the toolchain still works.
2. Remove the `ignore` blocks in `.github/dependabot.yml` to see major upgrades again.
3. Pick up the open issues below.

## Open work, in suggested order

| Issue | What | Notes |
|---|---|---|
| #17 | UI correctness and scalability edge cases | Also make `react-hooks/set-state-in-effect` an error in `apps/desktop/eslint.config.js`. It currently warns about state resets in `SignalExplorer` and `StegoLab`. |
| #15 | Secret-data handling and no network egress | The Playwright smoke test already fails on any non-local request. Extend it, and review how payload text is kept in memory. |
| #14 | Unify Rust and browser engines (Tauri) | Biggest item. Write a design note first. The shared WAV corpus is the safety net for the switch. |
| #3 | Non-destructive processing history | Depends on #14. |

## Major dependency upgrades deferred at pause

When CI first ran Dependabot's major-version PRs, these all failed. Each needs code changes:

| Upgrade | CI result then |
|---|---|
| `sha2` 0.10 → 0.11 (Rust) | 6/9 checks passed |
| TypeScript 5.9 → 7.0 | 5/9 |
| `@eslint/js` 9 → 10 | 5/9 |
| ESLint 9 → 10 | 8/9 |
| `@vitejs/plugin-react` 5 → 6 | did not finish |

Upgrade them one at a time on their own branches. ESLint and `@eslint/js` should move together.

## Housekeeping

Every remote branch other than `main` has been merged, either directly or squash-merged with identical contents, so all of them can be deleted.
