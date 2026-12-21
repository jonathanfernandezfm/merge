// oxlint-disable effecttsgo/node-builtin-import -- Reads recorded az fixtures synchronously.
import * as NodeFS from "node:fs";

import { decodeExpiredPolicyEvaluationIds } from "@t3tools/contracts";
import * as Result from "effect/Result";
import { describe, expect, it } from "vite-plus/test";

import { decodeThreadsJson } from "../server/azureDevOpsPullRequestJson.ts";
import { decodeReviewDecisionJson, decodeReviewThreadsJson } from "./azureDevOpsReviewJson.ts";

/** Recorded `az` answers. */
const fixture = (name: string) =>
  NodeFS.readFileSync(new URL(`./testFixtures/${name}`, import.meta.url), "utf8");

const asJson = (value: unknown) => JSON.stringify(value);

function expectSuccess<A>(result: Result.Result<A, unknown>): A {
  if (!Result.isSuccess(result)) throw new Error("expected a successful decode");
  return result.success;
}

describe("decodeReviewThreadsJson from recorded az output", () => {
  const raw = fixture("azureDevOpsThreads.json");
  const threads = () =>
    expectSuccess(decodeReviewThreadsJson(raw, expectSuccess(decodeThreadsJson(raw))));

  it("pins file threads to their line and side, without Azure's leading slash", () => {
    expect(
      threads().map((thread) => ({
        id: thread.id,
        path: thread.path,
        line: thread.line,
        side: thread.side,
        isResolved: thread.isResolved,
        comments: thread.comments.map((comment) => comment.id),
      })),
    ).toEqual([
      {
        id: "102",
        path: "src/PermissionService.ts",
        line: 184,
        side: "right",
        isResolved: false,
        comments: ["102:1", "102:2"],
      },
      {
        id: "103",
        path: "src/PermissionService.ts",
        line: 3,
        side: "right",
        isResolved: true,
        comments: ["103:1", "103:2"],
      },
      // A remark on a removed line sits on the left; a pending thread is still open.
      {
        id: "106",
        path: "src/legacy.ts",
        line: 31,
        side: "left",
        isResolved: false,
        comments: ["106:1"],
      },
    ]);
  });
});

describe("decodeExpiredPolicyEvaluationIds", () => {
  it("names only the expired evaluations, for requeue", () => {
    const raw = asJson([
      { evaluationId: "eval-expired", status: "queued", context: { isExpired: true } },
      { evaluationId: "eval-live", status: "queued", context: { isExpired: false } },
      { status: "queued", context: { isExpired: true } },
    ]);
    expect(decodeExpiredPolicyEvaluationIds(raw)).toEqual(["eval-expired"]);
    expect(decodeExpiredPolicyEvaluationIds("")).toEqual([]);
  });
});

describe("decodeReviewDecisionJson", () => {
  const withVotes = (reviewers: ReadonlyArray<Record<string, unknown>>) =>
    expectSuccess(decodeReviewDecisionJson(asJson({ reviewers })));

  it("holds the change while anyone waits for the author, from recorded az output", () => {
    expect(
      expectSuccess(decodeReviewDecisionJson(fixture("azureDevOpsPullRequestShow.json"))),
    ).toBe("changes-requested");
  });

  it("reads a rejection as changes requested", () => {
    expect(withVotes([{ vote: 10 }, { vote: -10 }])).toBe("changes-requested");
  });

  it("approves once a reviewer approves and nobody objects", () => {
    expect(withVotes([{ vote: 5 }, { vote: 0 }])).toBe("approved");
  });

  it("still owes a review while a required reviewer has not approved", () => {
    expect(withVotes([{ vote: 10 }, { vote: 0, isRequired: true }])).toBe("review-required");
    expect(withVotes([{ vote: 0 }])).toBe("review-required");
  });

  it("has no decision when nobody was asked", () => {
    expect(withVotes([])).toBeNull();
  });
});
