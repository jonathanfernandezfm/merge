import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ChartNoAxesColumnIcon,
  FolderPlusIcon,
  MessagesSquareIcon,
  SettingsIcon,
  SquareKanbanIcon,
  ZapIcon,
} from "lucide-react";
import { memo, type MouseEvent, type ReactNode } from "react";

import { IssueGlyph } from "~/components/issue/issuePresentation";
import { readIssueListPreferences } from "~/components/issue/issueListPreferences";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import {
  isAppModalPage,
  useCloseAppModal,
  useNavigateToMainApp,
} from "~/components/sidebar/mainAppLocation";
import { SidebarMenuButton, useSidebarMobile } from "~/components/ui/sidebar";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useHiddenNavigationEntries } from "~/hooks/useHiddenNavigationEntries";
import { cn } from "~/lib/utils";
import {
  useIssuesSupported,
  usePrimaryEnvironmentId,
  usePullRequestsSupported,
} from "~/state/environments";
import { hasMcpFailuresAtom } from "~/state/presentation";
import { primaryServerProvidersAtom } from "~/state/server";
import { useFolderColors } from "../folders/colors";
import { openNewFolderDialog } from "../folders/FolderDialogs";
import { openFolderContextMenu } from "../folders/folderMenu";
import { FolderGlyph } from "../folders/FolderGlyph";
import { useFolderEnvironments } from "../folders/state";
import { useActiveWorkTaskKey } from "../workTasks/SidebarWorkTasks";
import { RailBadge, useRailBadges, type RailBadgeSpec } from "./railBadges";
import { useSidebarView } from "./state";
import { useThreadsLanding } from "./useThreadsLanding";
import { usagePeak, type UsagePeak } from "./usagePeak";
import { sameSidebarView, type SidebarView } from "./view";

/** Owned by the Automations page; the rail only links to it. */
const AUTOMATIONS_PATH = "/automations";

type RailPage = "pull-requests" | "issues" | "automations" | "usage" | "settings";

function railPageOf(pathname: string): RailPage | null {
  if (pathname === "/pull-requests") return "pull-requests";
  if (pathname === "/issues") return "issues";
  if (pathname === AUTOMATIONS_PATH || pathname.startsWith(`${AUTOMATIONS_PATH}/`)) {
    return "automations";
  }
  if (pathname === "/usage") return "usage";
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return "settings";
  return null;
}

/** Keyboard context-menu keys fire `contextmenu` at 0,0; anchor those to the button instead. */
function menuPosition(event: MouseEvent<HTMLElement>) {
  if (event.clientX !== 0 || event.clientY !== 0) return { x: event.clientX, y: event.clientY };
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: rect.right + 4, y: rect.top };
}

function RailButton({
  label,
  active = false,
  disabled = false,
  onClick,
  onContextMenu,
  badge = null,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  badge?: RailBadgeSpec | null;
  children: ReactNode;
}) {
  return (
    <li className="flex shrink-0">
      <SharedTooltipTrigger
        side="right"
        label={label}
        render={
          <SidebarMenuButton
            size="icon"
            type="button"
            className="relative"
            aria-label={label}
            aria-current={active ? "page" : undefined}
            isActive={active}
            disabled={disabled}
            onClick={onClick}
            onContextMenu={onContextMenu}
          />
        }
      >
        {children}
        {badge === null ? null : <RailBadge badge={badge} />}
      </SharedTooltipTrigger>
    </li>
  );
}

const RING_RADIUS = 10.25;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function UsageRing({ peak }: { peak: UsagePeak | null }) {
  const used = peak?.usedPercent ?? 0;
  return (
    <span className="relative flex size-6 items-center justify-center">
      {peak === null ? null : (
        <svg aria-hidden viewBox="0 0 24 24" className="absolute inset-0 size-6 -rotate-90">
          <circle
            cx="12"
            cy="12"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="1.5"
            className="stroke-current opacity-15"
          />
          <circle
            cx="12"
            cy="12"
            r={RING_RADIUS}
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray={`${(used / 100) * RING_LENGTH} ${RING_LENGTH}`}
            className={cn(
              used >= 90 ? "stroke-error" : used >= 70 ? "stroke-warning" : "stroke-success",
            )}
          />
        </svg>
      )}
      <ChartNoAxesColumnIcon aria-hidden className={peak === null ? "size-4" : "size-3"} />
    </span>
  );
}

/**
 * The navigation rail at the sidebar's leading edge: which list the sidebar shows (Threads,
 * Work Tasks, a folder), Automations, and Pull requests, Issues, Usage and Settings at the bottom.
 */
export const MergeNavRail = memo(function MergeNavRail({
  scopedProjectKeys,
}: {
  scopedProjectKeys: ReadonlySet<string> | null;
}) {
  const navigate = useNavigate();
  const router = useRouter();
  const navigateToMainApp = useNavigateToMainApp();
  const closeAppModal = useCloseAppModal();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { view, setView, folderViews, workTasksEnabled } = useSidebarView(scopedProjectKeys);
  const badges = useRailBadges(folderViews, workTasksEnabled);
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const { colorOf, setFolderColor } = useFolderColors();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const folderEnvironments = useFolderEnvironments();
  const createFolderIn =
    primaryEnvironmentId !== null && folderEnvironments.includes(primaryEnvironmentId)
      ? primaryEnvironmentId
      : (folderEnvironments[0] ?? null);
  const peak = usagePeak(useAtomValue(primaryServerProvidersAtom));
  // Guards a branch without the Automations page; the button stays, disabled.
  const automationsAvailable = AUTOMATIONS_PATH in router.routesByPath;
  const page = railPageOf(pathname);
  const onWorkTask = useActiveWorkTaskKey() !== null;
  const threadsLanding = useThreadsLanding(scopedProjectKeys);

  const leavePage = () => {
    if (isAppModalPage(pathname)) void closeAppModal();
    else void navigateToMainApp();
  };
  const pickView = (next: SidebarView) => {
    // Picking the open folder again goes back to Threads.
    setView(
      page === null && sameSidebarView(next, view) && next.kind === "folder"
        ? { kind: "threads" }
        : next,
    );
    if (page !== null) leavePage();
    else if (next.kind === "threads" && onWorkTask && threadsLanding !== null) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: threadsLanding.environmentId, threadId: threadsLanding.id },
      });
    }
  };
  const openPage = (target: RailPage, go: () => void) => {
    if (isMobile) setOpenMobile(false);
    if (page === target) leavePage();
    else go();
  };
  const viewActive = (candidate: SidebarView) => page === null && sameSidebarView(candidate, view);

  return (
    <nav
      aria-label="Navigation"
      className="flex w-11 shrink-0 flex-col items-center border-e border-sidebar-border/70 pt-1 pb-2"
    >
      <ul className="flex flex-col items-center gap-1">
        {workTasksEnabled ? (
          <RailButton
            label="Work tasks"
            active={viewActive({ kind: "work-tasks" })}
            badge={badges.workTasks}
            onClick={() => pickView({ kind: "work-tasks" })}
          >
            <SquareKanbanIcon />
          </RailButton>
        ) : null}
        <RailButton
          label="Threads"
          active={viewActive({ kind: "threads" })}
          badge={badges.threads}
          onClick={() => pickView({ kind: "threads" })}
        >
          <MessagesSquareIcon />
        </RailButton>
        <RailButton
          label={automationsAvailable ? "Automations" : "Automations are not available yet"}
          active={page === "automations"}
          disabled={!automationsAvailable}
          badge={badges.automations}
          onClick={() =>
            openPage(
              "automations",
              () =>
                void router.navigate({ to: AUTOMATIONS_PATH } as Parameters<typeof navigate>[0]),
            )
          }
        >
          <ZapIcon />
        </RailButton>
      </ul>
      {folderViews.length > 0 || createFolderIn !== null ? (
        <>
          <div aria-hidden className="my-2 h-px w-5 shrink-0 bg-sidebar-border" />
          <ul
            aria-label="Folders"
            className="flex min-h-0 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]"
          >
            {folderViews.map(({ key, folder, threads }) => {
              const color = colorOf(key);
              return (
                <RailButton
                  key={key}
                  label={`${folder.title} (${threads.length})`}
                  active={viewActive({ kind: "folder", key })}
                  badge={badges.folders.get(key) ?? null}
                  onClick={() => pickView({ kind: "folder", key })}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    void openFolderContextMenu({
                      folder,
                      color,
                      position: menuPosition(event),
                      onColor: (next) => setFolderColor(key, next),
                    });
                  }}
                >
                  <span className="flex size-4 items-center justify-center">
                    <FolderGlyph color={color} className="size-4" />
                  </span>
                </RailButton>
              );
            })}
            {createFolderIn !== null ? (
              <RailButton label="New folder" onClick={() => openNewFolderDialog(createFolderIn)}>
                <FolderPlusIcon className="opacity-70" />
              </RailButton>
            ) : null}
          </ul>
        </>
      ) : null}
      <div className="min-h-2 flex-1" />
      <ul className="flex flex-col items-center gap-1">
        {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
          <RailButton
            label="Pull requests"
            active={page === "pull-requests"}
            onClick={() =>
              openPage(
                "pull-requests",
                () =>
                  void navigate({ to: "/pull-requests", search: readPullRequestListPreferences() }),
              )
            }
          >
            <PullRequestGlyph.pullRequest />
          </RailButton>
        ) : null}
        {issuesSupported && !hiddenEntries.includes("issues") ? (
          <RailButton
            label="Issues"
            active={page === "issues"}
            onClick={() =>
              openPage(
                "issues",
                () => void navigate({ to: "/issues", search: readIssueListPreferences() }),
              )
            }
          >
            <IssueGlyph.issue />
          </RailButton>
        ) : null}
        {!hiddenEntries.includes("usage") ? (
          <RailButton
            label={
              peak === null
                ? "Usage"
                : `Usage: ${peak.usedPercent}% of ${peak.providerLabel} ${peak.windowLabel} used`
            }
            active={page === "usage"}
            onClick={() => openPage("usage", () => void navigate({ to: "/usage" }))}
          >
            <UsageRing peak={peak} />
          </RailButton>
        ) : null}
        <RailButton
          label="Settings"
          active={page === "settings"}
          badge={hasMcpFailures ? { kind: "dot", tone: "warning" } : null}
          onClick={() => openPage("settings", () => void navigate({ to: "/settings" }))}
        >
          <SettingsIcon />
        </RailButton>
      </ul>
    </nav>
  );
});
