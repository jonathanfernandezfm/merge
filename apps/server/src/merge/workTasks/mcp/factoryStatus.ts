import type { FactoryStatusReport, WorkTaskFactoryStatus } from "@t3tools/contracts";

/** A report of the same stage keeps when the stage started, so the card can show time in it. */
export const nextFactoryStatus = (
  previous: WorkTaskFactoryStatus | undefined,
  report: FactoryStatusReport,
  now: string,
): WorkTaskFactoryStatus => ({
  ...report,
  stageStartedAt: previous?.stage === report.stage ? previous.stageStartedAt : now,
  updatedAt: now,
});
