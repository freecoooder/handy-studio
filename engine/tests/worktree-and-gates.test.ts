import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { resolveGatePlan } from "../src/gate-presets.ts";
import { runDeterministicGate } from "../src/gate-runner.ts";
import {
  commitWorkspaceChanges,
  inspectLocalGitRepo,
  measureWorkspaceCodeMetrics,
  prepareGitWorktreeWorkspace,
  removeGitWorktreeIfPresent,
  validateImplementationOutput,
} from "../src/sandbox.ts";
import { startHandyServer } from "../src/server.ts";

function createTempGitRepo(files: Record<string, string>): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "handy-wt-repo-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  const run = (args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  };
  run(["init", "-b", "main"]);
  run(["config", "user.name", "Test User"]);
  run(["config", "user.email", "test@local"]);
  run(["add", "-A"]);
  run(["commit", "-m", "chore: initial commit"]);
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("resolveGatePlan detects .handy-gate.json, node, python, go, rust, and custom overrides", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "handy-gate-presets-"));
  try {
    const goDir = path.join(root, "go-app");
    fs.mkdirSync(goDir);
    fs.writeFileSync(path.join(goDir, "go.mod"), "module example.com/app\n", "utf8");
    const goPlan = resolveGatePlan(goDir);
    assert.equal(goPlan.preset, "go");
    assert.equal(goPlan.useGoldenNextjsPipeline, false);
    assert.deepEqual(goPlan.commands.map((c) => c.name), ["go_vet", "go_test"]);

    const pyDir = path.join(root, "py-app");
    fs.mkdirSync(pyDir);
    fs.writeFileSync(path.join(pyDir, "pyproject.toml"), "[project]\nname='demo'\n", "utf8");
    assert.equal(resolveGatePlan(pyDir).preset, "python");

    const rustDir = path.join(root, "rust-app");
    fs.mkdirSync(rustDir);
    fs.writeFileSync(path.join(rustDir, "Cargo.toml"), "[package]\nname='demo'\n", "utf8");
    assert.equal(resolveGatePlan(rustDir).preset, "rust");

    const nodeDir = path.join(root, "node-app");
    fs.mkdirSync(nodeDir);
    fs.writeFileSync(
      path.join(nodeDir, "package.json"),
      JSON.stringify({ name: "demo", scripts: { typecheck: "tsc --noEmit", test: "node --test", build: "echo ok" } }),
      "utf8",
    );
    const nodePlan = resolveGatePlan(nodeDir);
    assert.equal(nodePlan.preset, "node");
    assert.deepEqual(nodePlan.commands.map((c) => c.name), ["typecheck", "unit_test", "build"]);

    // Repo-local .handy-gate.json overrides auto detection
    fs.writeFileSync(
      path.join(nodeDir, ".handy-gate.json"),
      JSON.stringify({ stackLabel: "Custom Repo Gate", commands: [{ name: "smoke", command: "node -e 'process.exit(0)'" }] }),
      "utf8",
    );
    const filePlan = resolveGatePlan(nodeDir);
    assert.equal(filePlan.configSource, "repo_file");
    assert.equal(filePlan.commands[0].name, "smoke");

    // Explicit custom commands take highest precedence
    const explicit = resolveGatePlan(nodeDir, "custom", [{ name: "only_check", command: "echo hi" }]);
    assert.equal(explicit.configSource, "custom");
    assert.equal(explicit.commands[0].name, "only_check");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("git_worktree workspace isolates edits from main, validates diff, runs pluggable Gate 1, and cleans up", async () => {
  const repo = createTempGitRepo({
    "package.json": JSON.stringify({
      name: "sample-node-lib",
      scripts: { test: "node -e \"const { add } = require('./index.js'); if (add(2,3) !== 5) process.exit(1);\"" },
    }),
    "index.js": "exports.add = (a, b) => a + b;\n",
  });
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), "handy-wt-run-"));
  const workspaceDir = path.join(workRoot, "workspace");
  const artifactsDir = path.join(workRoot, "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });

  try {
    const inspected = inspectLocalGitRepo(repo.dir);
    assert.equal(inspected.valid, true);
    assert.equal(inspected.currentBranch, "main");
    assert.equal(inspected.gatePlan?.preset, "node");

    const wt = prepareGitWorktreeWorkspace({
      sourceRepoPath: repo.dir,
      workspaceDir,
      baseBranch: "main",
      branchName: "handy/task_wt_test",
    });
    assert.equal(wt.branchName, "handy/task_wt_test");

    // Before edits, validation rejects missing diff & missing impl-plan.json
    const beforeErrs = validateImplementationOutput(repo.dir, workspaceDir, artifactsDir, {
      workspaceMode: "git_worktree",
      baseBranch: "main",
    });
    assert.equal(beforeErrs.length, 2);

    // Make a real change inside worktree and commit on handy branch
    fs.writeFileSync(path.join(workspaceDir, "index.js"), "exports.add = (a, b) => a + b;\nexports.mul = (a, b) => a * b;\n", "utf8");
    fs.writeFileSync(path.join(artifactsDir, "impl-plan.json"), JSON.stringify({ summary: "Added mul helper" }), "utf8");
    const newCommit = commitWorkspaceChanges(workspaceDir, "feat: add mul helper");
    assert.notEqual(newCommit, wt.commitHash);

    // Source repo main branch must remain completely untouched
    assert.equal(fs.readFileSync(path.join(repo.dir, "index.js"), "utf8"), "exports.add = (a, b) => a + b;\n");

    const afterErrs = validateImplementationOutput(repo.dir, workspaceDir, artifactsDir, {
      workspaceMode: "git_worktree",
      baseBranch: "main",
    });
    assert.deepEqual(afterErrs, []);

    const metrics = measureWorkspaceCodeMetrics(workspaceDir, { workspaceMode: "git_worktree", baseBranch: "main" });
    assert.equal(metrics.fileCount, 1);
    assert.equal(metrics.files[0].path, "index.js");

    const gate = await runDeterministicGate({
      workspaceDir,
      gatePreset: "node",
    });
    assert.equal(gate.passed, true);
    assert.equal(gate.checks.length, 1);
    assert.equal(gate.checks[0].name, "unit_test");

    removeGitWorktreeIfPresent(repo.dir, workspaceDir);
    assert.equal(fs.existsSync(workspaceDir), false);
  } finally {
    removeGitWorktreeIfPresent(repo.dir, workspaceDir);
    fs.rmSync(workRoot, { recursive: true, force: true });
    repo.cleanup();
  }
});

test("POST /api/repos/inspect validates local repo and returns detected Gate 1 commands", async () => {
  const repo = createTempGitRepo({
    "package.json": JSON.stringify({ name: "api-inspect-repo", scripts: { test: "node -e 'process.exit(0)'" } }),
    "README.md": "# demo\n",
  });
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "handy-srv-wt-"));
  const repoRoot = path.join(tmpRoot, "repo");
  fs.mkdirSync(repoRoot);
  const server = startHandyServer({
    repoRoot,
    runsRoot: path.join(tmpRoot, "runs"),
    templateDir: repo.dir,
    port: 0,
  });
  try {
    await once(server, "listening");
    const addr = server.address();
    assert(addr && typeof addr === "object");
    const base = `http://127.0.0.1:${addr.port}`;

    const bad = await fetch(`${base}/api/repos/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoPath: path.join(tmpRoot, "does-not-exist") }),
    });
    assert.equal(bad.status, 400);

    const okRes = await fetch(`${base}/api/repos/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoPath: repo.dir }),
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.valid, true);
    assert.equal(data.currentBranch, "main");
    assert.equal(data.gatePlan.preset, "node");
    assert.equal(data.gatePlan.commands[0].name, "unit_test");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    repo.cleanup();
  }
});
