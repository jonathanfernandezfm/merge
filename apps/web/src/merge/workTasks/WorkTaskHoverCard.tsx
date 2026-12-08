import { GitBranchIcon } from "lucide-react";
import type { ReactElement } from "react";

import { ThreadHoverCard, ThreadHoverCardTrigger } from "~/components/ThreadHoverCard";
import { MiddleTruncate } from "~/components/ui/middle-truncate";
import type { WorkTaskItem } from "./grouping";
import { latestWorkTaskMember } from "./logic";
import { WorkTaskStatusIcon } from "./presentation";
import { WORK_TASK_STATUS_PRESENTATION } from "./statusPresentation";

/** The details a row leaves out: the ADO number, state and sprint, each repo and the branch. */
export function WorkTaskHoverCard({
  item,
  children,
}: {
  item: WorkTaskItem;
  /** The row's own element; it becomes the trigger, so click and keyboard stay with it. */
  children: ReactElement;
}) {
  const { workItem } = item;
  const meta = workItem === null ? [] : [workItem.state, workItem.sprint].filter(Boolean);
  return (
    <ThreadHoverCardTrigger
      render={children}
      card={
        <ThreadHoverCard title={item.title}>
          {workItem !== null ? (
            <div className="min-w-0 truncate">
              {`${workItem.type} ${workItem.id}`}
              {meta.length > 0 ? ` · ${meta.join(" · ")}` : ""}
            </div>
          ) : null}
          {item.members.map((member) => (
            <div key={member.view.key} className="flex min-w-0 items-center gap-2">
              <WorkTaskStatusIcon status={member.view.status} />
              <span className="min-w-0 flex-1 truncate text-foreground/75">{member.label}</span>
              {member.view.pullRequest !== null ? (
                <span>#{member.view.pullRequest.number}</span>
              ) : null}
              <span>{WORK_TASK_STATUS_PRESENTATION[member.view.status].label}</span>
            </div>
          ))}
          <div className="flex min-w-0 items-center gap-2">
            <GitBranchIcon className="size-3 shrink-0 stroke-muted-foreground" />
            <MiddleTruncate
              value={latestWorkTaskMember(item).view.task.workspace.branch}
              className="flex"
            />
          </div>
        </ThreadHoverCard>
      }
    />
  );
}
