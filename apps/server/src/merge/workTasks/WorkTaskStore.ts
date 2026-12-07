import {
  ThreadId,
  WorkTask,
  WorkTaskFactoryStatus,
  WorkTaskId,
  WorkTaskLegacyPullRequest,
  WorkTaskLink,
  WorkTaskOperationError,
  WorkTaskThreadOrigin,
  WorkTaskWorkspace,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { setMergeWorkTaskThreadIds } from "./linkedThreadIds.ts";

/** `projection_tasks` as v0.0.10 wrote it; `auto_handle_ci_failures` is unused. */
const WorkTaskDbRow = Schema.Struct({
  ...WorkTask.fields,
  workspace: Schema.fromJsonString(WorkTaskWorkspace),
  legacyPullRequest: Schema.NullOr(Schema.fromJsonString(WorkTaskLegacyPullRequest)),
  autoHandleReviewFeedback: Schema.BooleanFromBit,
});

const WorkTaskLinkDbRow = Schema.Struct({
  threadId: ThreadId,
  taskId: WorkTaskId,
  origin: Schema.NullOr(WorkTaskThreadOrigin),
});

/** `workspace` is written only through `updateWorkspace`, which serializes its read-modify-write. */
export type WorkTaskPatch = Partial<
  Pick<
    WorkTask,
    | "title"
    | "titleSource"
    | "description"
    | "autoHandleReviewFeedback"
    | "waitingForUserReason"
    | "mergedAt"
    | "archivedAt"
  >
>;

const failed = (message: string) => (cause: unknown) =>
  new WorkTaskOperationError({ reason: "failed", message, cause });

/**
 * True while a Work Task that is neither archived nor deleted owns the worktree at `worktreePath`.
 * Compares canonical real paths, so `/var` vs `/private/var` or a trailing slash never let
 * cleanup delete an active task's worktree. Takes its services so the `storage-cleanup` seam
 * stays one call.
 */
export const mergeWorkTaskOwnsWorktree = Effect.fn("WorkTaskStore.ownsWorktree")(function* (
  worktreePath: string,
  services: {
    readonly sql: SqlClient.SqlClient;
    readonly fs: FileSystem.FileSystem;
    readonly path: Path.Path;
  },
) {
  const { sql, fs, path } = services;
  const rows = yield* sql<{ readonly path: string }>`
    SELECT json_extract(workspace_json, '$.path') AS "path" FROM projection_tasks
    WHERE archived_at IS NULL AND deleted_at IS NULL
      AND json_extract(workspace_json, '$.path') IS NOT NULL
  `;
  const canonical = (target: string) =>
    fs.realPath(path.resolve(target)).pipe(Effect.orElseSucceed(() => path.resolve(target)));
  const wanted = yield* canonical(worktreePath);
  for (const row of rows) if ((yield* canonical(row.path)) === wanted) return true;
  return false;
});

export class WorkTaskStore extends Context.Service<
  WorkTaskStore,
  {
    /** Every Work Task that is not deleted, archived ones included, oldest first. */
    readonly list: () => Effect.Effect<ReadonlyArray<WorkTask>, WorkTaskOperationError>;
    readonly get: (id: WorkTaskId) => Effect.Effect<WorkTask | null, WorkTaskOperationError>;
    readonly insert: (task: WorkTask) => Effect.Effect<void, WorkTaskOperationError>;
    /**
     * Stamps `updatedAt`. Fails with `not-found` for an unknown id. With `unlessUserTitled` the
     * write is skipped, in the same statement, when the title is one the user typed.
     */
    readonly update: (
      id: WorkTaskId,
      patch: WorkTaskPatch,
      options?: { readonly unlessUserTitled?: boolean },
    ) => Effect.Effect<WorkTask, WorkTaskOperationError>;
    /** Read-modify-write of `workspace_json`, serialized so concurrent writers never drop each other's change. */
    readonly updateWorkspace: (
      id: WorkTaskId,
      change: (workspace: WorkTaskWorkspace) => WorkTaskWorkspace,
    ) => Effect.Effect<WorkTask, WorkTaskOperationError>;
    /** Thread links that belong to a Work Task. */
    readonly links: () => Effect.Effect<ReadonlyArray<WorkTaskLink>, WorkTaskOperationError>;
    readonly link: (
      threadId: ThreadId,
      taskId: WorkTaskId,
      origin: WorkTaskThreadOrigin,
    ) => Effect.Effect<void, WorkTaskOperationError>;
    /** Detaches the thread from its Work Task; its folder link stays. */
    readonly unlink: (threadId: ThreadId) => Effect.Effect<void, WorkTaskOperationError>;
    readonly ownsWorktree: (path: string) => Effect.Effect<boolean, WorkTaskOperationError>;
    /** Reactor marks of every task-linked thread. Writes to them do not emit `changes`. */
    readonly reactorMarks: () => Effect.Effect<
      ReadonlyArray<WorkTaskReactorMark>,
      WorkTaskOperationError
    >;
    readonly setReactorMark: (
      threadId: ThreadId,
      patch: Partial<Omit<WorkTaskReactorMark, "threadId">>,
    ) => Effect.Effect<void, WorkTaskOperationError>;
    /** The factory's last report of each live task that has one. */
    readonly factoryStatuses: () => Effect.Effect<
      ReadonlyMap<WorkTaskId, WorkTaskFactoryStatus>,
      WorkTaskOperationError
    >;
    readonly setFactoryStatus: (
      id: WorkTaskId,
      status: WorkTaskFactoryStatus,
    ) => Effect.Effect<void, WorkTaskOperationError>;
    /** Emits once on subscribe, then after writes (coalesced). */
    readonly changes: Stream.Stream<void>;
  }
>()("t3/merge/workTasks/WorkTaskStore") {}

/** Reactor bookkeeping on a linked thread; never sent to clients. */
export interface WorkTaskReactorMark {
  readonly threadId: ThreadId;
  readonly autoLinkedPrKey: string | null;
  readonly reviewWatch: "on" | "held" | null;
}

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const workspaceLock = yield* Semaphore.make(1);
  const encodeRow = Schema.encodeEffect(WorkTaskDbRow);
  const changed = yield* PubSub.sliding<void>(1);
  const notify = PubSub.publish(changed, undefined).pipe(Effect.asVoid);

  // One bad row is logged and skipped, so it never hides the other tasks.
  const decodeEach =
    <S extends Schema.Decoder<unknown>>(schema: S, what: string) =>
    (rows: ReadonlyArray<unknown>) => {
      const decode = Schema.decodeUnknownEffect(schema);
      return Effect.forEach(rows, (row) =>
        decode(row).pipe(
          Effect.map((value) => [value]),
          Effect.catch((cause) =>
            Effect.logWarning(`Skipping an unreadable ${what} row.`, cause).pipe(Effect.as([])),
          ),
        ),
      ).pipe(Effect.map((decoded) => decoded.flat()));
    };

  const selectRows = ({ id }: { readonly id?: WorkTaskId }) =>
    sql`
      SELECT
        task_id AS "id",
        project_id AS "projectId",
        title,
        title_source AS "titleSource",
        description,
        workspace_json AS "workspace",
        pull_request_json AS "legacyPullRequest",
        auto_handle_review_feedback AS "autoHandleReviewFeedback",
        waiting_for_user_reason AS "waitingForUserReason",
        created_at AS "createdAt",
        updated_at AS "updatedAt",
        merged_at AS "mergedAt",
        archived_at AS "archivedAt",
        deleted_at AS "deletedAt"
      FROM projection_tasks
      WHERE ${sql.and([
        sql`deleted_at IS NULL`,
        ...(id === undefined ? [] : [sql`task_id = ${id}`]),
      ])}
      ORDER BY created_at ASC, task_id ASC
    `.pipe(Effect.flatMap(decodeEach(WorkTaskDbRow, "projection_tasks")));

  const selectLinks = (_: void) =>
    sql`
      SELECT thread_id AS "threadId", task_id AS "taskId", origin
      FROM merge_thread_links
      WHERE task_id IS NOT NULL
      ORDER BY thread_id
    `.pipe(Effect.flatMap(decodeEach(WorkTaskLinkDbRow, "merge_thread_links")));

  /** The only write of `pull_request_json`, which is legacy and never updated. */
  const insertRow = (task: WorkTask) =>
    encodeRow(task).pipe(
      Effect.flatMap(
        (row) => sql`
          INSERT INTO projection_tasks (
            task_id, project_id, title, title_source, description, workspace_json, pull_request_json,
            auto_handle_review_feedback, waiting_for_user_reason,
            created_at, updated_at, merged_at, archived_at, deleted_at
          )
          VALUES (
            ${row.id}, ${row.projectId}, ${row.title}, ${row.titleSource}, ${row.description}, ${row.workspace},
            ${row.legacyPullRequest}, ${row.autoHandleReviewFeedback}, ${row.waitingForUserReason},
            ${row.createdAt}, ${row.updatedAt}, ${row.mergedAt}, ${row.archivedAt}, ${row.deletedAt}
          )
        `,
      ),
    );

  const list = () => selectRows({}).pipe(Effect.mapError(failed("Could not read Work Tasks.")));

  const get = (id: WorkTaskId) =>
    selectRows({ id }).pipe(
      Effect.map((rows) => rows[0] ?? null),
      Effect.mapError(failed("Could not read the Work Task.")),
    );

  const insert = Effect.fn("WorkTaskStore.insert")(function* (task: WorkTask) {
    yield* insertRow(task).pipe(Effect.mapError(failed("Could not save the Work Task.")));
    yield* notify;
  });

  const encodeWorkspace = Schema.encodeEffect(Schema.fromJsonString(WorkTaskWorkspace));

  /** Writes only the patched columns, so concurrent patches to different fields all survive. */
  const update = Effect.fn("WorkTaskStore.update")(function* (
    id: WorkTaskId,
    patch: WorkTaskPatch & { readonly workspace?: WorkTaskWorkspace },
    options?: { readonly unlessUserTitled?: boolean },
  ) {
    const columns = {
      ...(patch.title === undefined ? {} : { title: patch.title }),
      ...(patch.titleSource === undefined ? {} : { title_source: patch.titleSource }),
      ...(patch.description === undefined ? {} : { description: patch.description }),
      ...(patch.workspace === undefined
        ? {}
        : {
            workspace_json: yield* encodeWorkspace(patch.workspace).pipe(
              Effect.mapError(failed("Could not save the Work Task.")),
            ),
          }),
      ...(patch.autoHandleReviewFeedback === undefined
        ? {}
        : { auto_handle_review_feedback: patch.autoHandleReviewFeedback ? 1 : 0 }),
      ...(patch.waitingForUserReason === undefined
        ? {}
        : { waiting_for_user_reason: patch.waitingForUserReason }),
      ...(patch.mergedAt === undefined ? {} : { merged_at: patch.mergedAt }),
      ...(patch.archivedAt === undefined ? {} : { archived_at: patch.archivedAt }),
      updated_at: DateTime.formatIso(yield* DateTime.now),
    };
    yield* sql`
      UPDATE projection_tasks SET ${sql.update(columns)}
      WHERE task_id = ${id} AND deleted_at IS NULL
        ${options?.unlessUserTitled ? sql`AND title_source <> 'user'` : sql``}
    `.pipe(Effect.mapError(failed("Could not save the Work Task.")));
    const next = yield* get(id);
    if (next === null) {
      return yield* new WorkTaskOperationError({
        reason: "not-found",
        message: "Work Task not found.",
      });
    }
    yield* notify;
    return next;
  });

  const updateWorkspace = (
    id: WorkTaskId,
    change: (workspace: WorkTaskWorkspace) => WorkTaskWorkspace,
  ) =>
    workspaceLock.withPermit(
      Effect.gen(function* () {
        const task = yield* get(id);
        if (task === null) {
          return yield* new WorkTaskOperationError({
            reason: "not-found",
            message: "Work Task not found.",
          });
        }
        return yield* update(id, { workspace: change(task.workspace) });
      }),
    );

  // Archived tasks count, so their threads keep their history; deleted ones do not.
  const refreshLinkedThreadIds = sql<{ readonly threadId: string }>`
    SELECT l.thread_id AS "threadId" FROM merge_thread_links l
    JOIN projection_tasks t ON t.task_id = l.task_id AND t.deleted_at IS NULL
  `.pipe(
    Effect.map((rows) => setMergeWorkTaskThreadIds(rows.map((row) => row.threadId))),
    Effect.mapError(failed("Could not read Work Task links.")),
  );
  // A failed read at startup leaves the set empty rather than stopping the server.
  yield* refreshLinkedThreadIds.pipe(
    Effect.catch((cause) => Effect.logWarning("Could not read Work Task thread links.", cause)),
  );

  const links = () =>
    selectLinks(undefined).pipe(Effect.mapError(failed("Could not read Work Task links.")));

  const link = Effect.fn("WorkTaskStore.link")(function* (
    threadId: ThreadId,
    taskId: WorkTaskId,
    origin: WorkTaskThreadOrigin,
  ) {
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO merge_thread_links (thread_id, task_id, origin, updated_at)
      VALUES (${threadId}, ${taskId}, ${origin}, ${now})
      ON CONFLICT (thread_id) DO UPDATE SET
        -- Reactor marks belong to the old task; SET reads the pre-update row.
        auto_linked_pr_key = CASE WHEN task_id IS excluded.task_id THEN auto_linked_pr_key END,
        review_watch = CASE WHEN task_id IS excluded.task_id THEN review_watch END,
        task_id = excluded.task_id, origin = excluded.origin, updated_at = excluded.updated_at
    `.pipe(Effect.mapError(failed("Could not link the thread.")));
    yield* refreshLinkedThreadIds;
    yield* notify;
  });

  const unlink = Effect.fn("WorkTaskStore.unlink")(function* (threadId: ThreadId) {
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      UPDATE merge_thread_links SET task_id = NULL, updated_at = ${now}
      WHERE thread_id = ${threadId}
    `.pipe(Effect.mapError(failed("Could not unlink the thread.")));
    yield* refreshLinkedThreadIds;
    yield* notify;
  });

  const ownsWorktree = (worktreePath: string) =>
    mergeWorkTaskOwnsWorktree(worktreePath, { sql, fs, path }).pipe(
      Effect.mapError(failed("Could not read Work Task worktrees.")),
    );

  const reactorMarks = () =>
    sql<WorkTaskReactorMark>`
      SELECT thread_id AS "threadId", auto_linked_pr_key AS "autoLinkedPrKey",
        review_watch AS "reviewWatch"
      FROM merge_thread_links
      WHERE task_id IS NOT NULL
    `.pipe(Effect.mapError(failed("Could not read Work Task reactor marks.")));

  const setReactorMark = (
    threadId: ThreadId,
    patch: Partial<Omit<WorkTaskReactorMark, "threadId">>,
  ) => {
    const columns = {
      ...(patch.autoLinkedPrKey !== undefined && { auto_linked_pr_key: patch.autoLinkedPrKey }),
      ...(patch.reviewWatch !== undefined && { review_watch: patch.reviewWatch }),
    };
    if (Object.keys(columns).length === 0) return Effect.void;
    return sql`
      UPDATE merge_thread_links SET ${sql.update(columns)} WHERE thread_id = ${threadId}
    `.pipe(Effect.asVoid, Effect.mapError(failed("Could not write a Work Task reactor mark.")));
  };

  const FactoryStatusRow = Schema.Struct({
    id: WorkTaskId,
    status: Schema.fromJsonString(WorkTaskFactoryStatus),
  });
  const factoryStatuses = () =>
    sql`
      SELECT task_id AS "id", factory_status_json AS "status" FROM projection_tasks
      WHERE deleted_at IS NULL AND factory_status_json IS NOT NULL
    `.pipe(
      Effect.flatMap(decodeEach(FactoryStatusRow, "factory status")),
      Effect.map((rows) => new Map(rows.map((row) => [row.id, row.status] as const))),
      Effect.mapError(failed("Could not read factory statuses.")),
    );

  const encodeFactoryStatus = Schema.encodeEffect(Schema.fromJsonString(WorkTaskFactoryStatus));
  const setFactoryStatus = Effect.fn("WorkTaskStore.setFactoryStatus")(function* (
    id: WorkTaskId,
    status: WorkTaskFactoryStatus,
  ) {
    const json = yield* encodeFactoryStatus(status).pipe(
      Effect.mapError(failed("Could not encode the factory status.")),
    );
    const rows = yield* sql<{ readonly id: string }>`
      UPDATE projection_tasks SET factory_status_json = ${json}
      WHERE task_id = ${id} AND deleted_at IS NULL
      RETURNING task_id AS "id"
    `.pipe(Effect.mapError(failed("Could not write the factory status.")));
    if (rows.length === 0) {
      return yield* new WorkTaskOperationError({
        reason: "not-found",
        message: `Work Task ${id} was not found.`,
      });
    }
    yield* notify;
  });

  // Subscribe before the first emit so a write between the two is never missed.
  const changes = Stream.unwrap(
    Effect.map(PubSub.subscribe(changed), (subscription) =>
      Stream.concat(Stream.succeed(undefined), Stream.fromSubscription(subscription)),
    ),
  );

  return WorkTaskStore.of({
    list,
    get,
    insert,
    update,
    updateWorkspace,
    links,
    link,
    unlink,
    ownsWorktree,
    reactorMarks,
    setReactorMark,
    factoryStatuses,
    setFactoryStatus,
    changes,
  });
});

export const layer = Layer.effect(WorkTaskStore, make);
