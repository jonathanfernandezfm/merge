import type { ServerProvider } from "@t3tools/contracts";

export interface UsagePeak {
  readonly usedPercent: number;
  readonly providerLabel: string;
  readonly windowLabel: string;
}

/** The most used limit window across enabled providers, for the rail's usage ring. */
export function usagePeak(providers: ReadonlyArray<ServerProvider>): UsagePeak | null {
  let peak: UsagePeak | null = null;
  for (const provider of providers) {
    if (!provider.enabled) continue;
    for (const window of provider.usageLimits?.windows ?? []) {
      const usedPercent = Math.round(Math.max(0, Math.min(100, window.usedPercent)));
      if (peak !== null && usedPercent <= peak.usedPercent) continue;
      peak = {
        usedPercent,
        providerLabel: provider.displayName ?? String(provider.driver),
        windowLabel: window.label,
      };
    }
  }
  return peak;
}
