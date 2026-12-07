import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type ContextMenuItem } from "@t3tools/contracts";

import { readLocalApi } from "~/localApi";
import { readEnvironmentScope } from "~/state/session";
import {
  FOLDER_COLOR_PRESENTATION,
  FOLDER_COLORS,
  folderColorSwatch,
  isFolderColor,
  type FolderColor,
} from "./colors";
import { confirmDeleteFolder, openRenameFolderDialog } from "./FolderDialogs";
import type { EnvironmentFolder } from "./logic";

type FolderMenuItemId = "rename" | "change-color" | "delete" | `color:${FolderColor}`;

export function folderContextMenuItems(input: {
  readonly color: FolderColor;
  readonly canOperate: boolean;
}): ReadonlyArray<ContextMenuItem<FolderMenuItemId>> {
  const disabled = !input.canOperate;
  return [
    { id: "rename", label: "Rename folder", icon: "pencil", disabled },
    {
      id: "change-color",
      label: "Change color",
      ...withSwatch(input.color, false),
      children: FOLDER_COLORS.map((color) => ({
        id: `color:${color}` as const,
        label: FOLDER_COLOR_PRESENTATION[color].label,
        ...withSwatch(color, color === input.color),
      })),
    },
    {
      id: "delete",
      label: "Delete folder",
      icon: "trash",
      destructive: true,
      disabled,
      separatorBefore: true,
    },
  ];
}

function withSwatch(color: FolderColor, selected: boolean): { iconImage?: string } {
  const iconImage = folderColorSwatch(color, selected);
  return iconImage === undefined ? {} : { iconImage };
}

/** The folder's right-click menu: rename, recolor, delete. */
export async function openFolderContextMenu(input: {
  readonly folder: EnvironmentFolder;
  readonly color: FolderColor;
  readonly position: { readonly x: number; readonly y: number };
  readonly onColor: (color: FolderColor) => void;
}): Promise<void> {
  const api = readLocalApi();
  if (!api) return;
  const items = folderContextMenuItems({
    color: input.color,
    canOperate: readEnvironmentScope(input.folder.environmentId, AuthOrchestrationOperateScope),
  });
  const clicked = await settlePromise(() => api.contextMenu.show(items, input.position));
  if (clicked._tag === "Failure" || clicked.value === null) return;
  const id = clicked.value;
  if (id === "rename") openRenameFolderDialog(input.folder);
  else if (id === "delete") await confirmDeleteFolder(input.folder);
  else if (id.startsWith("color:")) {
    const color = id.slice("color:".length);
    if (isFolderColor(color)) input.onColor(color);
  }
}
