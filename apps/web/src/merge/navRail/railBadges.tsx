import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { AsyncResult } from "effect/reactivity";

import { scheduledTasksListAtom } from "~/components/settings/ScheduledTasksSettings";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { useDelegatedUnderParent } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { environmentThreadShells } from "~/state/threads";
import { useFiledThreadFolders } from "../folders/state";
import type { FolderView } from "../folders/logic";
import { useNeedsYouThreads } from "../needsYou/state";
import { useThreadsOutsideWorkTasks, useWorkTaskItems } from "../workTasks/state";

type DotTone = "accent" | "success" | "warning" | "error";

export type RailBadgeSpec =
  | { readonly kind: "spinner" }
  | { readonly kind: "count"; readonly count: number }
  | { readonly kind: "dot"; readonly tone: DotTone };

const DOT_CLASS: Record<DotTone, string> = {
  accent: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
};

// The rail button clips overflow, so every badge must sit fully inside its 32px box.
const RING = "ring-2 ring-sidebar";

export function RailBadge({ badge }: { badge: RailBadgeSpec }) {
  if (badge.kind === "spinner") {
    return (
      <span
        aria-hidden
        className="pointer-events-none absolute top-px right-px flex size-3 items-center justify-center rounded-full bg-sidebar text-info-foreground"
      >
        <Spinner size="xs" />
      </span>
    );
  }
  if (badge.kind === "count") {
    return (
      <span
        aria-hidden
        className="pointer-events-none absolute top-0.5 right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 font-semibold text-3xs text-primary-foreground leading-none"
      >
        {badge.count > 9 ? "9+" : badge.count}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-0.5 right-0.5 size-2 rounded-full",
        DOT_CLASS[badge.tone],
        RING,
      )}
    />
  );
}

const shellKey = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function isRunning(thread: EnvironmentThreadShell): boolean {
  const status = resolveThreadListStatus(thread);
  return status === "working" || status === "preparing";
}

const TONE_RANK: Record<DotTone, number> = { accent: 0, success: 0, warning: 1, error: 2 };

function needsYouTone(thread: EnvironmentThreadShell): DotTone {
  const status = resolveThreadListStatus(thread);
  if (status === "failed" || status === "limited") return "error";
  if (status === "input" || status === "approval" || status === "request") return "warning";
  return "accent";
}

function useAutomationsBadge(): RailBadgeSpec | null {
  const { environments } = useEnvironments();
  const connectedIds = environments.flatMap((environment) =>
    environment.connection.phase === "connected" && environment.serverConfig !== null
      ? [environment.environmentId]
      : [],
  );
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  let running = false;
  for (const query of queries) {
    for (const task of AsyncResult.getOrElse(query, () => null)?.tasks ?? []) {
      if (!task.enabled) continue;
      if (task.lastRunStatus === "failed") return { kind: "dot", tone: "error" };
      if (task.lastRunStatus === "running") running = true;
    }
  }
  return running ? { kind: "spinner" } : null;
}

function useWorkTasksBadge(enabled: boolean): RailBadgeSpec | null {
  const items = useWorkTaskItems(enabled);
  if (items.some((item) => item.section === "attention")) return { kind: "dot", tone: "warning" };
  if (items.some((item) => item.section === "working" && item.status !== "idle"))
    return { kind: "spinner" };
  if (items.some((item) => item.unseen)) return { kind: "dot", tone: "success" };
  return null;
}

/** Badge per rail entry; failed outranks needs-you, which outranks running, which outranks new. */
export function useRailBadges(
  folderViews: ReadonlyArray<FolderView>,
  workTasksEnabled: boolean,
): {
  readonly workTasks: RailBadgeSpec | null;
  readonly threads: RailBadgeSpec | null;
  readonly automations: RailBadgeSpec | null;
  readonly folders: ReadonlyMap<string, RailBadgeSpec>;
} {
  const needsYou = useNeedsYouThreads();
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const outsideWorkTasks = useThreadsOutsideWorkTasks(
    filterVisibleThreadListThreads(shells, { delegatedUnderParent: useDelegatedUnderParent() }),
  );
  const filed = useFiledThreadFolders();

  const folderTones = new Map<string, DotTone>();
  for (const thread of needsYou) {
    const folderKey = filed.get(shellKey(thread));
    if (folderKey === undefined) continue;
    const tone = needsYouTone(thread);
    const current = folderTones.get(folderKey);
    if (current === undefined || TONE_RANK[tone] > TONE_RANK[current]) {
      folderTones.set(folderKey, tone);
    }
  }
  const folders = new Map<string, RailBadgeSpec>();
  for (const view of folderViews) {
    const tone = folderTones.get(view.key);
    if (tone !== undefined) folders.set(view.key, { kind: "dot", tone });
    else if (view.threads.some(isRunning)) folders.set(view.key, { kind: "spinner" });
  }

  return {
    workTasks: useWorkTasksBadge(workTasksEnabled),
    threads:
      needsYou.length > 0
        ? { kind: "count", count: needsYou.length }
        : outsideWorkTasks.some(isRunning)
          ? { kind: "spinner" }
          : null,
    automations: useAutomationsBadge(),
    folders,
  };
}
