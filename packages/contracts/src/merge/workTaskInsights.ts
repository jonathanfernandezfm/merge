import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt } from "../baseSchemas.ts";
import { WorkTaskEnvironments, WorkTaskFactoryStatus } from "./factoryStatus.ts";
import { WorkTaskId } from "./workTasks.ts";

/** The ADO work item a task is for, from its links or else its branch name. */
export const WorkTaskWorkItem = Schema.Struct({
  id: PositiveInt,
  title: Schema.String,
  type: Schema.String,
  state: Schema.String,
  sprint: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  source: Schema.Literals(["linked", "branch-name"]),
});
export type WorkTaskWorkItem = typeof WorkTaskWorkItem.Type;

/** Review facts the thread PR snapshot lacks, cached per open PR. */
export const WorkTaskPullRequestFacts = Schema.Struct({
  number: PositiveInt,
  review: Schema.Literals(["approved", "changes-requested", "pending", "none"]),
  checks: Schema.Literals(["passing", "failing", "pending", "none"]),
  mergeConflicts: Schema.Boolean,
  /** Open threads whose last word is not the PR author's: the ones waiting on the author. */
  unresolvedComments: NonNegativeInt,
  /**
   * The ball is back with the reviewers: every thread is resolved, or the head commit is newer
   * than their last comment. A standing changes-requested vote is then stale. Absent reads false.
   */
  feedbackAddressed: Schema.optional(Schema.Boolean),
  /** Open `⚪ Out of scope` threads the factory left for a human to close. */
  outOfScopeComments: Schema.optional(NonNegativeInt),
  isDraft: Schema.optional(Schema.Boolean),
  syncedAt: IsoDateTime,
});
export type WorkTaskPullRequestFacts = typeof WorkTaskPullRequestFacts.Type;

export const WorkTaskInsight = Schema.Struct({
  taskId: WorkTaskId,
  workItem: Schema.NullOr(WorkTaskWorkItem),
  pullRequest: Schema.NullOr(WorkTaskPullRequestFacts),
  /** The software factory's last report; absent when it never reported for this task. */
  factory: Schema.optional(Schema.NullOr(WorkTaskFactoryStatus)),
  environments: Schema.optional(WorkTaskEnvironments),
});
export type WorkTaskInsight = typeof WorkTaskInsight.Type;

export const WorkTaskInsightsSnapshot = Schema.Struct({
  insights: Schema.Array(WorkTaskInsight),
});
export type WorkTaskInsightsSnapshot = typeof WorkTaskInsightsSnapshot.Type;
