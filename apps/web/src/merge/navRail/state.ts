import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useFolderEnvironments, useFolderViews } from "../folders/state";
import { useWorkTasksInSidebar } from "../workTasks/settings";
import {
  parseSidebarView,
  resolveSidebarView,
  serializeSidebarView,
  type SidebarView,
} from "./view";

const VIEW_KEY = "merge:sidebar:view";

/** The navigation rail's view, settled against the folders and settings that exist now. */
export function useSidebarView(scopedProjectKeys: ReadonlySet<string> | null) {
  const [stored, setStored] = useLocalStorage(VIEW_KEY, "threads", Schema.String);
  const [workTasksEnabled] = useWorkTasksInSidebar();
  const folderViews = useFolderViews(scopedProjectKeys);
  const foldersLoaded = useFolderEnvironments().length > 0;
  const view = resolveSidebarView(parseSidebarView(stored), {
    workTasksEnabled,
    folderKeys: foldersLoaded ? new Set(folderViews.map((folder) => folder.key)) : null,
  });
  return {
    view,
    folderViews,
    workTasksEnabled,
    setView: (next: SidebarView) => setStored(serializeSidebarView(next)),
  };
}
