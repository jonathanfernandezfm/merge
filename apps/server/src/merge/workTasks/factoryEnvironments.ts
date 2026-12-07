import * as NodeOS from "node:os";

import type { WorkTaskEnvironments } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Config from "effect/Config";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { lookup } from "../workspaceGuard.ts";

interface PorRegistryEntry {
  readonly tenant?: unknown;
  readonly host?: unknown;
  readonly expiresAt?: unknown;
}

/** POR entry for a work item, keyed by its id in the factory's registry. */
export const porFromRegistry = (
  registry: unknown,
  workItemId: number,
): WorkTaskEnvironments["por"] => {
  if (typeof registry !== "object" || registry === null) return null;
  const entry = (registry as Record<string, PorRegistryEntry | undefined>)[String(workItemId)];
  if (typeof entry?.tenant !== "string" || typeof entry.host !== "string") return null;
  return {
    tenant: entry.tenant,
    url: `https://${entry.host}`,
    expiresAt: typeof entry.expiresAt === "string" ? entry.expiresAt : null,
  };
};

/**
 * The review stack and POR tenant the factory recorded for a work item, from its local state
 * (`esm-review-stack` and `por-environment` skills). Anything unreadable reads as absent.
 */
export const readFactoryEnvironments = Effect.fn("readFactoryEnvironments")(function* (
  workItemId: number,
  home: string = NodeOS.homedir(),
  registryPath?: string,
) {
  const fs = yield* lookup(FileSystem.FileSystem);
  const path = yield* lookup(Path.Path);
  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
  const name = `r${workItemId}`;
  const stackDir = path.join(home, ".cache/esm-review", name);
  const reviewStack = (yield* exists(stackDir))
    ? {
        name,
        url: `http://${name}.localhost`,
        built: yield* exists(path.join(stackDir, "built")),
      }
    : null;
  const fallback = path.join(home, ".config/por-environments/registry.json");
  const configured = yield* Config.String("POR_REGISTRY").pipe(
    Config.withDefault(fallback),
    Effect.orElseSucceed(() => fallback),
  );
  const registry = yield* fs.readFileString(registryPath ?? configured).pipe(
    Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))),
    Effect.orElseSucceed(() => null),
  );
  return { reviewStack, por: porFromRegistry(registry, workItemId) } satisfies WorkTaskEnvironments;
});
