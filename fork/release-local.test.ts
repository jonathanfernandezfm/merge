import * as NodeAssert from "node:assert/strict";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import {
  assertVersion,
  listReleaseAssets,
  resolveTargets,
  unsupportedReason,
  writeChecksums,
} from "./release-local.ts";

const macArm = { platform: "darwin", arch: "arm64" };
const linuxX64 = { platform: "linux", arch: "x64" };

NodeTest.test("an Apple Silicon Mac builds mac-arm64 but not Linux or Windows", () => {
  NodeAssert.deepEqual(resolveTargets(["mac-arm64"], macArm), ["mac-arm64"]);
  NodeAssert.match(unsupportedReason("linux-x64", macArm) ?? "", /Linux host/);
  NodeAssert.match(unsupportedReason("win-x64", macArm) ?? "", /Windows/);
});

NodeTest.test("a Linux host builds its own arch only", () => {
  NodeAssert.equal(unsupportedReason("linux-x64", linuxX64), undefined);
  NodeAssert.match(unsupportedReason("linux-arm64", linuxX64) ?? "", /arm64 host/);
  NodeAssert.match(unsupportedReason("mac-arm64", linuxX64) ?? "", /macOS host/);
});

NodeTest.test("resolveTargets names every target that cannot be built", () => {
  NodeAssert.throws(
    () => resolveTargets(["mac-arm64", "linux-x64", "bogus"], macArm),
    /linux-x64: needs a Linux host[\s\S]*bogus: unknown target/,
  );
});

NodeTest.test("only stable X.Y.Z versions are accepted", () => {
  NodeAssert.equal(assertVersion("0.3.1"), "0.3.1");
  for (const bad of [undefined, "", "v0.3.1", "0.3", "0.3.1-nightly.1"]) {
    NodeAssert.throws(() => assertVersion(bad), /stable version/);
  }
});

NodeTest.test(
  "release assets keep installers and updater files, and drop electron-builder debug output",
  async (t) => {
    const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "merge-release-"));
    t.after(() => NodeFSP.rm(dir, { recursive: true, force: true }));
    for (const name of [
      "Merge-0.3.1-arm64.dmg",
      "Merge-0.3.1-arm64-mac.zip",
      "latest-mac.yml",
      "builder-debug.yml",
      "notes.txt",
    ]) {
      await NodeFSP.writeFile(NodePath.join(dir, name), name);
    }
    NodeAssert.deepEqual(listReleaseAssets(dir), [
      "Merge-0.3.1-arm64-mac.zip",
      "Merge-0.3.1-arm64.dmg",
      "latest-mac.yml",
    ]);
  },
);

NodeTest.test("SHA256SUMS lists CLI archives in the shasum format installers verify", async (t) => {
  const dir = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "merge-release-"));
  t.after(() => NodeFSP.rm(dir, { recursive: true, force: true }));
  NodeAssert.equal(writeChecksums(dir), undefined);
  await NodeFSP.writeFile(NodePath.join(dir, "t3-0.3.1-darwin-arm64.tar.gz"), "archive");
  await NodeFSP.writeFile(NodePath.join(dir, "Merge-0.3.1-arm64.dmg"), "dmg");
  NodeAssert.equal(writeChecksums(dir), "SHA256SUMS");
  const hash = NodeCrypto.createHash("sha256").update("archive").digest("hex");
  NodeAssert.equal(
    await NodeFSP.readFile(NodePath.join(dir, "SHA256SUMS"), "utf8"),
    `${hash}  t3-0.3.1-darwin-arm64.tar.gz\n`,
  );
});
