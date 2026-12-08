import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { environmentThreadShells } from "~/state/threads";
import { useMergeUnfiledThreads } from "../folders/state";
import { useActiveWorkTaskKey } from "../workTasks/SidebarWorkTasks";
import { useWorkTaskTab } from "../workTasks/SidebarWorkTaskItems";
import { useWorkTaskItems } from "../workTasks/state";
import { useSidebarView } from "./state";

const NO_SHELL_ATOM = Atom.make(null).pipe(Atom.withLabel("merge-nav-rail-no-shell"));

/**
 * Opening a thread or Work Task by any route (back, a link, a lane card) brings the rail to the
 * list that holds it, and the Work Tasks tab to the one it lives in. It follows only when the
 * route or the task's tab changes, so picking another view by hand sticks.
 */
export function useFollowActiveRoute(scopedProjectKeys: ReadonlySet<string> | null) {
  const { setView, workTasksEnabled } = useSidebarView(scopedProjectKeys);
  const [, setTab] = useWorkTaskTab();
  const params = useParams({
    strict: false,
    select: (value) => ({
      environmentId: value.environmentId as EnvironmentId | undefined,
      threadId: "threadId" in value ? (value.threadId as ThreadId | undefined) : undefined,
    }),
  });
  const activeKey = useActiveWorkTaskKey();
  const section = useWorkTaskItems(workTasksEnabled).find((item) =>
    item.members.some((member) => member.view.key === activeKey),
  )?.section;
  const shell = useAtomValue(
    params.environmentId === undefined || params.threadId === undefined
      ? NO_SHELL_ATOM
      : environmentThreadShells.quietThreadShellAtom(
          scopeThreadRef(params.environmentId, params.threadId),
        ),
  );
  const unfiled = useMergeUnfiledThreads(shell === null ? [] : [shell]).length > 0;

  const kind =
    activeKey !== null
      ? workTasksEnabled
        ? "work-tasks"
        : null
      : params.threadId !== undefined && unfiled
        ? "threads"
        : null;
  const routeId = activeKey ?? params.threadId;
  const follow = useStableCallback(setView);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the rail in step with the router location, which back/forward change outside any handler of ours
  useEffect(() => {
    if (kind !== null && routeId !== undefined) follow({ kind });
  }, [kind, routeId, follow]);

  const tab = section === undefined || section === "attention" ? null : section;
  const followTab = useStableCallback(setTab);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the tab in step with the open task's section, which changes when its status does
  useEffect(() => {
    if (tab !== null && activeKey !== null) followTab(tab);
  }, [tab, activeKey, followTab]);
}
