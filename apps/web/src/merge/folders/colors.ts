import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export const FOLDER_COLORS = [
  "default",
  "blue",
  "green",
  "yellow",
  "orange",
  "red",
  "purple",
  "pink",
] as const;
export type FolderColor = (typeof FOLDER_COLORS)[number];

interface FolderColorPresentation {
  readonly label: string;
  /** Swatch fill for the context menu, which draws images rather than classes. */
  readonly hex: string;
  /** Stroke and a faint fill for the folder glyph; literal so Tailwind sees every class. */
  readonly iconClassName: string;
}

export const FOLDER_COLOR_PRESENTATION: Record<FolderColor, FolderColorPresentation> = {
  default: { label: "Default", hex: "#a1a1aa", iconClassName: "" },
  blue: { label: "Blue", hex: "#3b82f6", iconClassName: "text-blue-500 fill-blue-500/15" },
  green: {
    label: "Green",
    hex: "#22c55e",
    iconClassName: "text-emerald-500 fill-emerald-500/15",
  },
  yellow: { label: "Yellow", hex: "#eab308", iconClassName: "text-yellow-500 fill-yellow-500/15" },
  orange: { label: "Orange", hex: "#f97316", iconClassName: "text-orange-500 fill-orange-500/15" },
  red: { label: "Red", hex: "#ef4444", iconClassName: "text-red-500 fill-red-500/15" },
  purple: { label: "Purple", hex: "#a855f7", iconClassName: "text-violet-500 fill-violet-500/15" },
  pink: { label: "Pink", hex: "#ec4899", iconClassName: "text-pink-500 fill-pink-500/15" },
};

export function isFolderColor(value: string): value is FolderColor {
  return (FOLDER_COLORS as ReadonlyArray<string>).includes(value);
}

// shortcut: folders sync through the server but their colors are per browser, like the
// sidebar's open state; move this onto the folder row if colors should follow the user.
const FOLDER_COLORS_KEY = "merge:folders:colors";
const FolderColorsSchema = Schema.Record(Schema.String, Schema.Literals(FOLDER_COLORS));
const NO_COLORS: Record<string, FolderColor> = {};

/** Folder colors by folder view key; a folder without one is `default`. */
export function useFolderColors() {
  const [colors, setColors] = useLocalStorage(FOLDER_COLORS_KEY, NO_COLORS, FolderColorsSchema);
  const setFolderColor = (key: string, color: FolderColor) =>
    setColors((value) => {
      if (color !== "default") return { ...value, [key]: color };
      const rest = { ...value };
      delete rest[key];
      return rest;
    });
  return {
    colorOf: (key: string): FolderColor => colors[key] ?? "default",
    setFolderColor,
  };
}

const swatches = new Map<string, string | undefined>();

/** A round swatch as a PNG data URL for context menus; undefined where canvas is missing. */
export function folderColorSwatch(color: FolderColor, selected: boolean): string | undefined {
  const cacheKey = `${color}:${selected}`;
  if (swatches.has(cacheKey)) return swatches.get(cacheKey);
  let url: string | undefined;
  try {
    const canvas = document.createElement("canvas");
    const size = 32;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context !== null) {
      const { hex } = FOLDER_COLOR_PRESENTATION[color];
      context.fillStyle = hex;
      context.beginPath();
      context.arc(size / 2, size / 2, selected ? 9 : 11, 0, Math.PI * 2);
      context.fill();
      if (selected) {
        context.strokeStyle = hex;
        context.lineWidth = 2.5;
        context.beginPath();
        context.arc(size / 2, size / 2, 14, 0, Math.PI * 2);
        context.stroke();
      }
      url = canvas.toDataURL("image/png");
    }
  } catch {
    url = undefined;
  }
  swatches.set(cacheKey, url);
  return url;
}
