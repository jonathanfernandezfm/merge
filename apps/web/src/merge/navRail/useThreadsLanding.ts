import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";

import { resolveThreadLastVisitedAt } from "~/components/Sidebar.logic";
import { useDelegatedUnderParent } from "~/state/entities";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { useMergeUnfiledThreads } from "../folders/state";
import { useWithoutNeedsYou } from "../needsYou/state";
import { useThreadsOutsideWorkTasks } from "../workTasks/state";

/**
 * The thread the main workspace opens when the rail switches from Work Tasks to Threads: the
 * one opened most recently among those the Threads list shows, else the one with the latest
 * activity. Null when that list is empty.
 */
export function useThreadsLanding(
  scopedProjectKeys: ReadonlySet<string> | null,
): EnvironmentThreadShell | null {
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const visible = filterVisibleThreadListThreads(shells, {
    delegatedUnderParent: useDelegatedUnderParent(),
  });
  const listed = useWithoutNeedsYou(useThreadsOutsideWorkTasks(useMergeUnfiledThreads(visible)));
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);

  let best: EnvironmentThreadShell | null = null;
  let bestVisit = "";
  let bestActivity = "";
  for (const thread of listed) {
    if (
      scopedProjectKeys !== null &&
      !scopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`)
    ) {
      continue;
    }
    const visit =
      resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localVisits[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
      ) ?? "";
    const activity = thread.latestUserMessageAt ?? thread.updatedAt;
    if (visit > bestVisit || (visit === bestVisit && activity > bestActivity)) {
      best = thread;
      bestVisit = visit;
      bestActivity = activity;
    }
  }
  return best;
}
