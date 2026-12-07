import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type {
  PullRequestComment,
  PullRequestReviewDecision,
  PullRequestReviewThread,
} from "@t3tools/contracts";
import { decodeAzureDevOpsReviewDecision } from "@t3tools/contracts";
import { decodeJsonResult } from "@t3tools/shared/schemaJson";

const trimmed = (value: string | null | undefined) => {
  const text = value?.trim() ?? "";
  return text.length > 0 ? text : null;
};

const NullableString = Schema.optional(Schema.NullOr(Schema.String));

/** The contracts rule as a Result, for the detail read. */
export function decodeReviewDecisionJson(
  raw: string,
): Result.Result<PullRequestReviewDecision | null, unknown> {
  const decision = decodeAzureDevOpsReviewDecision(raw);
  return decision === undefined ? Result.fail("Unreadable reviewers.") : Result.succeed(decision);
}

const RawFilePositionSchema = Schema.optional(
  Schema.NullOr(Schema.Struct({ line: Schema.optional(Schema.NullOr(Schema.Number)) })),
);

/** Only what upstream's comment decoder drops: where a thread sits and whether it is resolved. */
const RawThreadSchema = Schema.Struct({
  id: Schema.Int,
  isDeleted: Schema.optional(Schema.NullOr(Schema.Boolean)),
  /** `active` and `pending` are open; `fixed`, `closed`, `byDesign` and `wontFix` resolve it. */
  status: NullableString,
  threadContext: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        filePath: NullableString,
        /** `leftFileStart` is set instead on a removed line. */
        rightFileStart: RawFilePositionSchema,
        leftFileStart: RawFilePositionSchema,
      }),
    ),
  ),
});

const decodeThreadPage = decodeJsonResult(Schema.Struct({ value: Schema.Array(Schema.Unknown) }));
const decodeThreadEntry = Schema.decodeUnknownExit(RawThreadSchema);

/** A thread with no status, or `unknown`, reads as open. */
const OPEN_THREAD_STATUSES = new Set(["active", "pending", "unknown"]);

const toLine = (value: number | null | undefined) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

/**
 * The file-pinned threads of a `pullRequestThreads` answer. `comments` is upstream's decode of the
 * same answer, whose ids are `<thread>:<comment>`, so both agree on which remarks count.
 */
export function decodeReviewThreadsJson(
  raw: string,
  comments: ReadonlyArray<PullRequestComment>,
): Result.Result<ReadonlyArray<PullRequestReviewThread>, unknown> {
  const decoded = decodeThreadPage(raw);
  if (!Result.isSuccess(decoded)) return Result.fail(decoded.failure);
  const commentsByThread = Map.groupBy(comments, (comment) => comment.id.split(":")[0]);
  const threads: PullRequestReviewThread[] = [];
  for (const entry of decoded.success.value) {
    const decodedThread = decodeThreadEntry(entry);
    if (Exit.isFailure(decodedThread)) continue;
    const thread = decodedThread.value;
    if (thread.isDeleted === true) continue;
    // The diff addresses files without the slash Azure leads its paths with.
    const path = trimmed(thread.threadContext?.filePath)?.replace(/^\/+/, "") ?? null;
    const threadComments = commentsByThread.get(String(thread.id)) ?? [];
    if (!path || threadComments.length === 0) continue;
    const rightLine = toLine(thread.threadContext?.rightFileStart?.line);
    const leftLine = toLine(thread.threadContext?.leftFileStart?.line);
    const side = rightLine === null && leftLine !== null ? "left" : "right";
    const status = thread.status?.trim().toLowerCase() ?? "";
    threads.push({
      id: String(thread.id),
      path,
      line: side === "left" ? leftLine : rightLine,
      side,
      isResolved: status.length > 0 && !OPEN_THREAD_STATUSES.has(status),
      // Azure moves a thread along with later pushes rather than marking it outdated.
      isOutdated: false,
      comments: threadComments.map((comment) => ({
        id: comment.id,
        author: comment.author,
        body: comment.body,
        createdAt: comment.createdAt,
        url: comment.url,
      })),
    });
  }
  return Result.succeed(threads);
}
