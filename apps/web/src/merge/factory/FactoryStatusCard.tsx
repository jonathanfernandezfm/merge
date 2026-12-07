import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef, WorkTaskInsight, WorkTaskWorkItem } from "@t3tools/contracts";
import { ExternalLinkIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { useChatCanvas } from "~/components/chat/ChatCanvasContext";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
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
  FACTORY_ACTIONS,
  factoryCardWorkItem,
  formatDuration,
} from "./logic";
import { useFactoryCardStore } from "./store";

const GAP = 8;
const BOTTOM_MARGIN = 12;

export function useFactoryCardAvailability(view: WorkTaskView | null) {
  const insight = useWorkTaskInsights().get(view?.key ?? "");
  return { insight, available: factoryCardWorkItem(insight) !== null };
}

export function MergeFactoryStatusCard({ threadRef }: { threadRef: ScopedThreadRef | null }) {
  const view = useThreadWorkTask(threadRef);
  const { insight, available } = useFactoryCardAvailability(view);
  const open = useFactoryCardStore((s) =>
    threadRef === null ? false : (s.openByThreadKey[scopedThreadKey(threadRef)] ?? false),
  );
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
      view={view}
      insight={insight}
      detailsOpen={detailsOpen}
      placement={placement}
    />
  );
}

function FactoryStatusCardBody({
  view,
  insight,
  detailsOpen,
  placement,
}: {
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

  if (placement === null) return null;
  const top = detailsBottom === null ? placement.y : detailsBottom + GAP;
  const maxHeight = Math.max(120, (canvas?.container.height ?? 0) - top - BOTTOM_MARGIN);
  const workItem = insight.workItem as WorkTaskWorkItem;

  return (
    <aside
      ref={ref}
      data-factory-status-card
      aria-label="Factory status"
      className="absolute z-20"
      style={{ right: placement.right, top, width: placement.width, maxHeight }}
    >
      <div className="dropdown-glass isolate grid max-h-full grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl">
        <ScrollArea className="min-h-0">
          <div className="flex flex-col gap-3 p-3 text-xs">
            <CardHeader view={view} insight={insight} workItem={workItem} />
            <Rail insight={insight} />
            <Attention insight={insight} />
            <Rounds insight={insight} />
            <Environments insight={insight} />
            <Actions view={view} workItem={workItem} />
          </div>
        </ScrollArea>
      </div>
    </aside>
  );
}

function openExternal(url: string) {
  void readLocalApi()?.shell.openExternal(url);
}

function CardHeader({
  view,
  insight,
  workItem,
}: {
  view: WorkTaskView;
  insight: WorkTaskInsight;
  workItem: WorkTaskWorkItem;
}) {
  const pr = view.pullRequest;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-2">
        <span className="font-medium text-muted-foreground">#{workItem.id}</span>
        <span className="min-w-0 flex-1 font-medium text-sm">{workItem.title}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        <span>{workItem.state}</span>
        {workItem.sprint !== null ? <span>{workItem.sprint}</span> : null}
        {pr !== null ? (
          <button
            type="button"
            className="text-foreground hover:underline"
            onClick={() => openExternal(pr.url)}
          >
            PR #{pr.number} · {insight.pullRequest?.isDraft ? "draft" : "active"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-medium text-muted-foreground uppercase tracking-wide">{title}</h3>
      {children}
    </section>
  );
}

function Rail({ insight }: { insight: WorkTaskInsight }) {
  const { factory } = insight;
  const [now] = useState(() => Date.now());
  const rail = buildRail(factory);
  if (!factory || rail.length === 0) {
    return <p className="text-muted-foreground">The factory has not reported yet.</p>;
  }
  const stopped = factory.state === "stopped";
  return (
    <Section title={factory.state === "done" ? "Done" : stopped ? "Stopped" : "Running"}>
      <ol className="flex flex-wrap gap-1">
        {rail.map((item) => (
          <li
            key={item.stage}
            aria-current={item.state === "current" ? "step" : undefined}
            className={cn(
              "rounded-full border px-2 py-0.5",
              item.state === "done" && "border-transparent bg-muted text-muted-foreground",
              item.state === "upcoming" && "border-border text-muted-foreground/60",
              item.state === "current" &&
                (stopped
                  ? "border-destructive/40 bg-destructive/10 text-destructive-foreground"
                  : "border-primary/40 bg-primary/10 text-foreground"),
            )}
          >
            {item.label}
            {item.state === "current" && factory.state !== "done"
              ? ` · ${formatDuration(factory.stageStartedAt, now)}`
              : ""}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function Attention({ insight }: { insight: WorkTaskInsight }) {
  const flags = deriveAttentionFlags(insight);
  if (flags.length === 0) return null;
  return (
    <Section title="Needs attention">
      <ul className="flex flex-col gap-0.5">
        {flags.map((flag) => (
          <li
            key={flag.id}
            className={
              flag.tone === "destructive"
                ? "text-destructive-foreground"
                : "text-warning-foreground"
            }
          >
            {flag.text}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Rounds({ insight }: { insight: WorkTaskInsight }) {
  const rounds = insight.factory?.rounds;
  if (!rounds || rounds.length === 0) return null;
  return (
    <Section title="Review rounds">
      <ul className="flex flex-col gap-0.5">
        {rounds.map((round) => (
          <li key={round.round} className="flex gap-2">
            <span className="text-muted-foreground">Round {round.round}</span>
            <span>
              🔴 {round.blocking} 🟡 {round.recommended} 🟢 {round.nit}
            </span>
            <span className="text-muted-foreground">
              fixed {round.fixed} · rejected {round.rejected}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Environments({ insight }: { insight: WorkTaskInsight }) {
  const { reviewStack, por } = insight.environments ?? { reviewStack: null, por: null };
  if (!reviewStack && !por) return null;
  return (
    <Section title="Environments">
      <ul className="flex flex-col gap-0.5">
        {reviewStack ? (
          <li>
            <button
              type="button"
              className="hover:underline"
              onClick={() => openExternal(reviewStack.url)}
            >
              Review stack {reviewStack.name}
            </button>
            <span className="text-muted-foreground">
              {" "}
              · {reviewStack.built ? "built" : "not built"}
            </span>
          </li>
        ) : null}
        {por ? (
          <li>
            <button type="button" className="hover:underline" onClick={() => openExternal(por.url)}>
              POR {por.tenant}
            </button>
            <span className="text-muted-foreground">
              {" "}
              ·{" "}
              {por.expiresAt === null
                ? "no expiry"
                : `expires ${new Date(por.expiresAt).toLocaleDateString()}`}
            </span>
          </li>
        ) : null}
      </ul>
    </Section>
  );
}

function Actions({ view, workItem }: { view: WorkTaskView; workItem: WorkTaskWorkItem }) {
  const openWorkTask = useOpenWorkTask();
  const setPrompt = useComposerDraftStore((s) => s.setPrompt);
  const latest = view.latestThread;
  const prefill = (prompt: string) => {
    if (latest === null) return;
    setPrompt({ environmentId: view.task.environmentId, threadId: latest.id }, prompt);
    openWorkTask(view);
  };
  return (
    <Section title="Actions">
      <div className="flex flex-wrap gap-1">
        {FACTORY_ACTIONS.map((action) => (
          <Button
            key={action.id}
            size="xs"
            variant="outline"
            disabled={latest === null}
            onClick={() => prefill(action.prompt)}
          >
            {action.label}
          </Button>
        ))}
        {workItem.url !== null ? (
          <Button size="xs" variant="ghost" onClick={() => openExternal(workItem.url as string)}>
            Open in ADO <ExternalLinkIcon />
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
