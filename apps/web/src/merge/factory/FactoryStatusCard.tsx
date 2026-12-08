import type { FactoryReviewRound, ScopedThreadRef, WorkTaskInsight } from "@t3tools/contracts";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  FactoryIcon,
  LoaderCircleIcon,
  PauseIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useComposerDraftStore } from "~/composerDraftStore";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { selectThreadPanelOpen, useRightPanelStore } from "~/rightPanelStore";
import { useOpenWorkTask } from "../workTasks/actions";
import type { WorkTaskView } from "../workTasks/logic";
import { useThreadWorkTask, useWorkTaskInsights } from "../workTasks/state";
import {
  buildRail,
  deriveAttentionFlags,
  type FactoryAction,
  factoryCardWorkItem,
  formatDuration,
  formatExpiry,
  type RailItem,
  resolveFactoryCardLayout,
  stageActions,
  timelineWindow,
} from "./logic";
import { useFactoryCardStore } from "./store";

export function useFactoryCardAvailability(view: WorkTaskView | null) {
  const insight = useWorkTaskInsights().get(view?.key ?? "");
  return { insight, available: factoryCardWorkItem(insight) !== null };
}

export function useFactoryCardOpen(
  view: WorkTaskView | null,
  insight: WorkTaskInsight | undefined,
) {
  const explicit = useFactoryCardStore((s) =>
    view === null ? undefined : s.openByTaskKey[view.key],
  );
  return explicit ?? insight?.factory?.state === "running";
}

export function useFactoryCardShown(threadRef: ScopedThreadRef | null) {
  const view = useThreadWorkTask(threadRef);
  const { insight, available } = useFactoryCardAvailability(view);
  const open = useFactoryCardOpen(view, insight);
  return open && available && view !== null;
}

export function MergeFactoryStatusCard({ threadRef }: { threadRef: ScopedThreadRef | null }) {
  const view = useThreadWorkTask(threadRef);
  const { insight, available } = useFactoryCardAvailability(view);
  const open = useFactoryCardOpen(view, insight);
  const detailsOpen = useRightPanelStore((s) =>
    selectThreadPanelOpen(s.threadPanelVisibilityByThreadKey, threadRef, "inline"),
  );
  const placement = useChatCanvas()?.detailsCardPlacement ?? null;
  // shortcut: inline placement only, upgrade with a popover variant if narrow windows need it.
  if (!open || !available || view === null || insight === undefined || placement === null) {
    return null;
  }
  return (
    <FactoryStatusCardBody
      threadRef={threadRef as ScopedThreadRef}
      view={view}
      insight={insight}
      detailsOpen={detailsOpen}
      placement={placement}
    />
  );
}

function FactoryStatusCardBody({
  threadRef,
  view,
  insight,
  detailsOpen,
  placement,
}: {
  threadRef: ScopedThreadRef;
  view: WorkTaskView;
  insight: WorkTaskInsight;
  detailsOpen: boolean;
  placement: NonNullable<ReturnType<typeof useChatCanvas>>["detailsCardPlacement"];
}) {
  const canvas = useChatCanvas();
  const ref = useRef<HTMLElement>(null);
  const [detailsBottom, setDetailsBottom] = useState<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the card below the details aside, a DOM node outside React state
  useLayoutEffect(() => {
    const aside = detailsOpen
      ? ref.current?.parentElement?.querySelector<HTMLElement>(
          '[data-thread-details-panel="inline"]',
        )
      : null;
    if (!aside) {
      setDetailsBottom(null);
      return;
    }
    const measure = () => setDetailsBottom(aside.offsetTop + aside.offsetHeight);
    measure();
    return observeResize(aside, measure);
  }, [detailsOpen]);

  const layout = resolveFactoryCardLayout({
    containerHeight: canvas?.container.height ?? 0,
    placementY: placement?.y ?? 0,
    detailsBottom: detailsOpen ? detailsBottom : null,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the details card or this one when the measured canvas height no longer fits them; no user action marks that moment
  useEffect(() => {
    if (layout.kind === "hide-details") {
      useRightPanelStore.getState().setThreadPanelOpen(threadRef, "inline", false);
    } else if (layout.kind === "close") {
      useFactoryCardStore.getState().setOpen(view.key, false);
    }
  }, [layout.kind, threadRef, view.key]);

  if (placement === null || layout.kind !== "show") return null;

  return (
    <aside
      ref={ref}
      data-factory-status-card
      aria-label="Factory status"
      className="dropdown-glass absolute isolate z-20 flex flex-col overflow-hidden rounded-2xl text-xs"
      style={{
        right: placement.right,
        top: layout.top,
        width: placement.width,
        maxHeight: layout.maxHeight,
      }}
    >
      <CardHeader insight={insight} />
      <ScrollArea scrollFade className="min-h-0">
        <Timeline insight={insight} />
        <Footer view={view} insight={insight} />
      </ScrollArea>
    </aside>
  );
}

function openExternal(url: string) {
  void readLocalApi()?.shell.openExternal(url);
}

const RUN_STATE_PRESENTATION = {
  running: { label: "Running", className: "bg-info/12 text-info-foreground" },
  stopped: { label: "Needs you", className: "bg-destructive/12 text-destructive-foreground" },
  done: { label: "Done", className: "bg-success/12 text-success-foreground" },
} as const;

function CardHeader({ insight }: { insight: WorkTaskInsight }) {
  const factory = insight.factory;
  const run = factory ? RUN_STATE_PRESENTATION[factory.state] : null;
  return (
    <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
      <FactoryIcon aria-hidden className="size-3.5 text-muted-foreground" />
      <h2 className="font-medium text-sm">Factory</h2>
      {run !== null ? (
        <span className={cn("ms-auto rounded-full px-2 py-0.5 font-medium", run.className)}>
          {run.label}
        </span>
      ) : null}
    </div>
  );
}

const FADE = "1.75rem";

function Timeline({ insight }: { insight: WorkTaskInsight }) {
  const factory = insight.factory;
  const [expanded, setExpanded] = useState(false);
  const [now] = useState(() => Date.now());
  const rail = buildRail(factory);
  if (!factory || rail.length === 0) {
    return (
      <p className="px-3 pb-3 text-muted-foreground">
        No report yet. The factory shows its progress here once it starts.
      </p>
    );
  }
  const view = timelineWindow(rail, expanded);
  const hidden = view.hiddenBefore + view.hiddenAfter;
  const mask = `linear-gradient(to bottom, ${view.hiddenBefore > 0 ? `transparent, black ${FADE}` : "black"}, ${view.hiddenAfter > 0 ? `black calc(100% - ${FADE}), transparent` : "black"})`;
  return (
    <div className="px-3 pb-2">
      <ol
        aria-label="Factory steps"
        className="-ms-1.5 flex flex-col ps-1.5"
        style={hidden > 0 ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      >
        {view.items.map((item, index) => (
          <TimelineStep
            key={item.stage}
            item={item}
            factory={factory}
            insight={insight}
            now={now}
            last={index === view.items.length - 1}
          />
        ))}
      </ol>
      {hidden > 0 || expanded ? (
        <Button
          size="micro"
          variant="ghost-muted"
          className="ms-5"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show fewer steps" : `Show all ${rail.length} steps`}
        </Button>
      ) : null}
    </div>
  );
}

function StepMarker({ item, stopped }: { item: RailItem; stopped: boolean }) {
  if (item.state === "done") {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-success/15 text-success-foreground">
        <CheckIcon className="size-2.5" strokeWidth={3} />
      </span>
    );
  }
  if (item.state === "current") {
    return stopped ? (
      <span className="flex size-4 items-center justify-center rounded-full bg-destructive/15 text-destructive-foreground ring-4 ring-destructive/8">
        <PauseIcon className="size-2.5" strokeWidth={3} />
      </span>
    ) : (
      <span className="flex size-4 items-center justify-center rounded-full bg-info/15 text-info-foreground ring-4 ring-info/8">
        <LoaderCircleIcon className="size-3 animate-spin motion-reduce:animate-none" />
      </span>
    );
  }
  return (
    <span className="flex size-4 items-center justify-center rounded-full bg-muted text-muted-foreground/70">
      <ClockIcon className="size-2.5" />
    </span>
  );
}

function TimelineStep({
  item,
  factory,
  insight,
  now,
  last,
}: {
  item: RailItem;
  factory: NonNullable<WorkTaskInsight["factory"]>;
  insight: WorkTaskInsight;
  now: number;
  last: boolean;
}) {
  const current = item.state === "current";
  const stopped = factory.state === "stopped";
  const rounds = item.stage === "review" ? (factory.rounds ?? []) : [];
  const [roundsOpen, setRoundsOpen] = useState(current);
  return (
    <li
      aria-current={current ? "step" : undefined}
      className="relative grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5"
    >
      {last ? null : (
        <span
          aria-hidden
          className={cn(
            "absolute top-5 bottom-0 left-[calc(0.5rem-0.5px)] w-px",
            item.state === "done" ? "bg-success/30" : "bg-border",
          )}
        />
      )}
      <span className="relative flex h-6 items-center">
        <StepMarker item={item} stopped={stopped && current} />
      </span>
      <div className={cn("flex min-w-0 flex-col", last ? "pb-0" : "pb-1")}>
        <div className="flex h-6 items-center gap-2">
          <span
            className={cn(
              "truncate",
              current && "font-medium text-foreground",
              item.state === "done" && "text-muted-foreground",
              item.state === "upcoming" && "text-muted-foreground/70",
            )}
          >
            {item.label}
          </span>
          {rounds.length > 0 && !current ? (
            <Button
              size="micro"
              variant="ghost-muted"
              aria-expanded={roundsOpen}
              onClick={() => setRoundsOpen((value) => !value)}
            >
              {rounds.length === 1 ? "1 round" : `${rounds.length} rounds`}
              <ChevronDownIcon className={cn("transition-transform", roundsOpen && "rotate-180")} />
            </Button>
          ) : null}
          {current && factory.state !== "done" ? (
            <span className="ms-auto shrink-0 text-muted-foreground tabular-nums">
              {formatDuration(factory.stageStartedAt, now)}
            </span>
          ) : null}
        </div>
        {current ? <Attention insight={insight} /> : null}
        {rounds.length > 0 && (current || roundsOpen) ? <Rounds rounds={rounds} /> : null}
      </div>
    </li>
  );
}

function Attention({ insight }: { insight: WorkTaskInsight }) {
  const flags = deriveAttentionFlags(insight);
  if (flags.length === 0) return null;
  return (
    <ul aria-label="Needs attention" className="mb-1.5 flex flex-col gap-1 leading-snug">
      {flags.map((flag) => (
        <li key={flag.id} className="flex gap-1.5 text-foreground/90">
          <TriangleAlertIcon
            aria-hidden
            className={cn(
              "mt-0.5 size-3 shrink-0",
              flag.tone === "destructive"
                ? "text-destructive-foreground"
                : "text-warning-foreground",
            )}
          />
          <span>{flag.text}</span>
        </li>
      ))}
    </ul>
  );
}

const SEVERITIES = [
  { key: "blocking", label: "blocking", className: "bg-destructive-foreground" },
  { key: "recommended", label: "recommended", className: "bg-warning-foreground" },
  { key: "nit", label: "nits", className: "bg-success-foreground" },
] as const;

function Rounds({ rounds }: { rounds: readonly FactoryReviewRound[] }) {
  return (
    <ul aria-label="Review rounds" className="mb-1.5 flex flex-col gap-0.5">
      {rounds.map((round) => (
        <li key={round.round} className="flex items-center gap-2.5 text-muted-foreground">
          <span className="shrink-0">Round {round.round}</span>
          <span className="flex items-center gap-2 tabular-nums">
            {SEVERITIES.map((severity) => (
              <span key={severity.key} className="flex items-center gap-1">
                <span aria-hidden className={cn("size-1.5 rounded-full", severity.className)} />
                <span className="text-foreground">{round[severity.key]}</span>
                <span className="sr-only">{severity.label}</span>
              </span>
            ))}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={<span className="ms-auto flex shrink-0 items-center gap-2 tabular-nums" />}
            >
              <span className="flex items-center gap-0.5">
                <CheckIcon aria-hidden className="size-3 text-success-foreground" />
                {round.fixed}
              </span>
              {round.rejected > 0 ? (
                <span className="flex items-center gap-0.5">
                  <XIcon aria-hidden className="size-3" />
                  {round.rejected}
                </span>
              ) : null}
            </TooltipTrigger>
            <TooltipPopup side="bottom">
              {round.fixed} fixed, {round.rejected} rejected as not an issue
            </TooltipPopup>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

function Footer({ view, insight }: { view: WorkTaskView; insight: WorkTaskInsight }) {
  const environments = insight.environments ?? { reviewStack: null, por: null };
  const actions = stageActions(insight);
  return (
    <div className="flex flex-col gap-2 border-t border-border/60 px-3 py-2.5">
      <Environments environments={environments} />
      <Actions view={view} primary={actions.primary} more={actions.more} />
    </div>
  );
}

function EnvironmentChip({
  label,
  detail,
  ready,
  url,
}: {
  label: string;
  detail: string;
  ready: boolean;
  url: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button size="xs" variant="outline" onClick={() => openExternal(url)} />}
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 rounded-full",
            ready ? "bg-success-foreground" : "bg-warning-foreground",
          )}
        />
        {label}
        <ArrowUpRightIcon className="text-muted-foreground" />
      </TooltipTrigger>
      <TooltipPopup side="bottom">{detail}</TooltipPopup>
    </Tooltip>
  );
}

function Environments({
  environments,
}: {
  environments: NonNullable<WorkTaskInsight["environments"]>;
}) {
  const [now] = useState(() => Date.now());
  const { reviewStack, por } = environments;
  if (!reviewStack && !por) return null;
  const porExpiry = por ? formatExpiry(por.expiresAt, now) : null;
  return (
    <div aria-label="Environments" className="flex flex-wrap gap-1.5">
      {reviewStack ? (
        <EnvironmentChip
          label="Review stack"
          ready={reviewStack.built}
          url={reviewStack.url}
          detail={`${reviewStack.name}: ${reviewStack.built ? "built and ready" : "not built yet"}`}
        />
      ) : null}
      {por ? (
        <EnvironmentChip
          label={porExpiry === "Expired" ? "POR expired" : "POR"}
          ready={porExpiry !== "Expired"}
          url={por.url}
          detail={`${por.tenant}: ${porExpiry}`}
        />
      ) : null}
    </div>
  );
}

function Actions({
  view,
  primary,
  more,
}: {
  view: WorkTaskView;
  primary: readonly FactoryAction[];
  more: readonly FactoryAction[];
}) {
  const openWorkTask = useOpenWorkTask();
  const setPrompt = useComposerDraftStore((s) => s.setPrompt);
  const latest = view.latestThread;
  const prefill = (prompt: string) => {
    if (latest === null) return;
    setPrompt({ environmentId: view.task.environmentId, threadId: latest.id }, prompt);
    openWorkTask(view);
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {primary.map((action) => (
        <Button
          key={action.id}
          size="xs"
          variant="secondary"
          disabled={latest === null}
          onClick={() => prefill(action.prompt)}
        >
          {action.label}
        </Button>
      ))}
      {more.length > 0 ? (
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="xs"
                variant="ghost-muted"
                disabled={latest === null}
                aria-label="More factory actions"
              />
            }
          >
            {primary.length === 0 ? "Actions" : "More"}
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuPopup align="start">
            {more.map((action) => (
              <MenuItem key={action.id} onClick={() => prefill(action.prompt)}>
                {action.label}
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      ) : null}
    </div>
  );
}
