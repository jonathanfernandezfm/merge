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
      text: factory.note ? `Factory stopped: ${factory.note}` : "Factory stopped",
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

export const FACTORY_ACTIONS: readonly FactoryAction[] = [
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
