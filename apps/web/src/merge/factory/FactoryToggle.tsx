import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { FactoryIcon } from "lucide-react";

import { Toggle } from "~/components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { useThreadWorkTask } from "../workTasks/state";
import { useFactoryCardAvailability } from "./FactoryStatusCard";
import { useFactoryCardStore } from "./store";

/** Top-bar toggle for the factory card; hidden outside a Work Task. */
export function FactoryToggle({ threadRef }: { threadRef: ScopedThreadRef }) {
  const view = useThreadWorkTask(threadRef);
  const { available } = useFactoryCardAvailability(view);
  const key = scopedThreadKey(threadRef);
  const open = useFactoryCardStore((s) => s.openByThreadKey[key] ?? false);
  const toggle = useFactoryCardStore((s) => s.toggle);
  if (view === null) return null;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex shrink-0" />}>
        <Toggle
          className="shrink-0 [-webkit-app-region:no-drag]"
          variant="ghost"
          size="sm"
          pressed={open}
          onPressedChange={() => toggle(key)}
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
