import type { ScopedThreadRef } from "@t3tools/contracts";
import type { ReactNode } from "react";

import { useThreadWorkTask } from "./workTasks/state";
import { WorkTaskSetupProgress } from "./workTasks/WorkTaskChrome";
import { WorkTaskTitlebar } from "./workTasks/WorkTaskTitlebar";

/**
 * The chat title bar's content, rendered at the `chat-titlebar` seam. In a Work Task the
 * thread tabs replace the upstream breadcrumb (`children`); elsewhere the breadcrumb stays.
 */
export function MergeChatTitlebar({
  threadRef,
  rightPanelOpen,
  onFindInThread,
  children,
}: {
  threadRef: ScopedThreadRef | null;
  rightPanelOpen: boolean;
  onFindInThread?: ((threadRef: ScopedThreadRef) => void) | undefined;
  children: ReactNode;
}) {
  const view = useThreadWorkTask(threadRef);
  if (view === null || threadRef === null) return children;
  return (
    <WorkTaskTitlebar
      view={view}
      activeThreadId={threadRef.threadId}
      rightPanelOpen={rightPanelOpen}
      onFindInThread={onFindInThread}
    />
  );
}

/** Fork chrome under the chat header, rendered at the `chat-header` seam: Work Task setup. */
export function MergeChatHeader({ threadRef }: { threadRef: ScopedThreadRef | null }) {
  const view = useThreadWorkTask(threadRef);
  if (view === null || view.task.workspace.setup.status === "ready") return null;
  return (
    <div className="shrink-0 border-b border-border bg-background pt-1">
      <WorkTaskSetupProgress view={view} />
    </div>
  );
}
