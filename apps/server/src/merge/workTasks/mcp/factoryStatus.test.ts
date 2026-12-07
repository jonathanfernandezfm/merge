import { describe, expect, it } from "@effect/vitest";

import { nextFactoryStatus } from "./factoryStatus.ts";

describe("nextFactoryStatus", () => {
  const first = nextFactoryStatus(undefined, { stage: "review", state: "running" }, "T1");

  it("starts the stage clock on a new stage", () => {
    expect(first).toEqual({
      stage: "review",
      state: "running",
      stageStartedAt: "T1",
      updatedAt: "T1",
    });
    expect(
      nextFactoryStatus(first, { stage: "publish", state: "running" }, "T2").stageStartedAt,
    ).toBe("T2");
  });

  it("keeps the stage clock and replaces the rest on the same stage", () => {
    const next = nextFactoryStatus(first, { stage: "review", state: "stopped", flags: [] }, "T2");
    expect(next).toEqual({
      stage: "review",
      state: "stopped",
      flags: [],
      stageStartedAt: "T1",
      updatedAt: "T2",
    });
  });
});
