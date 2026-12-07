import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ScheduledTaskId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { T, useGT, Var } from "gt-react";
import { CalendarClockIcon, PlusIcon } from "lucide-react";

import {
  ScheduledTasksSettings,
  scheduledTasksListAtom,
  type ScheduledTasksFrame,
} from "~/components/settings/ScheduledTasksSettings";
import { matchesScheduledTaskScope } from "~/components/settings/scheduledTasksSettings.logic";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "~/components/settings/SettingsScopeContext";
import {
  EnvironmentScopeMenu,
  ProjectScopeMenu,
  type SettingsScopeMenuProps,
} from "~/components/settings/SettingsScopeSentence";
import type { SettingsScopeSearch } from "~/components/settings/settingsScope";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { environmentIdsKey } from "~/state/environmentAtomList";
import { useEnvironments } from "~/state/environments";

export interface AutomationsSearch extends SettingsScopeSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly taskId?: ScheduledTaskId | undefined;
}

/** Scheduled tasks as a main-area page; the list and editor are the settings ones. */
export function AutomationsPage({
  search,
  onScopeChange,
}: {
  readonly search: AutomationsSearch;
  readonly onScopeChange: (next: SettingsScopeSearch) => void;
}) {
  return (
    <SettingsScopeProvider
      search={{ project: search.project, machine: search.machine, checkout: search.checkout }}
      onChange={onScopeChange}
    >
      <ScheduledTasksSettings
        environmentId={search.environmentId}
        taskId={search.taskId}
        renderFrame={(frame) => <AutomationsFrame frame={frame} />}
      />
    </SettingsScopeProvider>
  );
}

function AutomationsFrame({ frame }: { readonly frame: ScheduledTasksFrame }) {
  const gt = useGT();
  const { environments } = useSettingsScope();
  const listing = useAutomationsListing();
  return (
    <SidebarInset
      {...workspaceAreaProps("automations", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Automations breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, list of scheduled tasks">Automations</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="min-w-0 flex-1" />
          <div
            className="flex items-center gap-1 [-webkit-app-region:no-drag]"
            data-workspace-titlebar-controls
          >
            <Button size="sm" disabled={frame.create.disabled} onClick={frame.create.onCreate}>
              <PlusIcon />
              <T>New automation</T>
            </Button>
          </div>
        </WorkspacePageHeader>
        <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          <WorkspacePageContainer className="min-h-full">
            {environments.length > 0 ? <AutomationsScopeSentence /> : null}
            {listing === "empty" || listing === "filtered-empty" ? (
              <AutomationsEmpty filtered={listing === "filtered-empty"} create={frame.create} />
            ) : (
              frame.list
            )}
          </WorkspacePageContainer>
        </div>
      </div>
      {frame.editor}
    </SidebarInset>
  );
}

/**
 * `empty` once every connected environment answered with no tasks in scope. Anything still loading
 * or failing stays `list`, so the shared list keeps showing its skeletons and errors.
 */
function useAutomationsListing(): "list" | "empty" | "filtered-empty" {
  const { scope, environments } = useSettingsScope();
  const connectedIds = environments.flatMap((environment) =>
    environment.connection.phase === "connected" && environment.serverConfig !== null
      ? [environment.environmentId]
      : [],
  );
  const queries = useAtomValue(scheduledTasksListAtom(environmentIdsKey(connectedIds)));
  if (scope.kind === "unavailable" || connectedIds.length === 0) return "list";
  let matching = 0;
  for (const [index, query] of queries.entries()) {
    if (query._tag === "Failure") return "list";
    const data = AsyncResult.getOrElse(query, () => null);
    if (data === null) return "list";
    const environmentId = connectedIds[index]!;
    matching += data.tasks.filter((task) =>
      matchesScheduledTaskScope(scope, environmentId, task.projectId),
    ).length;
  }
  if (matching > 0) return "list";
  return scope.kind === "all" ? "empty" : "filtered-empty";
}

function AutomationsScopeSentence() {
  const scope = useSettingsScope();
  const { environments } = useEnvironments();
  const props: SettingsScopeMenuProps = {
    value: scope.search,
    singleEnvironment: false,
    groups: scope.groups,
    environments,
    onChange: scope.selectScope,
  };
  const project = <ProjectScopeMenu {...props} />;
  const environment = <EnvironmentScopeMenu {...props} />;
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 px-3 text-sm text-muted-foreground sm:px-4">
      {scope.search.machine ? (
        <T context="automations filter sentence; each variable is a menu">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="shrink-0">Showing automations for</span>
            <Var>{project}</Var>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="shrink-0">on</span>
            <Var>{environment}</Var>
          </span>
        </T>
      ) : (
        <T context="automations filter sentence; each variable is a menu">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="shrink-0">Showing automations for</span>
            <Var>{project}</Var>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="shrink-0">across</span>
            <Var>{environment}</Var>
          </span>
        </T>
      )}
    </p>
  );
}

function AutomationsEmpty({
  filtered,
  create,
}: {
  readonly filtered: boolean;
  readonly create: ScheduledTasksFrame["create"];
}) {
  const { selectScope } = useSettingsScope();
  return (
    <div className="flex flex-1 rounded-xl border border-dashed border-border/70">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CalendarClockIcon />
          </EmptyMedia>
          <EmptyTitle>
            {filtered ? <T>No automations match</T> : <T>No automations yet</T>}
          </EmptyTitle>
          <EmptyDescription>
            {filtered ? (
              <T>None run for this project or environment. Show all to see every automation.</T>
            ) : (
              <T>
                Run a prompt on a schedule or whenever a webhook arrives. Each run starts or
                continues a thread.
              </T>
            )}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          {filtered ? (
            <Button variant="outline" size="sm" onClick={() => selectScope({})}>
              <T>Show all</T>
            </Button>
          ) : null}
          <Button size="sm" disabled={create.disabled} onClick={create.onCreate}>
            <PlusIcon />
            <T>New automation</T>
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
