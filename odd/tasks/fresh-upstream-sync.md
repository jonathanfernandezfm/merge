Objective: rebuild Merge on top of the latest upstream T3 Code instead of rebasing, porting only the Merge features still wanted, each kept in its own fork-owned component.
Branch: `sync/fresh-upstream-2026-12-07` (from `upstream/main` 16236561c9), worktree `/Users/jonathanfm/IdeaProjects/merge-fresh-sync`. Delivery: ask-on-risk. Runner: `vp test` per package, `node --test 'fork/**/*.test.ts'`.

## Specs

- S1 Fresh base: "start fresh from ... the latest version of T3 ... a branch on merge now that resets basically everything to the T3 latest version", then port features "not in JIT but cherry-picking the features that we use in merge and adapting them to the new code, to the new code structure that T3 has". Port by copying `*/src/merge/` and re-adding seams, not by replaying old commits.
- S2 Navigation: no full copy of the navigation (decided 2026-12-07). "I want to keep the navigation as it is now in merge." Upstream `Sidebar.tsx` keeps upstream code plus as few seams as possible; Merge sections render from a fork-owned component.
- S3 Sidebar order: "we have needs you work task threads and then folders". Folders is "a collapsible" section "at the bottom so basically on top of the settled and on top of the working threads". Folders keep hiding filed threads from the Threads list (v0.0.10 behaviour).
- S4 Theme: "I want to keep the merge theme colors so those needs to be kept as its own theme."
- S5 Work Tasks: "The work task and all the three thread linking that we do now needs to be kept and I would like to as everything keep it as a separate component as possible."
- S6 Status: "All the statuses of the work task, all the notifications, the needs you section, everything should be kept as it is now in Merge".
- S7 Branding: "We can drop any branding or any component name changing that we do for changing the things to merge. Maybe just keep the fab icon if possible, the icon for the application". Assumption: identity that keeps Merge isolated from an installed T3 Code (data dir `~/.merge`, app id, protocol scheme) is not branding and stays, since the user runs T3 Nightly side by side.
- S8 ADO: "We need to keep all the ADO syncing ... the work item stab, the JIT graph also, the PR linking by the ID, everything should be kept and as previously kept in an abstraction of its own component as much as possible."
- S9 Data: Merge's existing `~/.merge` state (threads, tasks, folders, fork links) must open on the new build; worktrees stay in `~/.merge/worktrees`.
- S10 Checks: every CI check passes locally before anything is pushed (see memory merge-verify-before-ci).

## Tasks

- T0 Map every seam in `fork/seams.json` and every `*/src/merge/` dependency onto `upstream/main`; list upstream overlaps. S1-S8. Route: delegated explorer (mapping trigger). Status: in progress.
- T1 Fork scaffolding: `fork/` (seams, check-seams, SYNC.md), drop brand overlay except icons + isolation. S1, S7. Route: inline. Status: todo.
- T2 Server: copy `apps/server/src/merge`, contracts, shared, ADO package `src/merge`; re-add server seams; typecheck. S5, S6, S8, S9. Route: tbd after T0. Status: todo.
- T3 Web: copy `apps/web/src/merge`; routes, right panel, thread menu, command palette, settings, terminals seams. S5, S6, S8. Route: tbd. Status: todo.
- T4 Sidebar: one seam, Needs you / Work Tasks / Threads / Folders (collapsible). S2, S3. Route: inline. Status: todo.
- T5 Merge theme palette. S4. Route: inline. Status: todo.
- T6 Port uncommitted `main` WIP (WorkTaskInsights, pullRequestFacts, workTaskStatus) once committed on `main`. S5, S6. Status: blocked on user commit.
- T7 Workflows/CI seams. S10. Status: todo.
- T8 Full local checks + real-data migration test on a `VACUUM INTO` copy. S9, S10. Status: todo.

## Log

- L1 (2026-12-07, user): "Hey, so I have been now doing a migration for the merge data to T3 to test it on the latest Nightly. And we would like now to proceed with the following. I would like to start fresh from an idly, from the latest version of T3. Let's create another fork or actually a branch on merge now that resets basically everything to the T3 latest version and then I would like to start cherry-picking not in JIT but cherry-picking the features that we use in merge and adapting them to the new code, to the new code structure that T3 has. [...] 1. [...] keep it as a separate component 2. I want to keep the merge theme colors so those needs to be kept as its own theme. 3. I want to keep the folders and but the thing is that I want the folders to be moved somewhere that is not so like right there in the middle [...] 4. The work task and all the three thread linking that we do now needs to be kept [...] 5. All the statuses of the work task, all the notifications, the needs you section, everything should be kept as it is now in Merge 6. We can drop any branding [...] Maybe just keep the fab icon [...] 7. We need to keep all the ADO syncing [...] the work item stab, the JIT graph also, the PR linking by the ID [...]"
- L2 (2026-12-07): upstream changed sidebar files +5443/-2796 since the last merge-base (d412871f27), so a full navigation copy was rejected by the user: "Okay, let's drop the full navigation copy [...] I want to keep the navigation as it is now in merge."
- L3 (2026-12-07, user): "Let's keep it as a collapsible and let's put it at the bottom so basically on top of the settled and on top of the working threads so we have needs you work task threads and then folders. That decision is taken, so please go ahead and start with the sync"
- L4: branch created locally, upstream tracking unset so a push cannot reach `upstream`. `main` in thimphu has uncommitted Work Task changes (T6).
