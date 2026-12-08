import { describe, expect, it } from "vite-plus/test";

import { parseSidebarView, resolveSidebarView, serializeSidebarView } from "./view";

describe("sidebar view", () => {
  it("round-trips every view and reads unknown values as Threads", () => {
    for (const view of [
      { kind: "threads" },
      { kind: "work-tasks" },
      { kind: "folder", key: "env-1\u0000parked" },
    ] as const) {
      expect(parseSidebarView(serializeSidebarView(view))).toEqual(view);
    }
    expect(parseSidebarView("garbage")).toEqual({ kind: "threads" });
    expect(parseSidebarView("folder:")).toEqual({ kind: "threads" });
  });

  it("falls back to Threads when the picked list is gone, but waits for folders to load", () => {
    const folder = { kind: "folder", key: "a" } as const;
    expect(
      resolveSidebarView({ kind: "work-tasks" }, { workTasksEnabled: false, folderKeys: null }),
    ).toEqual({ kind: "threads" });
    expect(resolveSidebarView(folder, { workTasksEnabled: true, folderKeys: new Set() })).toEqual({
      kind: "threads",
    });
    expect(resolveSidebarView(folder, { workTasksEnabled: true, folderKeys: null })).toEqual(
      folder,
    );
    expect(
      resolveSidebarView(folder, { workTasksEnabled: true, folderKeys: new Set(["a"]) }),
    ).toEqual(folder);
  });
});
