/**
 * What the sidebar list shows, picked from the navigation rail: the Threads list, Work Tasks, or
 * one folder's threads (by its folder view key). Per browser, like the rest of the fork's sidebar.
 */
export type SidebarView =
  | { readonly kind: "threads" }
  | { readonly kind: "work-tasks" }
  | { readonly kind: "folder"; readonly key: string };

const FOLDER_PREFIX = "folder:";

export function parseSidebarView(stored: string): SidebarView {
  if (stored === "work-tasks") return { kind: "work-tasks" };
  if (stored.startsWith(FOLDER_PREFIX) && stored.length > FOLDER_PREFIX.length) {
    return { kind: "folder", key: stored.slice(FOLDER_PREFIX.length) };
  }
  return { kind: "threads" };
}

export function serializeSidebarView(view: SidebarView): string {
  return view.kind === "folder" ? `${FOLDER_PREFIX}${view.key}` : view.kind;
}

/**
 * The rail's chosen view, settled against what exists: Work Tasks fall back to Threads when the
 * user turned them off, and a folder that is gone (deleted, or its server offline) does too.
 */
export function resolveSidebarView(
  view: SidebarView,
  input: { readonly workTasksEnabled: boolean; readonly folderKeys: ReadonlySet<string> | null },
): SidebarView {
  if (view.kind === "work-tasks" && !input.workTasksEnabled) return { kind: "threads" };
  // Folders still loading (null) keep the stored folder, so a reload does not jump to Threads.
  if (view.kind === "folder" && input.folderKeys !== null && !input.folderKeys.has(view.key)) {
    return { kind: "threads" };
  }
  return view;
}

export function sameSidebarView(a: SidebarView, b: SidebarView): boolean {
  return serializeSidebarView(a) === serializeSidebarView(b);
}
