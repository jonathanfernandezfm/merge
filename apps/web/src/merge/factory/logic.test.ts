import type { WorkTaskInsight } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildRail,
  deriveAttentionFlags,
  factoryCardWorkItem,
  formatDuration,
  formatExpiry,
  resolveFactoryCardLayout,
  stageActions,
  timelineWindow,
} from "./logic";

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
    expect(flags.map((f) => f.text)).toEqual(["blocked", "Which API?"]);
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

describe("timelineWindow", () => {
  const rail = buildRail({
    stage: "review",
    state: "running",
    stageStartedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  it("centers the current stage and counts the hidden ones", () => {
    const view = timelineWindow(rail, false);
    expect(view.items.map((item) => item.stage)).toEqual([
      "verify",
      "draft-pr",
      "review",
      "publish",
      "por",
    ]);
    expect([view.hiddenBefore, view.hiddenAfter]).toEqual([5, 0]);
  });
  it("keeps a full window at the start and shows everything when expanded", () => {
    const early = buildRail({
      stage: "intake",
      state: "running",
      stageStartedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(timelineWindow(early, false)).toMatchObject({ hiddenBefore: 0, hiddenAfter: 5 });
    expect(timelineWindow(rail, true)).toMatchObject({ hiddenBefore: 0, hiddenAfter: 0 });
  });
});

describe("stageActions", () => {
  const at = (stage: "review" | "por", patch: Partial<WorkTaskInsight> = {}) =>
    stageActions(
      insight({
        factory: {
          stage,
          state: "running",
          stageStartedAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        ...patch,
      }),
    ).primary.map((action) => action.id);
  it("offers review actions in review, publish only on a draft PR", () => {
    expect(at("review")).toEqual(["rerun-review"]);
    expect(at("review", { pullRequest: { ...pr, isDraft: true, unresolvedComments: 1 } })).toEqual([
      "address-comments",
      "rerun-review",
      "publish",
    ]);
  });
  it("builds a POR late in the run, or extends the one that exists", () => {
    expect(at("por")).toEqual(["build-por"]);
    expect(
      at("por", {
        environments: { reviewStack: null, por: { tenant: "t", url: "u", expiresAt: null } },
      }),
    ).toEqual(["extend-por"]);
  });
  it("keeps every other action in the menu", () => {
    const { primary, more } = stageActions(insight());
    expect(primary).toEqual([]);
    expect(more).toHaveLength(5);
  });
});

describe("formatExpiry", () => {
  const now = Date.parse("2026-12-07T12:00:00.000Z");
  it("counts the days left", () => {
    expect(formatExpiry(null, now)).toBe("No expiry");
    expect(formatExpiry("2026-12-10", now)).toBe("3 days left");
    expect(formatExpiry("2026-12-08T06:00:00.000Z", now)).toBe("1 day left");
    expect(formatExpiry("2026-12-01", now)).toBe("Expired");
  });
});

describe("resolveFactoryCardLayout", () => {
  it("sits under the details card while both fit", () => {
    expect(
      resolveFactoryCardLayout({ containerHeight: 800, placementY: 12, detailsBottom: 300 }),
    ).toEqual({ kind: "show", top: 308, maxHeight: 480 });
  });
  it("hides the details card first when the space below it runs out", () => {
    expect(
      resolveFactoryCardLayout({ containerHeight: 450, placementY: 12, detailsBottom: 300 }),
    ).toEqual({ kind: "hide-details" });
  });
  it("takes the details card's place, then closes when even that is too short", () => {
    expect(
      resolveFactoryCardLayout({ containerHeight: 450, placementY: 12, detailsBottom: null }),
    ).toEqual({ kind: "show", top: 12, maxHeight: 426 });
    expect(
      resolveFactoryCardLayout({ containerHeight: 200, placementY: 12, detailsBottom: null }),
    ).toEqual({ kind: "close" });
  });
  it("waits for the canvas to be measured", () => {
    expect(
      resolveFactoryCardLayout({ containerHeight: 0, placementY: 12, detailsBottom: null }),
    ).toEqual({ kind: "wait" });
  });
});
