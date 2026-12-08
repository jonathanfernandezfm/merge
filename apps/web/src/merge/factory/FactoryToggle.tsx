import type { ScopedThreadRef } from "@t3tools/contracts";
import { FactoryIcon } from "lucide-react";

import { Toggle } from "~/components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useThreadWorkTask } from "../workTasks/state";
import { useFactoryCardAvailability, useFactoryCardOpen } from "./FactoryStatusCard";
import { useFactoryCardStore } from "./store";

/** Top-bar toggle for the factory card; hidden outside a Work Task. */
export function FactoryToggle({ threadRef }: { threadRef: ScopedThreadRef }) {
  const view = useThreadWorkTask(threadRef);
  const { insight, available } = useFactoryCardAvailability(view);
  const open = useFactoryCardOpen(view, insight);
  const setOpen = useFactoryCardStore((s) => s.setOpen);
  if (view === null) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex shrink-0" />}>
        <Toggle
          className="shrink-0 [-webkit-app-region:no-drag]"
          variant="ghost"
          size="sm"
          pressed={open}
          onPressedChange={() => setOpen(view.key, !open)}
          aria-label="Factory status"
          disabled={!available}
        >
          <FactoryIcon className="size-4" />
        </Toggle>
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        {available ? "Factory status" : "Factory status needs a linked Azure DevOps work item"}
      </TooltipPopup>
    </Tooltip>
  );
}
