import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt } from "../baseSchemas.ts";

/** The ESM Pro software factory stages, in run order. */
export const FACTORY_STAGES = [
  "intake",
  "scope",
  "plan",
  "setup",
  "implement",
  "verify",
  "draft-pr",
  "review",
  "publish",
  "por",
  "done",
] as const;
export const FactoryStage = Schema.Literals(FACTORY_STAGES);
export type FactoryStage = typeof FactoryStage.Type;

export const FactoryRunState = Schema.Literals(["running", "stopped", "done"]);
export type FactoryRunState = typeof FactoryRunState.Type;

/** One review round: severities found and what the factory did with them. */
export const FactoryReviewRound = Schema.Struct({
  round: PositiveInt,
  blocking: NonNegativeInt,
  recommended: NonNegativeInt,
  nit: NonNegativeInt,
  fixed: NonNegativeInt,
  rejected: NonNegativeInt,
});
export type FactoryReviewRound = typeof FactoryReviewRound.Type;

/** Something the factory raised that needs a human: its stop rules and gates. */
export const FactoryFlag = Schema.Struct({
  kind: Schema.Literals([
    "question",
    "build-failing",
    "blocking-findings",
    "out-of-scope",
    "stack-limit",
    "por-failed",
    "other",
  ]),
  message: Schema.String.check(Schema.isMaxLength(500)),
});
export type FactoryFlag = typeof FactoryFlag.Type;

/** What the factory reports at a stage transition. Each report replaces the previous one. */
export const FactoryStatusReport = Schema.Struct({
  stage: FactoryStage,
  state: FactoryRunState,
  maxReviewRounds: Schema.optional(PositiveInt),
  rounds: Schema.optional(Schema.Array(FactoryReviewRound).check(Schema.isMaxLength(10))),
  flags: Schema.optional(Schema.Array(FactoryFlag).check(Schema.isMaxLength(20))),
  note: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
});
export type FactoryStatusReport = typeof FactoryStatusReport.Type;

export const WorkTaskFactoryStatus = Schema.Struct({
  ...FactoryStatusReport.fields,
  /** When the factory entered `stage`; kept across reports of the same stage. */
  stageStartedAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type WorkTaskFactoryStatus = typeof WorkTaskFactoryStatus.Type;

/** Review environments of the task's work item, read from the factory's local state. */
export const WorkTaskEnvironments = Schema.Struct({
  reviewStack: Schema.NullOr(
    Schema.Struct({ name: Schema.String, url: Schema.String, built: Schema.Boolean }),
  ),
  por: Schema.NullOr(
    Schema.Struct({
      tenant: Schema.String,
      url: Schema.String,
      expiresAt: Schema.NullOr(Schema.String),
    }),
  ),
});
export type WorkTaskEnvironments = typeof WorkTaskEnvironments.Type;
