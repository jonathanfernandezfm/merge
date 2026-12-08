import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import {
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { BotIcon, HandIcon, PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { canShareWithGuestAtom } from "~/components/chat/guestShareAvailability";
import { GuestShareIndicator } from "~/components/chat/GuestShareControls";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { isElectron } from "~/env";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { waitForAtomValue } from "~/state/waitForAtomValue";
import { textDirection } from "~/textDirection";
import { WorkItemsChip } from "../workItems/WorkItemHeaderButton";
import { useCreateWorkTaskThread } from "./actions";
import { workTaskTabState, type WorkTaskTab, type WorkTaskView } from "./logic";
import {
  TAB_STATE_PRESENTATION,
  THREAD_ORIGIN_LABEL,
  UNSEEN_RESPONSE_PRESENTATION,
} from "./presentation";
import { WorkTaskActionsMenu, WorkTaskPullRequest, WorkTaskWorkItemLink } from "./WorkTaskChrome";

function errorDescription(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message
    : "An error occurred.";
}

/**
 * A Work Task chat's title bar: one tab per thread and a new-thread button, then the task's PR,
 * sharing, work items and actions. Replaces the breadcrumb row; the panel toggles (and native
 * window controls) are fixed over the right edge, so it keeps their width clear.
 */
export function WorkTaskTitlebar({
  view,
  activeThreadId,
  rightPanelOpen,
  onFindInThread,
}: {
  view: WorkTaskView;
  activeThreadId: ThreadId;
  rightPanelOpen: boolean;
  onFindInThread?: ((threadRef: ScopedThreadRef) => void) | undefined;
}) {
  const { task, tabs } = view;
  const navigate = useNavigate();
  const { createWorkTaskThread, pending: creatingThread } = useCreateWorkTaskThread();
  const { archiveThread } = useThreadActions();
  const stopSession = useAtomCommand(threadEnvironment.stopSession, "stop thread session");
  const canOperate = useEnvironmentScope(task.environmentId, AuthOrchestrationOperateScope);
  const archived = task.archivedAt !== null || !canOperate;
  const activeThreadRef = scopeThreadRef(task.environmentId, activeThreadId);
  const activeIsTab = tabs.some((tab) => tab.shell.id === activeThreadId);
  const navRef = useRef<HTMLElement>(null);
  const [renamingThreadId, setRenamingThreadId] = useState<ThreadId | null>(null);
  const canShareWithGuest = useAtomValue(canShareWithGuestAtom(task.environmentId));
  // One menu for the open thread, as the breadcrumb title had; it derives project grouping.
  const threadMenu = useThreadActionMenu({
    threadRef: activeIsTab ? activeThreadRef : null,
    projectCwd: null,
    onStartRename: canOperate ? () => setRenamingThreadId(activeThreadId) : undefined,
    onFind: onFindInThread,
    canShareWithGuest,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the open tab into the DOM viewport
  useEffect(() => {
    navRef.current
      ?.querySelector(`[data-thread-tab="${activeThreadId}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeThreadId]);

  // Closing a tab archives its thread (never the worktree, which the task owns); the archive's
  // undo notice brings it back. A running thread asks first and is stopped before archiving.
  // Closing the open tab first moves to its neighbor so the reader never lands outside the task.
  const closeTab = async ({ shell }: WorkTaskTab) => {
    const threadRef = scopeThreadRef(task.environmentId, shell.id);
    if (!threadRuntimeCanArchive(shell.runtime)) {
      const api = readLocalApi();
      if (!api) return;
      const confirmed = await settlePromise(() =>
        api.dialogs.confirm(
          [
            `Stop and close "${shell.title}"?`,
            "The agent is still working. Closing stops it and archives the thread.",
          ].join("\n"),
          { variant: "destructive" },
        ),
      );
      if (confirmed._tag === "Failure" || !confirmed.value) return;
      const stopped = await stopSession({
        environmentId: task.environmentId,
        input: { threadId: shell.id },
      });
      if (stopped._tag === "Failure") return;
      await waitForAtomValue({
        registry: appAtomRegistry,
        atom: environmentThreadShells.threadShellAtom(threadRef),
        predicate: (next) => next === null || threadRuntimeCanArchive(next.runtime),
        timeoutMs: 10_000,
      });
    }
    const index = tabs.findIndex((candidate) => candidate.shell.id === shell.id);
    const closingActive = shell.id === activeThreadId;
    const neighbor = closingActive ? (tabs[index + 1] ?? tabs[index - 1] ?? null) : null;
    if (neighbor !== null) {
      await navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: task.environmentId, threadId: neighbor.shell.id },
      });
    }
    const result = await archiveThread(threadRef);
    if (result._tag === "Failure") {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not close the thread",
          description: errorDescription(squashAtomCommandFailure(result)),
        }),
      );
      return;
    }
    // The last tab: archive first (it leaves the thread for a draft), then land on the task page.
    if (closingActive && neighbor === null) {
      await navigate({
        to: "/work-tasks/$environmentId/$taskId",
        params: { environmentId: task.environmentId, taskId: task.id },
      });
    }
  };

  return (
    <div
      className={cn(
        "flex h-full min-w-0 flex-1 items-center gap-1",
        // Clears the fixed panel toggles, which are larger below `sm`.
        rightPanelOpen ? "pr-10" : "pr-30 sm:pr-24",
      )}
    >
      <ScrollArea
        radius="none"
        hideScrollbars
        scrollFade
        className="w-auto min-w-0 shrink"
        data-drag-region-clipped-no-drag={isElectron ? "" : undefined}
      >
        <nav
          ref={navRef}
          aria-label={`Threads in ${task.title}`}
          className="flex h-[var(--workspace-topbar-height)] w-max items-center gap-1"
        >
          {tabs.map((tab) => (
            <WorkTaskTitlebarTab
              key={tab.shell.id}
              tab={tab}
              environmentId={task.environmentId}
              active={tab.shell.id === activeThreadId}
              canOperate={canOperate}
              renaming={renamingThreadId === tab.shell.id && tab.shell.id === activeThreadId}
              threadMenu={tab.shell.id === activeThreadId ? threadMenu : null}
              onRenamingChange={(next) => setRenamingThreadId(next ? tab.shell.id : null)}
              onClose={() => void closeTab(tab)}
            />
          ))}
        </nav>
      </ScrollArea>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="New thread in this Work Task"
              className="shrink-0"
              disabled={archived || creatingThread}
              onClick={() => void createWorkTaskThread(task)}
            />
          }
        >
          {creatingThread ? <Spinner /> : <PlusIcon />}
        </TooltipTrigger>
        <TooltipPopup side="bottom">New thread</TooltipPopup>
      </Tooltip>
      {/* Empty title-bar space stays a window drag handle on desktop. */}
      <div aria-hidden className="h-full min-w-3 flex-1" />
      <div className="flex shrink-0 items-center gap-2">
        {task.waitingForUserReason !== null ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  role="img"
                  aria-label={`Waiting for you: ${task.waitingForUserReason}`}
                  className="inline-flex text-warning-foreground"
                />
              }
            >
              <HandIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup side="bottom">Waiting for you: {task.waitingForUserReason}</TooltipPopup>
          </Tooltip>
        ) : null}
        <WorkTaskPullRequest view={view} activeThreadRef={activeThreadRef} />
        <WorkTaskWorkItemLink view={view} />
        {activeIsTab ? <GuestShareIndicator threadRef={activeThreadRef} /> : null}
        <WorkItemsChip thread={activeThreadRef} />
        <WorkTaskActionsMenu view={view} />
      </div>
    </div>
  );
}

function resolveRenameCommit(title: string, originalTitle: string): string | null | "empty" {
  const trimmed = title.trim();
  if (trimmed.length === 0) return "empty";
  return trimmed === originalTitle ? null : trimmed;
}

type ThreadMenu = ReturnType<typeof useThreadActionMenu>;

/** One thread tab: state glyph, title and close. The open tab's right-click shows its actions. */
function WorkTaskTitlebarTab({
  tab,
  environmentId,
  active,
  canOperate,
  renaming,
  threadMenu,
  onRenamingChange,
  onClose,
}: {
  tab: WorkTaskTab;
  environmentId: ScopedThreadRef["environmentId"];
  active: boolean;
  canOperate: boolean;
  renaming: boolean;
  threadMenu: ThreadMenu | null;
  onRenamingChange: (renaming: boolean) => void;
  onClose: () => void;
}) {
  const { shell, origin } = tab;
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });

  const tabState = workTaskTabState(shell);
  // Live work and waiting outrank a new response; the open tab is read by definition.
  const unseen =
    !active &&
    tabState !== "running" &&
    tabState !== "monitoring" &&
    tabState !== "waiting" &&
    hasUnseenCompletion({ ...shell, lastVisitedAt: shell.lastVisitedAt });
  const state = unseen ? UNSEEN_RESPONSE_PRESENTATION : TAB_STATE_PRESENTATION[tabState];
  const automated = origin !== null && origin !== "user";
  const originLabel = automated ? THREAD_ORIGIN_LABEL[origin] : null;

  const commitRename = (value: string) => {
    onRenamingChange(false);
    const title = resolveRenameCommit(value, shell.title);
    if (title === "empty") {
      toastManager.add({ type: "warning", title: "Thread title cannot be empty" });
      return;
    }
    if (title === null) return;
    void updateThreadMetadata({ environmentId, input: { threadId: shell.id, title } }).then(
      (result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          toastManager.add({
            type: "error",
            title: "Failed to rename thread",
            description: errorDescription(squashAtomCommandFailure(result)),
          });
        }
      },
    );
  };
  const handleRenameKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.value = shell.title;
      event.currentTarget.blur();
    }
  };

  return (
    <div
      data-thread-tab={shell.id}
      data-active-tab={active}
      onContextMenu={(event) => {
        if (renaming || threadMenu === null) return;
        event.preventDefault();
        threadMenu.openMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
      }}
      onAuxClick={(event) => {
        if (event.button !== 1 || !canOperate) return;
        event.preventDefault();
        onClose();
      }}
      className={cn(
        "group/tab relative flex h-7 max-w-52 shrink-0 items-center gap-1 rounded-md ps-2.5 pe-1 text-xs transition-colors",
        active
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        unseen && "font-semibold text-foreground",
      )}
    >
      {renaming ? (
        <span className="flex min-w-0 items-center gap-2">
          <state.Icon className={state.className} />
          <input
            autoFocus
            dir="auto"
            aria-label="Thread title"
            className="w-36 min-w-0 rounded-sm bg-background px-1 text-xs text-foreground outline-none ring-1 ring-inset ring-ring"
            defaultValue={shell.title}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={(event) => commitRename(event.currentTarget.value)}
            onKeyDown={handleRenameKeyDown}
          />
        </span>
      ) : (
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                to="/$environmentId/$threadId"
                params={{ environmentId, threadId: shell.id }}
                aria-current={active ? "page" : undefined}
                aria-label={[shell.title, state.label, originLabel].filter(Boolean).join(", ")}
                onDoubleClick={() => {
                  if (!active || !canOperate) return;
                  threadMenu?.closeMenu();
                  onRenamingChange(true);
                }}
                className="flex h-full min-w-0 items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              />
            }
          >
            <state.Icon className={state.className} />
            {automated ? <BotIcon aria-hidden className="size-3 shrink-0" /> : null}
            <span className="min-w-0 truncate" dir={textDirection(shell.title)}>
              {shell.title}
            </span>
          </TooltipTrigger>
          <TooltipPopup side="bottom">{shell.title}</TooltipPopup>
        </Tooltip>
      )}
      <span
        className={cn(
          "flex shrink-0",
          !active && "opacity-0 group-focus-within/tab:opacity-100 group-hover/tab:opacity-100",
        )}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-tiny"
                variant="ghost-muted"
                aria-label={`Close ${shell.title}`}
                disabled={!canOperate}
                onClick={onClose}
              />
            }
          >
            <XIcon />
          </TooltipTrigger>
          <TooltipPopup side="bottom">Close (archives the thread)</TooltipPopup>
        </Tooltip>
      </span>
    </div>
  );
}
