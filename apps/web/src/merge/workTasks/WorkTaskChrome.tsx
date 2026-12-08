import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { EllipsisIcon, GitBranchIcon, HandIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import { memo, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { readLocalApi } from "~/localApi";
import { useFactoryCardAvailability } from "../factory/FactoryStatusCard";
import type { WorkTaskView } from "./logic";
import {
  CHECKS_PRESENTATION,
  REVIEW_PRESENTATION,
  SETUP_STEP_PRESENTATION,
  WorkTaskStatusLabel,
  type StatusPresentation,
} from "./presentation";
import { workTasksEnvironment } from "./state";
import { WORK_TASK_STATUS_PRESENTATION } from "./statusPresentation";
import { openArchiveWorkTaskDialog, openWaitingReasonDialog } from "./WorkTaskDialogs";

/**
 * The Work Task bar on the Work Task page: header and setup progress until ready. In a task's
 * chat the header row is replaced by the title-bar tabs (`WorkTaskTitlebar`).
 */
export const WorkTaskChrome = memo(function WorkTaskChrome({
  view,
  activeThreadId,
}: {
  view: WorkTaskView;
  activeThreadId: ThreadId | null;
}) {
  return (
    <div className="flex shrink-0 flex-col border-b border-border bg-background">
      <WorkTaskHeader
        view={view}
        activeThreadId={activeThreadId}
        className="min-h-10 px-(--workspace-gutter-start) pt-2 pb-1.5"
      />
      {view.task.workspace.setup.status !== "ready" ? <WorkTaskSetupProgress view={view} /> : null}
    </div>
  );
});

/** One row: status, title, branch, waiting chip, then PR state and the task actions. */
function WorkTaskHeader({
  view,
  activeThreadId,
  className,
}: {
  view: WorkTaskView;
  activeThreadId: ThreadId | null;
  className?: string;
}) {
  const { task, status } = view;
  const activeThreadRef: ScopedThreadRef | undefined =
    activeThreadId === null ? undefined : scopeThreadRef(task.environmentId, activeThreadId);
  const setWaiting = useAtomCommand(workTasksEnvironment.setWaiting, "Work Task update");
  const canOperate = useEnvironmentScope(task.environmentId, AuthOrchestrationOperateScope);
  const clearWaiting = () =>
    void setWaiting({
      environmentId: task.environmentId,
      input: { taskId: task.id, reason: null },
    });

  return (
    <div className={cn("flex min-w-0 items-center gap-3 text-xs", className)}>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex shrink-0" />}>
          <WorkTaskStatusLabel status={status} compact />
        </TooltipTrigger>
        <TooltipPopup side="bottom">{WORK_TASK_STATUS_PRESENTATION[status].label}</TooltipPopup>
      </Tooltip>
      {/* The title gives way last: the branch and the waiting chip shrink first. */}
      <h2 className="min-w-12 shrink truncate font-medium text-sm">{task.title}</h2>
      <span className="flex min-w-0 shrink-[4] items-center gap-1.5 text-muted-foreground">
        <GitBranchIcon aria-hidden className="size-3 shrink-0" />
        <span className="sr-only">Branch</span>
        <span className="truncate">{task.workspace.branch}</span>
      </span>
      {task.waitingForUserReason !== null ? (
        <span className="flex min-w-0 shrink-[4] items-center gap-1 text-warning-foreground">
          <Tooltip>
            <TooltipTrigger render={<span className="flex min-w-0 items-center gap-1" />}>
              <HandIcon aria-hidden className="size-3 shrink-0" />
              <span className="truncate">Waiting for you: {task.waitingForUserReason}</span>
            </TooltipTrigger>
            <TooltipPopup side="bottom">{task.waitingForUserReason}</TooltipPopup>
          </Tooltip>
          <Button size="micro" variant="ghost-muted" disabled={!canOperate} onClick={clearWaiting}>
            Clear
          </Button>
        </span>
      ) : null}
      <div className="min-w-0 flex-1" />
      <WorkTaskPullRequest view={view} activeThreadRef={activeThreadRef} />
      <WorkTaskWorkItemLink view={view} />
      <WorkTaskActionsMenu view={view} />
    </div>
  );
}

/** The task's pull request with its checks and review state; nothing until a PR exists. */
export function WorkTaskPullRequest({
  view,
  activeThreadRef,
}: {
  view: WorkTaskView;
  activeThreadRef: ScopedThreadRef | undefined;
}) {
  const { pullRequest } = view;
  const openPrLink = useOpenPrLink(activeThreadRef);
  if (pullRequest === null) return null;
  const checks = CHECKS_PRESENTATION[pullRequest.checks];
  const review = REVIEW_PRESENTATION[pullRequest.review];
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs">
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              href={pullRequest.url}
              className="font-medium text-foreground hover:underline"
              onClick={(event) => openPrLink(event, pullRequest.url, activeThreadRef)}
            />
          }
        >
          PR #{pullRequest.number}
        </TooltipTrigger>
        <TooltipPopup side="bottom">{pullRequest.title}</TooltipPopup>
      </Tooltip>
      {checks !== null ? <StateGlyph {...checks} /> : null}
      {review !== null ? <StateGlyph {...review} /> : null}
    </span>
  );
}

/** The task's "..." actions: PR feedback auto-handling, waiting-for-user, and archive. */
export function WorkTaskWorkItemLink({ view }: { view: WorkTaskView }) {
  const { insight } = useFactoryCardAvailability(view);
  const workItem = insight?.workItem;
  if (!workItem?.url) return null;
  const url = workItem.url;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => void readLocalApi()?.shell.openExternal(url)}
          />
        }
      >
        ADO
        <SquareArrowOutUpRightIcon />
      </TooltipTrigger>
      <TooltipPopup side="bottom">Open #{workItem.id} in Azure DevOps</TooltipPopup>
    </Tooltip>
  );
}

export function WorkTaskActionsMenu({ view }: { view: WorkTaskView }) {
  const { task } = view;
  const setWaiting = useAtomCommand(workTasksEnvironment.setWaiting, "Work Task update");
  const setAutoHandle = useAtomCommand(workTasksEnvironment.setAutoHandle, "Work Task update");
  const taskRef = { environmentId: task.environmentId, taskId: task.id };
  const canOperate = useEnvironmentScope(task.environmentId, AuthOrchestrationOperateScope);
  const archived = task.archivedAt !== null || !canOperate;
  const clearWaiting = () =>
    void setWaiting({
      environmentId: task.environmentId,
      input: { taskId: task.id, reason: null },
    });
  return (
    <Menu>
      <MenuTrigger
        render={<Button size="icon-xs" variant="ghost" aria-label="Work Task actions" />}
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuCheckboxItem
          checked={task.autoHandleReviewFeedback}
          disabled={archived}
          onCheckedChange={(checked) =>
            void setAutoHandle({
              environmentId: task.environmentId,
              input: { taskId: task.id, enabled: checked },
            })
          }
        >
          Auto-handle PR feedback
        </MenuCheckboxItem>
        {task.waitingForUserReason === null ? (
          <MenuItem disabled={archived} onClick={() => openWaitingReasonDialog(taskRef)}>
            Mark waiting for user...
          </MenuItem>
        ) : (
          <MenuItem disabled={!canOperate} onClick={clearWaiting}>
            Clear waiting for user
          </MenuItem>
        )}
        <MenuSeparator />
        <MenuItem
          variant="destructive"
          disabled={archived}
          onClick={() => openArchiveWorkTaskDialog(taskRef)}
        >
          Archive Work Task...
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function StateGlyph({ label, Icon, className }: StatusPresentation) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span role="img" aria-label={label} className={cn("inline-flex", className)} />}
      >
        <Icon />
      </TooltipTrigger>
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}

/** The fork's setup steps, shown until setup is ready. Failed steps keep their log. */
export function WorkTaskSetupProgress({ view }: { view: WorkTaskView }) {
  const { task } = view;
  const setup = task.workspace.setup;
  const retrySetup = useAtomCommand(workTasksEnvironment.retrySetup, "Work Task setup retry");
  const [retrying, setRetrying] = useState(false);
  const canOperate = useEnvironmentScope(task.environmentId, AuthOrchestrationOperateScope);
  const failed = setup.status === "failed";
  return (
    <div className="flex flex-col gap-2 px-(--workspace-gutter-start) pb-3 text-xs">
      <div className="flex items-center gap-2">
        <span
          className={cn("font-medium", failed ? "text-destructive-foreground" : "text-foreground")}
        >
          {failed ? "Workspace setup failed" : "Setting up the workspace"}
        </span>
        {failed ? (
          <Button
            size="micro"
            variant="outline"
            disabled={retrying || task.archivedAt !== null || !canOperate}
            onClick={() => {
              setRetrying(true);
              void retrySetup({
                environmentId: task.environmentId,
                input: { taskId: task.id },
              }).finally(() => setRetrying(false));
            }}
          >
            Retry setup
          </Button>
        ) : null}
      </div>
      {setup.error !== null && setup.steps.every((step) => step.status !== "failed") ? (
        <p className="text-destructive-foreground">{setup.error}</p>
      ) : null}
      <ol className="flex flex-col gap-1">
        {setup.steps.map((step) => {
          const stepGlyph = SETUP_STEP_PRESENTATION[step.status];
          return (
            <li key={step.id} className="flex flex-col gap-1">
              <span className="flex items-center gap-2">
                <span
                  role="img"
                  aria-label={stepGlyph.label}
                  className={cn("inline-flex", stepGlyph.className)}
                >
                  <stepGlyph.Icon />
                </span>
                <span className="min-w-0 truncate">{step.label}</span>
              </span>
              {step.status === "failed" && step.log ? (
                <details className="ms-5">
                  <summary className="cursor-pointer text-muted-foreground">Show log</summary>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-muted-foreground">
                    {step.log}
                  </pre>
                </details>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
