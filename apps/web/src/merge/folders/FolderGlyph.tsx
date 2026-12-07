import { FolderIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { FOLDER_COLOR_PRESENTATION, type FolderColor } from "./colors";

/** A folder in its chosen color; the default one takes the surrounding icon color. */
export function FolderGlyph({ color, className }: { color: FolderColor; className?: string }) {
  return (
    <FolderIcon
      aria-hidden
      className={cn("shrink-0", FOLDER_COLOR_PRESENTATION[color].iconClassName, className)}
    />
  );
}
