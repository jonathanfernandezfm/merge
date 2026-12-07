import type { WorkTaskInsight } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildRail, deriveAttentionFlags, factoryCardWorkItem, formatDuration } from "./logic";

const workItem = {
  id: 1,
  title: "t",
  type: "PBI",
  state: "Active",
  sprint: null,
  url: null,
  source: "linked",
} as const;
const pr = {
  number: 1,
  review: "none",
  checks: "none",
  mergeConflicts: false,
  unresolvedComments: 0,
  syncedAt: "2026-01-01T00:00:00.000Z",
} as const;
const insight = (patch: Partial<WorkTaskInsight> = {}): WorkTaskInsight =>
  ({ taskId: "t", workItem, pullRequest: null, ...patch }) as WorkTaskInsight;
const ids = (i: WorkTaskInsight) => deriveAttentionFlags(i).map((f) => f.id);

describe("factoryCardWorkItem", () => {
  it("is unavailable without a work item or insight", () => {
    expect(factoryCardWorkItem(undefined)).toBeNull();
    expect(factoryCardWorkItem(insight({ workItem: null }))).toBeNull();
    expect(factoryCardWorkItem(insight())).toBe(workItem);
  });
});

describe("deriveAttentionFlags", () => {
  it("is empty with nothing wrong", () => {
    expect(ids(insight({ pullRequest: pr }))).toEqual([]);
  });
  it("flags unresolved comments", () => {
    expect(ids(insight({ pullRequest: { ...pr, unresolvedComments: 2 } }))).toEqual(["unresolved"]);
  });
  it("flags changes requested unless feedback was addressed", () => {
    const p = { ...pr, review: "changes-requested" } as const;
    expect(ids(insight({ pullRequest: p }))).toEqual(["changes-requested"]);
    expect(ids(insight({ pullRequest: { ...p, feedbackAddressed: true } }))).toEqual([]);
  });
  it("flags out-of-scope threads, failing checks and conflicts", () => {
    expect(
      ids(
        insight({
          pullRequest: { ...pr, outOfScopeComments: 1, checks: "failing", mergeConflicts: true },
        }),
      ),
    ).toEqual(["out-of-scope", "checks-failing", "merge-conflicts"]);
  });
  it("lists a stopped factory with its note, then factory flags", () => {
    const factory = {
      stage: "review",
      state: "stopped",
      note: "blocked",
      flags: [{ kind: "question", message: "Which API?" }],
      stageStartedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as const;
    const flags = deriveAttentionFlags(insight({ factory }));
    expect(flags.map((f) => f.text)).toEqual(["Factory stopped: blocked", "Which API?"]);
  });
});

describe("buildRail", () => {
  it("is empty without a report", () => {
    expect(buildRail(undefined)).toEqual([]);
  });
  it("marks done, current and upcoming, with review rounds", () => {
    const rail = buildRail({
      stage: "review",
      state: "running",
      maxReviewRounds: 3,
      rounds: [{ round: 1, blocking: 0, recommended: 0, nit: 0, fixed: 0, rejected: 0 }],
      stageStartedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(rail.find((r) => r.stage === "verify")?.state).toBe("done");
    expect(rail.find((r) => r.stage === "review")).toMatchObject({
      state: "current",
      label: "Review 1/3",
    });
    expect(rail.find((r) => r.stage === "por")?.state).toBe("upcoming");
  });
  it("marks every stage done when finished", () => {
    const rail = buildRail({
      stage: "done",
      state: "done",
      stageStartedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(rail.every((r) => r.state === "done")).toBe(true);
  });
});

describe("formatDuration", () => {
  const from = "2026-01-01T00:00:00.000Z";
  const at = (ms: number) => Date.parse(from) + ms;
  it("formats minutes, hours and days", () => {
    expect(formatDuration(from, at(30_000))).toBe("<1m");
    expect(formatDuration(from, at(5 * 60_000))).toBe("5m");
    expect(formatDuration(from, at(125 * 60_000))).toBe("2h 5m");
    expect(formatDuration(from, at(26 * 3_600_000))).toBe("1d 2h");
  });
});
