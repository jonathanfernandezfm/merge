import { OrchestratorMcpFailure, type WorkTaskOperationError } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as McpToolAccess from "../../../mcp/McpToolAccess.ts";
import { loadCaller, readCaller, unavailable } from "../../../mcp/threadAccess.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import { lookup } from "../../workspaceGuard.ts";
import { WorkTaskStore } from "../WorkTaskStore.ts";
import { WorkTaskWorkspace } from "../WorkTaskWorkspace.ts";
import { nextFactoryStatus } from "./factoryStatus.ts";
import { MergeToolkit } from "./tools.ts";

const operationFailure = (error: WorkTaskOperationError) =>
  new OrchestratorMcpFailure({
    code: error.reason === "failed" ? "orchestration_error" : "invalid_request",
    message: error.message,
  });

/**
 * WorkTaskWorkspace and Path are looked up per call, so registering the toolkit adds no
 * requirements to upstream's MCP harnesses.
 */
export const MergeToolkitHandlers = McpToolAccess.toLayer(MergeToolkit, {
  create_work_task: McpToolAccess.startsThreads(
    () => ({}),
    (input, modes) =>
      Effect.gen(function* () {
        // Thread control needs the orchestration capability, as t3_thread_launch does.
        yield* readCaller();
        const path = yield* lookup(Path.Path);
        const projects = yield* ProjectService.ProjectService;
        // Agents pass trailing slashes or relative segments; project roots are stored resolved.
        const projectPath = path.resolve(input.projectPath);
        const project = yield* projects
          .getByWorkspaceRoot(projectPath)
          .pipe(Effect.mapError(unavailable));
        if (Option.isNone(project)) {
          const known = (yield* projects.listShells().pipe(Effect.mapError(unavailable))).map(
            (shell) => shell.workspaceRoot,
          );
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: `${projectPath} is not a Merge project. Known project roots: ${known.join(", ") || "none"}. Ask the user to add it, then retry.`,
          });
        }
        const workspace = yield* lookup(WorkTaskWorkspace);
        const created = yield* workspace
          .create(
            {
              projectId: project.value.id,
              title: input.title,
              branch: input.branch,
              ...(input.description === undefined ? {} : { description: input.description }),
              ...(input.worktreePath === undefined
                ? {}
                : { worktreePath: path.resolve(input.worktreePath) }),
            },
            { createdBy: "agent", creationSource: "mcp", ...modes },
          )
          .pipe(Effect.mapError(operationFailure));
        return { workTaskId: created.taskId, threadId: created.threadId };
      }),
    // A Work Task's thread is created by WorkTaskWorkspace, which has no caller link to stamp.
    { refused: "create Work Tasks in this environment" },
  ),
  report_factory_status: McpToolAccess.actsAsCaller(({ workTaskId, ...report }) =>
    Effect.gen(function* () {
      const store = yield* lookup(WorkTaskStore);
      const { caller } = yield* loadCaller();
      const links = yield* store.links().pipe(Effect.mapError(operationFailure));
      const callerThreads = new Set([caller?.id, caller?.lineage.rootThreadId]);
      const taskId = workTaskId ?? links.find((link) => callerThreads.has(link.threadId))?.taskId;
      if (taskId === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message:
            "This thread is not in a Work Task. Pass the workTaskId that create_work_task returned.",
        });
      }
      const previous = (yield* store.factoryStatuses().pipe(Effect.mapError(operationFailure))).get(
        taskId,
      );
      const now = DateTime.formatIso(yield* DateTime.now);
      yield* store
        .setFactoryStatus(taskId, nextFactoryStatus(previous, report, now))
        .pipe(Effect.mapError(operationFailure));
      return { workTaskId: taskId };
    }),
  ),
});
