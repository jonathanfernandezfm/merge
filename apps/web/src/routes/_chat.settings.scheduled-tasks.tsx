import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateScheduledTasksSearch } from "../components/settings/scheduledTasksSettings.logic";

// merge-seam: automations (scheduled tasks live on the /automations page; old links land there)
export const Route = createFileRoute("/_chat/settings/scheduled-tasks")({
  validateSearch: validateScheduledTasksSearch,
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/automations",
      search: {
        environmentId: search.environmentId,
        taskId: search.taskId,
        project: search.project,
        machine: search.machine,
        checkout: search.checkout,
      },
      replace: true,
    });
  },
});
