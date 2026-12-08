import { workItemIdFromBranch, workItemTerminalThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { memo, type MouseEvent } from "react";

import { ProjectMonogram } from "~/components/ProjectMonogram";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { deriveProjectIdentity } from "~/projectIdentity";
import { useProjects } from "~/state/entities";
import { useKnownTerminalSessions } from "~/state/terminalSessions";
import type { WorkTaskItem, WorkTaskItemMember } from "./grouping";
import { latestWorkTaskMember, type WorkTaskView } from "./logic";
import { TONE_CLASS, UNSEEN_RESPONSE_PRESENTATION, WorkTaskStatusIcon } from "./presentation";
import { runningItemMemberCommands } from "./workItemDrawer";
import { WorkTaskHoverCard } from "./WorkTaskHoverCard";
import { useLinkedWorkTasks } from "./state";
import { WORK_TASK_STATUS_PRESENTATION } from "./statusPresentation";

const TAB_KEY = "merge:work-tasks:tab";
const TABS = [
  { section: "working", label: "Working", empty: "Nothing in progress" },
  { section: "review", label: "Review", empty: "Nothing waiting for review" },
  { section: "done", label: "Done", empty: "Nothing done yet" },
] as const;
type WorkTaskTab = (typeof TABS)[number]["section"];
const TabSchema = Schema.NullOr(Schema.Literals(["working", "review", "done"]));

export function useWorkTaskTab() {
  return useLocalStorage<WorkTaskTab | null, WorkTaskTab | null>(TAB_KEY, null, TabSchema);
}

/**
 * Working, Review and Done as tabs over one list. Until a tab is picked the first non-empty one
 * shows. Outside search the Needs you lane holds attention items, so they only arrive here as
 * search matches, which stay above every tab.
 */
export function SidebarWorkTaskItems({
  items,
  activeKey,
  searching,
  onOpen,
  onContextMenu,
}: {
  items: ReadonlyArray<WorkTaskItem>;
  activeKey: string | null;
  /** While searching, a tab without matches yields to the first one with matches. */
  searching: boolean;
  onOpen: (view: WorkTaskView) => void;
  onContextMenu: (item: WorkTaskItem, position: { x: number; y: number }) => void;
}) {
  const [storedTab, setStoredTab] = useWorkTaskTab();
  const row = useWorkTaskRowRenderer({ activeKey, onOpen, onContextMenu });
  const counts = new Map(
    TABS.map(({ section }) => [section, items.filter((item) => item.section === section).length]),
  );
  const firstNonEmpty = TABS.find(({ section }) => (counts.get(section) ?? 0) > 0)?.section;
  const tab =
    storedTab === null || (searching && counts.get(storedTab) === 0)
      ? (firstNonEmpty ?? storedTab ?? "working")
      : storedTab;
  const attention = items.filter((item) => item.section === "attention");
  const shown = items.filter((item) => item.section === tab);
  const empty = TABS.find(({ section }) => section === tab)!.empty;
  return (
    <div className="flex flex-col gap-2 pb-2">
      <ToggleGroup
        aria-label="Work task status"
        className="w-full"
        size="segmented"
        variant="segmented"
        value={[tab]}
        onValueChange={(next) => {
          const picked = TABS.find(({ section }) => section === next[0])?.section;
          if (picked) setStoredTab(picked);
        }}
      >
        {TABS.map(({ section, label }) => (
          <Toggle key={section} value={section} className="flex-1">
            {label} <span className="tabular-nums opacity-60">{counts.get(section) ?? 0}</span>
          </Toggle>
        ))}
      </ToggleGroup>
      {attention.length > 0 || shown.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {attention.map(row)}
          {shown.map(row)}
        </ul>
      ) : (
        <p className="px-(--sidebar-row-content-inset) py-2 text-xs text-sidebar-muted-foreground/70">
          {searching ? "No matches here" : empty}
        </p>
      )}
    </div>
  );
}

/** Draws one item's card; the Work tasks section and the Needs you lane share it. */
export function useWorkTaskRowRenderer({
  activeKey,
  onOpen,
  onContextMenu,
}: {
  activeKey: string | null;
  onOpen: (view: WorkTaskView) => void;
  onContextMenu: (item: WorkTaskItem, position: { x: number; y: number }) => void;
}) {
  // Read once per list, not per row, so a project or link change does not wake every row.
  const projects = useProjects();
  const linkedByKey = useLinkedWorkTasks();
  const linkedProjectsOf = (key: string) =>
    linkedByKey
      .get(key)
      ?.map(
        (sibling) =>
          projects.find(
            (project) =>
              project.environmentId === sibling.environmentId && project.id === sibling.projectId,
          )?.title ?? sibling.title,
      )
      .join(", ");
  return (item: WorkTaskItem) => (
    <SidebarWorkTaskItemRow
      key={item.key}
      item={item}
      linkedProjects={linkedProjectsOf(leadMember(item).view.key)}
      // Null unless this item holds the active task, so other rows skip re-rendering.
      activeKey={item.members.some((member) => member.view.key === activeKey) ? activeKey : null}
      onOpen={onOpen}
      onContextMenu={onContextMenu}
    />
  );
}

/** The member that decides the glyph and status; the label describes the same one. */
const leadMember = (item: WorkTaskItem) =>
  item.members.find(
    (member) => member.view.status === item.status && member.unseen === item.unseen,
  ) ?? item.members[0]!;

const SidebarWorkTaskItemRow = memo(function SidebarWorkTaskItemRow({
  item,
  linkedProjects,
  activeKey,
  onOpen,
  onContextMenu,
}: {
  item: WorkTaskItem;
  /** Titles of the projects the shown task is also in. */
  linkedProjects: string | undefined;
  activeKey: string | null;
  onOpen: (view: WorkTaskView) => void;
  onContextMenu: (item: WorkTaskItem, position: { x: number; y: number }) => void;
}) {
  const lead = leadMember(item);
  // The task a click opens: the one touched last.
  const latest = latestWorkTaskMember(item).view;
  const shown = lead.view;
  const { task } = shown;
  // A process running in any of the task's thread terminals, e.g. a Run script.
  const terminalSessions = useKnownTerminalSessions({
    environmentId: task.environmentId,
    threadId: null,
  });
  const itemId = workItemIdFromBranch(task.workspace.branch);
  const runningCommands = runningItemMemberCommands(
    terminalSessions ?? [],
    itemId === null ? null : workItemTerminalThreadId(itemId),
    item.members.map(({ view }) => ({
      key: view.key,
      path: view.task.workspace.path,
      threadIds: view.tabs.map(({ shell }) => shell.id),
    })),
  );
  const status = WORK_TASK_STATUS_PRESENTATION[shown.status];
  const detail = [
    item.unseen ? UNSEEN_RESPONSE_PRESENTATION.label : null,
    status.label,
    ...[...runningCommands.values()].map((command) => `Running ${command}`),
    task.workspace.branch,
    shown.pullRequest !== null ? `#${shown.pullRequest.number}` : null,
    linkedProjects !== undefined ? `Also in ${linkedProjects}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const single = item.members.length === 1 ? item.members[0]! : null;
  const active = activeKey !== null;
  const openMenu = (event: MouseEvent) => {
    event.preventDefault();
    onContextMenu(item, { x: event.clientX, y: event.clientY });
  };
  return (
    // A card per task, so tasks and their repo rows read as one unit.
    <li
      className={cn(
        "overflow-hidden rounded-lg border transition-colors",
        active
          ? "border-sidebar-foreground/15 bg-sidebar-row-active/60"
          : "border-sidebar-border bg-sidebar-row-hover/25 hover:border-sidebar-foreground/12",
      )}
    >
      <WorkTaskHoverCard item={item}>
        <button
          type="button"
          aria-current={active && single !== null ? "page" : undefined}
          aria-label={`${item.title}, ${detail}`}
          onClick={() => onOpen(latest)}
          onContextMenu={openMenu}
          className={cn(
            ROW_CLASS,
            "flex-col gap-1",
            single !== null ? "py-2" : "pt-2 pb-1",
            single !== null && active ? ACTIVE_CLASS : IDLE_CLASS,
            item.unseen && "text-sidebar-foreground",
          )}
        >
          <span className="flex w-full min-w-0 items-center gap-2.5">
            {item.unseen ? (
              <UNSEEN_RESPONSE_PRESENTATION.Icon
                className={UNSEEN_RESPONSE_PRESENTATION.className}
              />
            ) : (
              <WorkTaskStatusIcon status={item.status} />
            )}
            <span className={cn("min-w-0 flex-1 truncate text-sm", item.unseen && "font-semibold")}>
              {item.title}
            </span>
          </span>
          {single !== null ? (
            <RepoLine member={single} command={runningCommands.get(single.view.key) ?? null} />
          ) : null}
        </button>
      </WorkTaskHoverCard>
      {single === null ? (
        <ul aria-label={`${item.title} repositories`} className="flex flex-col pb-1">
          {item.members.map((member) => (
            <WorkTaskMemberRow
              key={member.view.key}
              member={member}
              active={member.view.key === activeKey}
              command={runningCommands.get(member.view.key) ?? null}
              onOpen={onOpen}
              onContextMenu={openMenu}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
});

const ROW_CLASS =
  "flex w-full min-w-0 cursor-pointer px-(--sidebar-row-content-inset) text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const ACTIVE_CLASS = "text-sidebar-foreground";
const IDLE_CLASS =
  "text-sidebar-foreground/80 hover:bg-sidebar-row-hover hover:text-sidebar-foreground";

/** `[badge] repo · Status`, then the command running in that repo, if any. */
function RepoLine({
  member,
  command,
  className,
}: {
  member: WorkTaskItemMember;
  command: string | null;
  className?: string;
}) {
  const { view, unseen } = member;
  const status = WORK_TASK_STATUS_PRESENTATION[view.status];
  const identity = deriveProjectIdentity(member.repo);
  return (
    <span className={cn("flex w-full min-w-0 items-center gap-1.5 text-xs", className)}>
      <ProjectMonogram text={identity.monogram} color={identity.color} className="size-3.5" />
      <span
        className={cn("min-w-0 truncate text-sidebar-foreground/80", unseen && "font-semibold")}
      >
        {member.label}
      </span>
      <span aria-hidden className="text-sidebar-muted-foreground/60">
        ·
      </span>
      <span
        className={cn(
          "shrink-0",
          unseen ? UNSEEN_RESPONSE_PRESENTATION.className : TONE_CLASS[status.tone],
        )}
      >
        {unseen ? UNSEEN_RESPONSE_PRESENTATION.label : status.label}
      </span>
      {command !== null ? <RunningCommandChip command={command} /> : null}
    </span>
  );
}

/** A live process in the task's environment, named by its command (e.g. `bun dev`). */
function RunningCommandChip({ command }: { command: string }) {
  return (
    <span className="ms-auto flex min-w-0 max-w-[55%] items-center gap-1 rounded-md bg-info/10 px-1.5 py-px font-mono text-2xs text-info-foreground">
      <span aria-hidden className="relative flex size-1.5 shrink-0">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex size-1.5 rounded-full bg-current" />
      </span>
      <span className="min-w-0 truncate">{command}</span>
    </span>
  );
}

/** One repo of a multi-repo item, so each task is one click away. */
function WorkTaskMemberRow({
  member,
  active,
  command,
  onOpen,
  onContextMenu,
}: {
  member: WorkTaskItemMember;
  active: boolean;
  /** The command running in this repo, if any. */
  command: string | null;
  onOpen: (view: WorkTaskView) => void;
  onContextMenu: (event: MouseEvent) => void;
}) {
  const { view, unseen } = member;
  const status = WORK_TASK_STATUS_PRESENTATION[view.status];
  const label = unseen ? UNSEEN_RESPONSE_PRESENTATION.label : status.label;
  return (
    <li>
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        aria-label={`${member.label}, ${label}${command !== null ? `, running ${command}` : ""}`}
        onClick={() => onOpen(view)}
        onContextMenu={onContextMenu}
        className={cn(
          ROW_CLASS,
          "h-6 items-center",
          active ? "bg-sidebar-row-active text-sidebar-foreground" : IDLE_CLASS,
        )}
      >
        <RepoLine member={member} command={command} />
      </button>
    </li>
  );
}
