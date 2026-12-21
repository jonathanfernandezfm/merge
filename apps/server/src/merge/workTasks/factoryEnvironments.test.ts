// oxlint-disable effecttsgo/node-builtin-import -- test fixtures are set up with Node APIs outside Effect.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";

import { porFromRegistry, readFactoryEnvironments } from "./factoryEnvironments.ts";

describe("factory environments", () => {
  it("reads the POR entry of the work item only", () => {
    const registry = {
      "123": { tenant: "addx", host: "addx.efectecloud-dev.com", expiresAt: "2026-12-14" },
    };
    expect(porFromRegistry(registry, 123)).toEqual({
      tenant: "addx",
      url: "https://addx.efectecloud-dev.com",
      expiresAt: "2026-12-14",
    });
    expect(porFromRegistry(registry, 9)).toBeNull();
    expect(porFromRegistry({ "9": { tenant: 1 } }, 9)).toBeNull();
    expect(porFromRegistry(null, 9)).toBeNull();
  });

  it.effect("finds the review stack by work item and ignores a missing registry", () =>
    Effect.gen(function* () {
      const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "factory-env-"));
      NodeFS.mkdirSync(NodePath.join(home, ".cache/esm-review/r42"), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(home, ".cache/esm-review/r42/built"), "");
      const read = (id: number) =>
        readFactoryEnvironments(id, home, NodePath.join(home, "missing.json"));
      expect(yield* read(42)).toEqual({
        reviewStack: { name: "r42", url: "http://r42.localhost", built: true },
        por: null,
      });
      expect(yield* read(7)).toEqual({ reviewStack: null, por: null });
      NodeFS.rmSync(home, { recursive: true, force: true });
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
