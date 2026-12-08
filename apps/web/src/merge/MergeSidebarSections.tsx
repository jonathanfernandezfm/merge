import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { Button } from "~/components/ui/button";

import { SidebarSectionTitle } from "./SidebarSectionTitle";
import { SidebarFolderThreads } from "./folders/SidebarFolders";
import { useMergeUnfiledThreads } from "./folders/state";
import { useSidebarView } from "./navRail/state";
import { useFollowActiveRoute } from "./navRail/useFollowActiveRoute";
import { SidebarNeedsYou } from "./needsYou/SidebarNeedsYou";
import { useWithoutNeedsYou } from "./needsYou/state";
import { folderThreadMenu } from "./folders/threadMenu";
import { registerMergeThreadMenu } from "./threadMenu";
import { SidebarWorkTasks } from "./workTasks/SidebarWorkTasks";
import { useThreadsOutsideWorkTasks, useWorkTaskItems } from "./workTasks/state";
import { openNewWorkTaskDialog } from "./workTasks/WorkTaskDialogs";

// The sidebar seam always loads with the chat layout, before any thread menu opens.
registerMergeThreadMenu(folderThreadMenu);

/**
 * Fork sidebar sections, rendered at the `sidebar` seam above the Threads list: Needs you, then
 * whichever list the navigation rail picked. Search shows every match, whatever the view.
 */
export function MergeSidebarSections({
  searchQuery,
  scopedProjectKeys,
}: {
  searchQuery: string;
  /** The sidebar's project scope; null is every project. */
  scopedProjectKeys: ReadonlySet<string> | null;
}) {
  const { view, folderViews, workTasksEnabled } = useSidebarView(scopedProjectKeys);
  useFollowActiveRoute(scopedProjectKeys);
  const searching = searchQuery.trim().length > 0;
  const folder =
    view.kind === "folder" ? folderViews.find((entry) => entry.key === view.key) : undefined;
  return (
    <>
      <SidebarNeedsYou searchQuery={searchQuery} scopedProjectKeys={scopedProjectKeys} />
      {workTasksEnabled && (searching || view.kind === "work-tasks") ? (
        <SidebarWorkTasks searchQuery={searchQuery} />
      ) : null}
      {!searching && view.kind === "work-tasks" ? <NoWorkTasks /> : null}
      {!searching && folder ? <SidebarFolderThreads view={folder} /> : null}
      {searching || view.kind === "threads" ? (
        <div className="shrink-0 px-(--sidebar-content-inset)">
          <SidebarSectionTitle label="Threads" />
        </div>
      ) : null}
    </>
  );
}

/** The Work tasks view's way in when no task exists yet; the list itself renders nothing then. */
function NoWorkTasks() {
  if (useWorkTaskItems().length > 0) return null;
  return (
    <div className="flex shrink-0 flex-col gap-1 px-(--sidebar-content-inset)">
      <SidebarSectionTitle label="Work tasks" />
      <div className="flex flex-col items-start gap-3 px-(--sidebar-row-content-inset) pb-2">
        <p className="text-sm text-sidebar-muted-foreground/80">
          A work task groups the threads, branches and worktrees for one piece of work.
        </p>
        <Button size="sm" variant="outline" onClick={() => openNewWorkTaskDialog()}>
          New work task
        </Button>
      </div>
    </div>
  );
}

/** At the `sidebar` seam: whether the upstream Threads list (or its search results) shows. */
export function useMergeShowsThreadList(
  searchQuery: string,
  scopedProjectKeys: ReadonlySet<string> | null,
): boolean {
  const { view } = useSidebarView(scopedProjectKeys);
  return searchQuery.trim().length > 0 || view.kind === "threads";
}

/**
 * At the `folders` seam: the Threads list leaves filed threads to Folders, task threads to their
 * Work Task, and threads that need you to the Needs you lane until they are opened.
 */
export function useMergeListedThreads<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "id" | "lineage">,
>(threads: ReadonlyArray<T>): ReadonlyArray<T> {
  return useWithoutNeedsYou(useThreadsOutsideWorkTasks(useMergeUnfiledThreads(threads)));
}
