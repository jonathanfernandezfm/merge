import { EllipsisIcon } from "lucide-react";
import { memo, type MouseEvent } from "react";

import { SidebarHeaderIconButton } from "~/components/sidebar/SidebarThreadHeader";
import { SidebarGroup } from "~/components/ui/sidebar";
import { MergeThreadRow, useMergeThreadRowProps } from "../MergeThreadRow";
import { useFolderColors } from "./colors";
import { openFolderContextMenu } from "./folderMenu";
import { FolderGlyph } from "./FolderGlyph";
import type { FolderView } from "./logic";

/**
 * The sidebar list while a folder is picked in the navigation rail: the folder's threads in the
 * sidebar's project scope, under a header that names it and holds its menu.
 */
export const SidebarFolderThreads = memo(function SidebarFolderThreads({
  view,
}: {
  view: FolderView;
}) {
  const rowProps = useMergeThreadRowProps();
  const { colorOf, setFolderColor } = useFolderColors();
  const color = colorOf(view.key);
  const openMenu = (position: { x: number; y: number }) =>
    openFolderContextMenu({
      folder: view.folder,
      color,
      position,
      onColor: (next) => setFolderColor(view.key, next),
    });

  return (
    <SidebarGroup className="shrink-0">
      <div
        className="group/section-title flex h-9 items-center gap-2 border-t border-sidebar-border/70 ps-(--sidebar-row-content-inset)"
        onContextMenu={(event: MouseEvent) => {
          event.preventDefault();
          void openMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        <span className="flex text-sidebar-muted-foreground">
          <FolderGlyph color={color} className="size-4" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/75">
          {view.folder.title}
        </h2>
        <span className="shrink-0 text-xs tabular-nums text-sidebar-muted-foreground">
          {view.threads.length}
        </span>
        <SidebarHeaderIconButton
          label="Folder actions"
          onClick={(event: MouseEvent<HTMLButtonElement>) => {
            const rect = event.currentTarget.getBoundingClientRect();
            void openMenu({ x: rect.left, y: rect.bottom + 4 });
          }}
        >
          <EllipsisIcon />
        </SidebarHeaderIconButton>
      </div>
      {view.threads.length === 0 ? (
        <p className="px-(--sidebar-row-content-inset) py-2 text-sm text-sidebar-muted-foreground/80">
          No threads here yet. Use Move to folder in a thread&apos;s menu to file it.
        </p>
      ) : (
        <ul className="flex flex-col gap-px pb-2">
          {view.threads.map((thread) => (
            <MergeThreadRow key={thread.id} thread={thread} {...rowProps(thread)} />
          ))}
        </ul>
      )}
    </SidebarGroup>
  );
});
