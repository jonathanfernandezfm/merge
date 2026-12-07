import type {
  PullRequestActivity,
  PullRequestActor,
  PullRequestCheck,
  PullRequestDetail,
  PullRequestSummary,
  WorkTaskPullRequestFacts,
} from "@t3tools/contracts";

type Threads = Pick<PullRequestActivity, "reviewThreads" | "overviewThreads"> &
  Partial<Pick<PullRequestActivity, "comments">>;

/** Only required, non-placeholder checks count: optional failures never block the PR. */
export const rollupChecks = (
  checks: ReadonlyArray<PullRequestCheck>,
): WorkTaskPullRequestFacts["checks"] => {
  const required = checks.filter((c) => c.required === true && c.placeholder !== true);
  if (required.some((c) => c.status === "failure")) return "failing";
  // action-required waits on a person, so it is not passing yet.
  if (required.some((c) => c.status === "pending" || c.status === "action-required"))
    return "pending";
  return required.length > 0 ? "passing" : "none";
};

const allThreads = (activity: Threads) => [
  ...activity.reviewThreads,
  ...(activity.overviewThreads ?? []),
];

/** A reviewer's word: anyone but the PR author and bots. Unknown author: everyone counts. */
const byReviewer = (author: PullRequestActor | null, prAuthor: string | null) =>
  author?.isBot !== true && (prAuthor === null || author?.login !== prAuthor);

/**
 * Unresolved threads still waiting on the author. One the author answered last ("fixed in …")
 * waits on the reviewer to resolve it. Threads carry no system flag, so any other counts.
 */
export const countUnresolvedThreads = (activity: Threads, prAuthor: string | null = null): number =>
  allThreads(activity).filter(
    (t) => !t.isResolved && byReviewer(t.comments.at(-1)?.author ?? null, prAuthor),
  ).length;

const OUT_OF_SCOPE = /^\s*(⚪\s*)?out of scope:/i;

/** Open threads the factory marked `⚪ Out of scope:`; only a human closes them. */
export const countOutOfScopeThreads = (activity: Threads): number =>
  allThreads(activity).filter((t) => !t.isResolved && OUT_OF_SCOPE.test(t.comments[0]?.body ?? ""))
    .length;

/**
 * Whether a changes-requested vote is stale: every thread is resolved, or the head commit is
 * newer than the reviewers' last comment. Votes carry no time, so that comment stands in for it;
 * a vote with no comment at all stays standing.
 */
export const feedbackAddressed = (
  activity: Threads,
  prAuthor: string | null,
  headCommittedAt: string | null,
): boolean => {
  const threads = allThreads(activity);
  if (threads.length > 0 && threads.every((t) => t.isResolved)) return true;
  if (headCommittedAt === null) return false;
  const reviewerAt = [...threads.flatMap((t) => t.comments), ...(activity.comments ?? [])]
    .filter((c) => byReviewer(c.author, prAuthor))
    .reduce((latest, c) => Math.max(latest, Date.parse(c.createdAt)), -Infinity);
  return reviewerAt !== -Infinity && Date.parse(headCommittedAt) > reviewerAt;
};

/** Detail carries no review decision; the summary does (on Azure DevOps via the fork's provider). */
export const pullRequestFacts = (
  detail: PullRequestDetail,
  summary: Pick<PullRequestSummary, "reviewDecision">,
  activity: Threads,
  syncedAt: string,
  headCommittedAt: string | null = null,
): WorkTaskPullRequestFacts => {
  const prAuthor = detail.author?.login ?? null;
  return {
    number: detail.number,
    review:
      summary.reviewDecision === "review-required" ? "pending" : (summary.reviewDecision ?? "none"),
    checks: rollupChecks(detail.checks),
    mergeConflicts: detail.mergeability === "conflicting",
    unresolvedComments: countUnresolvedThreads(activity, prAuthor),
    feedbackAddressed: feedbackAddressed(activity, prAuthor, headCommittedAt),
    outOfScopeComments: countOutOfScopeThreads(activity),
    isDraft: detail.isDraft,
    syncedAt,
  };
};
