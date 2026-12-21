# Syncing Merge with upstream T3 Code

Merge is upstream T3 Code plus two things:

1. **Fork code** in `fork/` and `*/src/merge/` (including `packages/source-control-azure-devops/src/merge/`; the rest of that package is upstream's).
2. **Seams**: small edits to upstream files, each marked `// merge-seam: <id>` (`{/* merge-seam: <id> */}` in JSX, `# merge-seam: <id>` in YAML, `<!-- merge-seam: <id> -->` in Markdown) and listed in `fork/seams.json`.

There is no brand overlay: product name, app id and URL scheme are upstream's. Only the data location is isolated (see Data home).

## Run a sync

With Node 26, `vp` on `PATH`, a clean tree and an `upstream` remote (`https://github.com/pingdotgg/t3code`):

1. `git fetch upstream`, then branch from `upstream/main`, copy the fork code over (`fork/`, `*/src/merge/`), and re-add each seam where upstream's code now has the same hook. Or, when the delta since the last sync is small, rebase the fork's main onto `upstream/main` and resolve conflicts keeping the seam markers.
2. Run `node fork/check-seams.ts` and fix every `missing seam` (see below).
3. Re-delete upstream workflows the fork does not use (see Workflows).
4. Verify:
   - `node --test 'fork/**/*.test.ts'`
   - `node fork/check-seams.ts`: every seam marker present, and `T3_CODE_BASELINE_VERSION` (`apps/server/src/merge/t3Baseline.ts`) equal to the `apps/server/package.json` version at `git merge-base HEAD upstream/main`. It compares against the merge-base, not live `upstream/main`.
   - the budget json: `cd apps/server && vp test run src/provider/AgentContextBudget.test.ts`.
   - the repo-wide checks AGENTS.md requires (`vp run fmt`, `vp run lint`, `vp run typecheck`, `vp run test`).
5. Real-data migration test (below).

## Data home

Seam `data-home`: Merge keeps its data in `~/.merge` and its Electron profile in `merge-v2` (`merge-dev` in development), so a Merge build never touches T3's `~/.t3` or its profile. Re-check these paths after every sync: upstream changes to `DesktopStatePaths`, `DesktopUserData`, `os-jank`, `cli/browser`, `DesktopWslEnvironment` or the dev runner can silently point Merge back at `~/.t3`.

## Real-data migration test

Never open the live database read-write, and never start a server on a copy of `~/.merge`: running servers on copies set off the user's antivirus. Run the migration code only.

1. Back up: `sqlite3 "file:<live>/userdata/state.sqlite?mode=ro" "VACUUM INTO '<backup>/state.sqlite'"`.
2. Copy the backup to a scratch directory and run the migrations on that copy with the migration code alone (a script or test that opens the copy and runs `Migrations`, no server).
3. Compare row counts and per-table hashes of the copy before and after: every thread, task, folder and fork link survives, `merge_fork_migrations` is populated and `effect_sql_migrations` holds only upstream rows.
4. Delete the scratch copy.

## Workflows

CI and release run from the fork on GitHub-hosted runners, but only on manual dispatch: `ci.yml` and `release.yml` have no push, PR or tag triggers, and releases are cut locally with `fork/release-local.ts` (see `docs/operations/03_release.md`). Keep the manual-only `on:` blocks when upstream edits them. Kept: `ci.yml`, `release.yml`, `release-desktop.yml`, `windows-tests.yml`, `pr-size.yml`, `issue-labels.yml`. Edited kept files carry `# merge-seam:` markers (`ci-hosted`, `ci-fork-checks`, `ci-test-parallelism`, `ci-test-parallelism-limit`, `release-fork`, `release-test-parallelism`, `release-test-parallelism-limit`, `release-desktop-fork`, `windows-tests-fork`, `knip-fork`, `release-smoke-fork`). Releases publish to GitHub `jonathanfernandezfm/merge` with `GITHUB_TOKEN` and keep upstream's release names, and never read Clerk, relay, Blacksmith or `pingdotgg` secrets, so release builds cannot bake in hosted T3 services. After a sync, run `grep -rniE 'clerk|relay_|blacksmith|pingdotgg' .github/workflows`; only comments and the `upstream/main` fetch URL in `ci.yml` should match.

Deleted upstream workflows (a deleted file cannot hold a marker): re-delete on sync if upstream re-adds or changes them.

`agent-context-budget.yml`, `deploy-relay.yml`, `desktop-macos-preview.yml`, `desktop-macos-preview-publish.yml`, `issue-vouch.yml`, `mobile-android-apk.yml`, `mobile-dev-client.yml`, `mobile-eas-preview.yml`, `mobile-eas-preview-build.yml`, `mobile-eas-production.yml`, `mobile-eas-production-build.yml`, `mobile-fingerprint-check.yml`, `mobile-fingerprint-label.yml`, `mobile-nitro-cd.yml`, `mobile-showcase-screenshots.yml`, `pr-limits.yml`, `pr-vouch.yml`, `publish-aur.yml`, `relay-preview.yml`, `relay-preview-cleanup.yml`, `stale-needs-more-info.yml`, `thread-transfer-report.yml`, `web-preview.yml`.

All mobile EAS and store workflows are gone: `apps/mobile/app.config.ts` hardcodes upstream's Expo owner and project id (`pingdotgg`), and the fork has no brand overlay to swap them, so those workflows cannot run with the fork's own config.

Also deleted: `.github/actions/setup-apt-mirrors/`, `eas-local-build/`, `record-build-tag/`, `build-nitro-android/` (drop any `uses:` of them, and Blacksmith runners or `useblacksmith/stickydisk` steps, from kept workflows) and the scripts only the deleted workflows used (`pr-limits.cjs`, `relay-state-output.test.cjs`, `stage-preview-bundle.py`, `stage-preview-bundle.test.py`, `thread-transfer-report.cjs`, `thread-transfer-report.test.cjs`, `vercel-deployment-output.test.cjs`, `asc-next-build-number.mjs` and its test, `mirror-play-apk.cjs`, `mobile-ios-preview-record.cjs`, `mobile-preview-comment.cjs`, `set-mobile-version.cjs`, `workflow-credentials.test.cjs`). `release.yml` also drops the `relay_public_config`, `publish_cli`, `publish_aur`, `build_web`, `deploy_web`, `build_marketing` and `deploy_marketing` jobs, the Play APK mirror, the `nitro_android` job and its APK download step, the nightly `schedule`, and mints no release app token (`finalize` pushes the version bump with `GITHUB_TOKEN`). It keeps upstream's `announce_discord` job (its steps are read by `scripts/notify-discord-release.test.ts`), gated on the repository variable `DISCORD_RELEASE_ANNOUNCEMENTS == 'true'`. When upstream edits those regions, keep the fork's version.

## When something breaks

- **`missing seam <id> in <file>`**: upstream moved or rewrote the code around that seam. Re-add the call and its marker where the same hook now lives, or update the entry in `fork/seams.json` if the file moved.
- **Conflict in `apps/server/src/provider/agentContextBudget.json`** (seam `context-budget`, `"check": "measured"`, so it has no marker): take upstream's file, run `cd apps/server && vp test run src/provider/AgentContextBudget.test.ts`, and commit the measured values the failure reports. The fork's MCP tools add to `mcpToolListJsonBytes`.
- **Generated mobile themes** (`apps/mobile/generated-uniwind-theme-names.json`, `generated-uniwind-themes.css`, seam `mobile-merge-theme`, measured): take upstream's files and run `vp run --filter @t3tools/mobile generate`, since the shared palettes include the Merge theme.
- **App icon** (seam `app-icon`, measured): keep Merge's files from the previous fork commit unless upstream changed the icon's size or format.
- **New upstream lint rules fail on fork code**: fork tests under `*/src/merge/**` are exempt from `t3code/no-mock-soup-in-tests`, and `fork/**` scripts from the Effect-only Node rules (seam `lint-fork` in `vite.config.ts`). Fix other fork lint errors in the fork code itself.
- **WS RPC handlers**: upstream splits `ws.ts` handlers into several RPC groups; the fork's `merge.*` methods land in `RemainingWsRpcGroup`, so seam `rpc-group-handlers` spreads `mergeRpcHandlers` there.
- **`T3_CODE_BASELINE_VERSION is X but upstream at the merge-base is Y`**: the provider-manifest baseline in `apps/server/src/merge/t3Baseline.ts` must track upstream's `apps/server/package.json` version at the merge-base. Set it to Y after the sync (`node fork/check-seams.ts` checks it whenever an `upstream/main` ref exists).

## Tests

```sh
node --test 'fork/**/*.test.ts'
```
