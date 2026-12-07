// merge-seam: routes
import { createFileRoute } from "@tanstack/react-router";

import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";
import { validateSettingsScopeSearch } from "../components/settings/settingsScope";
import { AutomationsPage } from "../merge/automations/AutomationsPage";

export const Route = createFileRoute("/_chat/automations")({
  validateSearch: (raw: Record<string, unknown>) => ({
    ...validateSettingsScopeSearch(raw),
    ...validateScheduledTasksSearch(raw),
  }),
  component: function AutomationsRoute() {
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <AutomationsPage
        search={search}
        onScopeChange={(next) =>
          void navigate({
            search: { project: next.project, machine: next.machine, checkout: next.checkout },
            replace: true,
          })
        }
      />
    );
  },
});
