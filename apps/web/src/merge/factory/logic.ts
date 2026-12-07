import {
  FACTORY_STAGES,
  type FactoryStage,
  type WorkTaskInsight,
  type WorkTaskWorkItem,
} from "@t3tools/contracts";

export type AttentionTone = "warning" | "destructive";
export interface AttentionFlag {
  readonly id: string;
  readonly text: string;
  readonly tone: AttentionTone;
}

export type RailItemState = "done" | "current" | "upcoming";
export interface RailItem {
  readonly stage: FactoryStage;
  readonly label: string;
  readonly state: RailItemState;
}

const DEFAULT_MAX_REVIEW_ROUNDS = 3;

const STAGE_LABEL: Record<FactoryStage, string> = {
  intake: "Intake",
  scope: "Scope",
  plan: "Plan",
  setup: "Setup",
  implement: "Implement",
  verify: "Verify",
  "draft-pr": "Draft PR",
  review: "Review",
  publish: "Publish",
  por: "POR",
  done: "Done",
};

export function factoryCardWorkItem(
  insight: WorkTaskInsight | null | undefined,
): WorkTaskWorkItem | null {
  return insight?.workItem ?? null;
}

export function deriveAttentionFlags(insight: WorkTaskInsight): AttentionFlag[] {
  const flags: AttentionFlag[] = [];
  const { factory, pullRequest } = insight;
  if (factory?.state === "stopped") {
    flags.push({
      id: "stopped",
      text: factory.note ?? "Stopped, waiting for you",
      tone: "destructive",
    });
  }
  factory?.flags?.forEach((flag, index) =>
    flags.push({ id: `factory-${index}`, text: flag.message, tone: "warning" }),
  );
  if (pullRequest) {
    if (pullRequest.unresolvedComments > 0) {
      flags.push({
        id: "unresolved",
        text: `${pullRequest.unresolvedComments} unresolved PR comment${pullRequest.unresolvedComments === 1 ? "" : "s"}`,
        tone: "warning",
      });
    }
    if (pullRequest.review === "changes-requested" && pullRequest.feedbackAddressed !== true) {
      flags.push({ id: "changes-requested", text: "Changes requested", tone: "warning" });
    }
    if ((pullRequest.outOfScopeComments ?? 0) > 0) {
      flags.push({
        id: "out-of-scope",
        text: `${pullRequest.outOfScopeComments} out-of-scope thread${pullRequest.outOfScopeComments === 1 ? "" : "s"} to close`,
        tone: "warning",
      });
    }
    if (pullRequest.checks === "failing") {
      flags.push({ id: "checks-failing", text: "Checks failing", tone: "destructive" });
    }
    if (pullRequest.mergeConflicts) {
      flags.push({ id: "merge-conflicts", text: "Merge conflicts", tone: "destructive" });
    }
  }
  return flags;
}

export function buildRail(factory: WorkTaskInsight["factory"]): RailItem[] {
  if (!factory) return [];
  const currentIndex = FACTORY_STAGES.indexOf(factory.stage);
  const max = factory.maxReviewRounds ?? DEFAULT_MAX_REVIEW_ROUNDS;
  return FACTORY_STAGES.filter((stage) => stage !== "done").map((stage) => {
    const index = FACTORY_STAGES.indexOf(stage);
    const state: RailItemState =
      factory.stage === "done" || index < currentIndex
        ? "done"
        : index === currentIndex
          ? "current"
          : "upcoming";
    const label =
      stage === "review" && state === "current"
        ? `Review ${factory.rounds?.length ?? 0}/${max}`
        : STAGE_LABEL[stage];
    return { stage, label, state };
  });
}

export function formatDuration(fromIso: string, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(fromIso)) / 60_000));
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export interface FactoryAction {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

const FACTORY_ACTIONS: readonly FactoryAction[] = [
  {
    id: "address-comments",
    label: "Address PR comments",
    prompt: "Address the unresolved comments on the pull request.",
  },
  {
    id: "rerun-review",
    label: "Re-run review",
    prompt: "Run another review round on the pull request.",
  },
  {
    id: "publish",
    label: "Publish",
    prompt: "Publish the pull request: mark it ready for review.",
  },
  { id: "build-por", label: "Build POR", prompt: "Build a POR environment for this work item." },
  {
    id: "extend-por",
    label: "Extend POR",
    prompt: "Extend the lifetime of the POR environment for this work item.",
  },
];

export interface TimelineWindow {
  readonly items: readonly RailItem[];
  readonly hiddenBefore: number;
  readonly hiddenAfter: number;
}

/** The current stage with `radius` stages on each side; a finished run ends the window. */
export function timelineWindow(
  rail: readonly RailItem[],
  expanded: boolean,
  radius = 2,
): TimelineWindow {
  if (expanded) return { items: rail, hiddenBefore: 0, hiddenAfter: 0 };
  const current = rail.findIndex((item) => item.state === "current");
  const center = current === -1 ? rail.length - 1 : current;
  const start = Math.max(0, Math.min(center - radius, rail.length - 1 - 2 * radius));
  const end = Math.min(rail.length, start + 2 * radius + 1);
  return {
    items: rail.slice(start, end),
    hiddenBefore: start,
    hiddenAfter: rail.length - end,
  };
}

const LATE_STAGES: ReadonlySet<FactoryStage> = new Set(["publish", "por", "done"]);

/** The actions that make sense now; the rest stay one menu away. */
export function stageActions(insight: WorkTaskInsight): {
  readonly primary: readonly FactoryAction[];
  readonly more: readonly FactoryAction[];
} {
  const stage = insight.factory?.stage;
  const pr = insight.pullRequest;
  const por = insight.environments?.por ?? null;
  const ids = new Set<string>();
  const feedbackOpen =
    (pr?.unresolvedComments ?? 0) > 0 ||
    (pr?.review === "changes-requested" && pr.feedbackAddressed !== true);
  if (feedbackOpen) ids.add("address-comments");
  if (stage === "review" || stage === "publish") ids.add("rerun-review");
  if (pr?.isDraft === true && (stage === "review" || stage === "publish")) ids.add("publish");
  if (stage !== undefined && LATE_STAGES.has(stage))
    ids.add(por === null ? "build-por" : "extend-por");
  return {
    primary: FACTORY_ACTIONS.filter((action) => ids.has(action.id)),
    more: FACTORY_ACTIONS.filter((action) => !ids.has(action.id)),
  };
}

export function formatExpiry(expiresAt: string | null, nowMs: number): string {
  if (expiresAt === null) return "No expiry";
  const days = Math.ceil((Date.parse(expiresAt) - nowMs) / 86_400_000);
  if (Number.isNaN(days)) return "No expiry";
  if (days <= 0) return "Expired";
  return days === 1 ? "1 day left" : `${days} days left`;
}

const CARD_GAP = 8;
const CARD_BOTTOM_MARGIN = 12;
/** Below this the card shows little more than its header and one step. */
const MIN_FACTORY_CARD_HEIGHT = 200;

export type FactoryCardLayout =
  | { readonly kind: "show"; readonly top: number; readonly maxHeight: number }
  | { readonly kind: "hide-details" }
  | { readonly kind: "close" }
  | { readonly kind: "wait" };

/** Under the details card when both fit, alone in its place when only one does, else closed. */
export function resolveFactoryCardLayout(input: {
  readonly containerHeight: number;
  readonly placementY: number;
  readonly detailsBottom: number | null;
}): FactoryCardLayout {
  if (input.containerHeight <= 0) return { kind: "wait" };
  const room = (top: number) => input.containerHeight - top - CARD_BOTTOM_MARGIN;
  if (input.detailsBottom !== null) {
    const top = input.detailsBottom + CARD_GAP;
    return room(top) >= MIN_FACTORY_CARD_HEIGHT
      ? { kind: "show", top, maxHeight: room(top) }
      : { kind: "hide-details" };
  }
  return room(input.placementY) >= MIN_FACTORY_CARD_HEIGHT
    ? { kind: "show", top: input.placementY, maxHeight: room(input.placementY) }
    : { kind: "close" };
}
