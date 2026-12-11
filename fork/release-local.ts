import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeUtil from "node:util";

export interface ReleaseTarget {
  readonly platform: "mac" | "linux";
  readonly arch: "arm64" | "x64";
  readonly desktopTarget: string;
  readonly rustTarget: string;
  readonly resourceKey: string;
  readonly cliArchive: boolean;
}

export const TARGETS: Record<string, ReleaseTarget> = {
  "mac-arm64": {
    platform: "mac",
    arch: "arm64",
    desktopTarget: "dmg",
    rustTarget: "aarch64-apple-darwin",
    resourceKey: "darwin-arm64",
    cliArchive: true,
  },
  "linux-x64": {
    platform: "linux",
    arch: "x64",
    desktopTarget: "AppImage",
    rustTarget: "x86_64-unknown-linux-gnu",
    resourceKey: "linux-x64",
    cliArchive: true,
  },
  "linux-arm64": {
    platform: "linux",
    arch: "arm64",
    desktopTarget: "AppImage",
    rustTarget: "aarch64-unknown-linux-gnu",
    resourceKey: "linux-arm64",
    cliArchive: true,
  },
};

// mac-x64 stays out until scripts/merge-release-update-manifests.ts can merge a mac-only release.
const NOT_BUILT_LOCALLY: Record<string, string> = {
  "mac-x64": "Intel Mac builds need the updater manifest merge, which today also requires Windows.",
  "win-x64": "Windows installers need the jsign/xwin pipeline of release.yml.",
  "win-arm64": "Windows installers need the jsign/xwin pipeline of release.yml.",
};

export interface Host {
  readonly platform: string;
  readonly arch: string;
}

export function unsupportedReason(name: string, host: Host): string | undefined {
  const target = TARGETS[name];
  if (!target) return NOT_BUILT_LOCALLY[name] ?? `unknown target`;
  const hostPlatform = target.platform === "mac" ? "darwin" : "linux";
  if (host.platform !== hostPlatform) {
    return `needs a ${target.platform === "mac" ? "macOS" : "Linux"} host`;
  }
  // node-pty has no Linux prebuild, and Electron needs native arm64 tooling on Macs.
  if (target.arch === "arm64" && host.arch !== "arm64") return "needs an arm64 host";
  return undefined;
}

export function resolveTargets(names: readonly string[], host: Host): string[] {
  if (names.length === 0) throw new Error("No targets given.");
  const problems = names.flatMap((name) => {
    const reason = unsupportedReason(name, host);
    return reason ? [`${name}: ${reason}`] : [];
  });
  if (problems.length > 0) throw new Error(`Cannot build here:\n  ${problems.join("\n  ")}`);
  return [...new Set(names)];
}

export function assertVersion(version: string | undefined): string {
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Expected a stable version like 0.3.1, got "${version ?? ""}".`);
  }
  return version;
}

const RELEASE_ASSET = /\.(dmg|zip|AppImage|deb|blockmap|yml|tar\.gz)$/;

export function listReleaseAssets(dir: string): string[] {
  return NodeFS.readdirSync(dir)
    .filter((name) => RELEASE_ASSET.test(name) && !name.startsWith("builder-debug"))
    .toSorted();
}

export function writeChecksums(dir: string): string | undefined {
  const archives = NodeFS.readdirSync(dir)
    .filter((name) => /^t3-.*\.(tar\.gz|zip)$/.test(name))
    .toSorted();
  if (archives.length === 0) return undefined;
  const lines = archives.map((name) => {
    const hash = NodeCrypto.createHash("sha256")
      .update(NodeFS.readFileSync(NodePath.join(dir, name)))
      .digest("hex");
    return `${hash}  ${name}`;
  });
  NodeFS.writeFileSync(NodePath.join(dir, "SHA256SUMS"), `${lines.join("\n")}\n`);
  return "SHA256SUMS";
}

const VERSIONED_PACKAGE_JSONS = [
  "apps/server/package.json",
  "apps/desktop/package.json",
  "apps/web/package.json",
  "packages/contracts/package.json",
];

const ROOT = NodePath.resolve(import.meta.dirname, "..");

function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}): void {
  console.log(`\n$ ${[command, ...args].join(" ")}`);
  const result = NodeChildProcess.spawnSync(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...NodeProcess.env, ...env },
  });
  if (result.status !== 0)
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(" ")}`);
}

function capture(command: string, args: string[]): string {
  const result = NodeChildProcess.spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function workspacePackages(): string[] {
  const patterns = NodeFS.readFileSync(NodePath.join(ROOT, "pnpm-workspace.yaml"), "utf8")
    .split("\n")
    .flatMap((line) => /^\s+- ([^\s#]+)\s*$/.exec(line)?.[1] ?? [])
    .filter((pattern) => !pattern.startsWith("!"));
  const names = patterns
    .flatMap((pattern) => NodeFS.globSync(`${pattern}/package.json`, { cwd: ROOT }))
    .flatMap((file) => {
      const name = JSON.parse(NodeFS.readFileSync(NodePath.join(ROOT, file), "utf8")).name;
      return typeof name === "string" ? [name] : [];
    });
  return [...new Set(names)].toSorted();
}

function runPackageTests(allowFailures: readonly string[], env: NodeJS.ProcessEnv): void {
  const failed: string[] = [];
  for (const name of workspacePackages()) {
    console.log(`\n$ vp run --filter ${name} test`);
    const result = NodeChildProcess.spawnSync("vp", ["run", "--filter", name, "test"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...NodeProcess.env, ...env },
      maxBuffer: 256 * 1024 * 1024,
    });
    NodeProcess.stdout.write(result.stdout);
    NodeProcess.stderr.write(result.stderr);
    const noTestTask = /Task .?test.? not found/i.test(`${result.stdout}${result.stderr}`);
    if (result.status !== 0 && !noTestTask) failed.push(name);
  }
  const blocking = failed.filter((name) => !allowFailures.includes(name));
  if (failed.length > 0) console.log(`\nFailing packages: ${failed.join(", ")}`);
  if (blocking.length > 0) {
    throw new Error(
      `Tests failed in: ${blocking.join(", ")}. Re-run with --allow-test-failure <package> for known host-only failures.`,
    );
  }
}

function runChecks(allowFailures: readonly string[], env: NodeJS.ProcessEnv): void {
  run("vp", ["run", "--filter", "@t3tools/desktop", "ensure:electron"], env);
  run("vp", ["run", "knip:check"], env);
  run("vp", ["run", "--filter", "@t3tools/source-control-github", "generate", "--check"], env);
  run("vp", ["run", "--filter", "t3", "generate", "--check"], env);
  run("vp", ["run", "--filter", "@t3tools/issue-tracker-linear", "generate", "--check"], env);
  run("vp", ["run", "i18n:check"], env);
  run("vp", ["check"], env);
  run("node", ["--test", ".github/scripts/check-nightly-release.test.cjs"], env);
  run("node", ["--test", "fork/**/*.test.ts"], env);
  run("git", ["fetch", "--no-tags", "upstream", "main:refs/remotes/upstream/main"]);
  run("node", ["fork/check-seams.ts"], env);
  run("node", ["scripts/release-smoke.ts"], env);
  runPackageTests(allowFailures, env);
}

function buildTarget(
  name: string,
  version: string,
  outDir: string,
  signed: boolean,
  repository: string,
  env: NodeJS.ProcessEnv,
): void {
  const target = TARGETS[name]!;
  const buildEnv = { ...env, T3CODE_TELEMETRY_CHANNEL: "dev" };

  run(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "--manifest-path",
      "native/resource-monitor/Cargo.toml",
      "--target",
      target.rustTarget,
    ],
    env,
  );

  if (target.cliArchive) {
    const scratch = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "merge-cli-"));
    try {
      const monitorDir = NodePath.join(scratch, "monitor", target.resourceKey);
      NodeFS.mkdirSync(monitorDir, { recursive: true });
      NodeFS.copyFileSync(
        NodePath.join(
          ROOT,
          "native/resource-monitor/target",
          target.rustTarget,
          "release/t3-resource-monitor",
        ),
        NodePath.join(monitorDir, "t3-resource-monitor"),
      );
      run(
        "node",
        ["scripts/apply-web-brand-assets.ts", "production", "apps/server/dist/client"],
        env,
      );
      // The executable embeds the running Node, which must be exactly engines.node whatever PATH says.
      run("vp", ["exec", "node", "apps/server/scripts/cli.ts", "build-exe", "--verbose"], buildEnv);
      const cliDir = NodePath.join(scratch, "cli");
      run(
        "node",
        [
          "scripts/build-cli-archive.ts",
          "--platform",
          target.platform,
          "--arch",
          target.arch,
          "--version",
          version,
          "--resource-monitor-dir",
          NodePath.join(scratch, "monitor"),
          "--output-dir",
          cliDir,
        ],
        env,
      );
      for (const file of NodeFS.readdirSync(cliDir)) {
        const destination = NodePath.join(outDir, file);
        NodeFS.copyFileSync(NodePath.join(cliDir, file), destination);
        run(
          "node",
          ["scripts/smoke-cli-archive.ts", "--archive", destination, "--expect-version", version],
          env,
        );
      }
    } finally {
      NodeFS.rmSync(scratch, { recursive: true, force: true });
    }
  }

  run(
    "vp",
    [
      "run",
      "dist:desktop:artifact",
      "--platform",
      target.platform,
      "--target",
      target.desktopTarget,
      "--arch",
      target.arch,
      "--build-version",
      version,
      "--output-dir",
      outDir,
      "--skip-build",
      "--verbose",
      ...(signed ? ["--signed"] : []),
    ],
    {
      ...env,
      T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR: "true",
      T3CODE_DESKTOP_UPDATE_REPOSITORY: repository,
    },
  );
}

function repositorySlug(): string {
  const url = capture("git", ["remote", "get-url", "origin"]);
  const slug = /github\.com[:/](.+?)(?:\.git)?$/.exec(url)?.[1];
  if (!slug) throw new Error(`origin is not a GitHub remote: ${url}`);
  return slug;
}

function assertReleasable(version: string, addToRelease: boolean, dryRun: boolean): void {
  // A dry run publishes nothing; it only needs the files it rewrites and restores to be clean.
  if (dryRun) {
    if (capture("git", ["status", "--porcelain", "--", ...VERSIONED_PACKAGE_JSONS]) !== "") {
      throw new Error("The release package.json files have uncommitted changes.");
    }
    return;
  }
  if (capture("git", ["branch", "--show-current"]) !== "main")
    throw new Error("Release from the main branch.");
  if (capture("git", ["status", "--porcelain", "--untracked-files=no"]) !== "") {
    throw new Error("The working tree has uncommitted changes.");
  }
  run("git", ["fetch", "--tags", "origin", "main"]);
  const head = capture("git", ["rev-parse", "HEAD"]);
  if (addToRelease) {
    const tagged = capture("git", ["rev-list", "-n", "1", `v${version}`]);
    if (tagged !== head)
      throw new Error(
        `HEAD is not the commit v${version} points at. Check out that tag's commit first.`,
      );
  } else if (head !== capture("git", ["rev-parse", "origin/main"])) {
    throw new Error("Local main must equal origin/main. Push or pull first.");
  }
  run("gh", ["auth", "status"]);
}

async function confirm(question: string): Promise<boolean> {
  const readline = NodeReadlinePromises.createInterface({
    input: NodeProcess.stdin,
    output: NodeProcess.stdout,
  });
  const answer = await readline.question(`${question} [y/N] `);
  readline.close();
  return /^y(es)?$/i.test(answer.trim());
}

export async function main(argv: string[]): Promise<void> {
  const { values, positionals } = NodeUtil.parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      targets: { type: "string", default: "mac-arm64" },
      signed: { type: "boolean", default: false },
      "skip-checks": { type: "boolean", default: false },
      "allow-test-failure": { type: "string", multiple: true, default: [] },
      "add-to-release": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
    },
  });
  const version = assertVersion(positionals[0]);
  const names = resolveTargets(
    values.targets.split(",").map((name) => name.trim()),
    {
      platform: NodeProcess.platform,
      arch: NodeProcess.arch,
    },
  );
  const tag = `v${version}`;
  const addToRelease = values["add-to-release"];

  assertReleasable(version, addToRelease, values["dry-run"]);

  // The macOS 27 SDK breaks the resource-monitor link on this toolchain.
  const sdk = "/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk";
  const env: NodeJS.ProcessEnv =
    NodeProcess.platform === "darwin" && !NodeProcess.env.SDKROOT && NodeFS.existsSync(sdk)
      ? { SDKROOT: sdk }
      : {};

  run("vp", ["install", "--frozen-lockfile"], env);

  if (values["skip-checks"]) console.log("Skipping local CI checks (--skip-checks).");
  else runChecks(values["allow-test-failure"], env);

  const outDir = NodePath.join(ROOT, "release", tag);
  NodeFS.rmSync(outDir, { recursive: true, force: true });
  NodeFS.mkdirSync(outDir, { recursive: true });

  try {
    if (!addToRelease) run("node", [".github/scripts/set-release-version.cjs", version]);
    run("vp", ["run", "build:desktop:bundle"], { ...env, T3CODE_TELEMETRY_CHANNEL: "dev" });
    const repository = repositorySlug();
    for (const name of names) buildTarget(name, version, outDir, values.signed, repository, env);
    writeChecksums(outDir);

    const assets = listReleaseAssets(outDir);
    const files = [
      ...assets,
      ...(NodeFS.existsSync(NodePath.join(outDir, "SHA256SUMS")) ? ["SHA256SUMS"] : []),
    ];
    console.log(`\nBuilt ${tag} for ${names.join(", ")} in ${outDir}:\n  ${files.join("\n  ")}`);
    if (!values.signed)
      console.log(
        "\nWarning: unsigned build; macOS auto-update will not accept it. Pass --signed to sign.",
      );
    if (values["dry-run"]) return;
    if (
      !values.yes &&
      !(await confirm(`Publish ${tag} (${files.length} files) to ${repository}?`))
    ) {
      console.log("Not published. Artifacts stay in release/.");
      return;
    }

    const paths = files.map((file) => NodePath.join(outDir, file));
    if (addToRelease) {
      run("gh", ["release", "upload", tag, ...paths, "--clobber", "--repo", repository]);
      return;
    }
    run("git", ["add", ...VERSIONED_PACKAGE_JSONS]);
    if (capture("git", ["diff", "--cached", "--name-only"]) !== "") {
      run("git", ["commit", "--no-verify", "-m", `chore(release): prepare ${tag}`]);
    }
    run("git", ["push", "origin", "main"]);
    // A draft carries no tag, so clients never see a release whose assets are still uploading.
    run("gh", [
      "release",
      "create",
      tag,
      ...paths,
      "--repo",
      repository,
      "--target",
      capture("git", ["rev-parse", "HEAD"]),
      "--title",
      `Merge ${tag}`,
      "--generate-notes",
      "--draft",
    ]);
    run("gh", ["release", "edit", tag, "--repo", repository, "--draft=false", "--latest"]);
  } finally {
    if (capture("git", ["diff", "--name-only", "--", ...VERSIONED_PACKAGE_JSONS]) !== "") {
      run("git", ["checkout", "--", ...VERSIONED_PACKAGE_JSONS]);
    }
  }
}

if (import.meta.main) {
  main(NodeProcess.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    NodeProcess.exit(1);
  });
}
