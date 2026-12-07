import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { SidebarSectionTitle } from "./SidebarSectionTitle";
import { SidebarFolderThreads } from "./folders/SidebarFolders";
import { useMergeUnfiledThreads } from "./folders/state";
import { useSidebarView } from "./navRail/state";
import { SidebarNeedsYou } from "./needsYou/SidebarNeedsYou";
import { useWithoutNeedsYou } from "./needsYou/state";
import { folderThreadMenu } from "./folders/threadMenu";
import { registerMergeThreadMenu } from "./threadMenu";
import { SidebarWorkTasks } from "./workTasks/SidebarWorkTasks";
import { useThreadsOutsideWorkTasks } from "./workTasks/state";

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
  const searching = searchQuery.trim().length > 0;
  const folder =
    view.kind === "folder" ? folderViews.find((entry) => entry.key === view.key) : undefined;
  return (
    <>
      <SidebarNeedsYou searchQuery={searchQuery} scopedProjectKeys={scopedProjectKeys} />
      {workTasksEnabled && (searching || view.kind === "work-tasks") ? (
        <SidebarWorkTasks searchQuery={searchQuery} />
      ) : null}
      {!searching && folder ? <SidebarFolderThreads view={folder} /> : null}
      {searching || view.kind === "threads" ? (
        <div className="shrink-0 px-(--sidebar-content-inset)">
          <SidebarSectionTitle label="Threads" />
        </div>
      ) : null}
    </>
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
