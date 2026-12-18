import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { TaskStateMachine } from "../src/state-machine.ts";
import type { CrReport, DeliveryBundle, EventRecord, GateReport, QaReport, TaskContract } from "../src/types.ts";

export function insightFixture(options: { root?: string; taskId?: string } = {}) {
  const root = options.root || fs.mkdtempSync(path.join(os.tmpdir(), "handy-insights-"));
  const contract: TaskContract = { taskId: options.taskId || "verify", title: "Evidence fixture", goal: "Verify current code", stack: "Next.js",
    createdAt: new Date().toISOString(), clarifications: [], executor: "opencode", sandboxMode: "local", mockAllowed: [],
    autonomyPolicy: { reversibleDecisions: "auto_proceed_with_log", irreversibleActions: [], requireUiApproval: true },
    limits: { maxQaFixRounds: 3, maxGateFixRounds: 3, maxCrFixRounds: 2, maxWallClockMinutes: 1, maxCommandTimeoutSec: 1, maxTokenBudgetUsd: 10 } };
  const sm = TaskStateMachine.create(root, contract);
  fs.mkdirSync(path.join(root, "template"), { recursive: true });
  fs.writeFileSync(path.join(root, "template/package.json"), '{"name":"fixture-template","private":true}');
  fs.mkdirSync(path.join(sm.paths.workspaceDir, "src/app"), { recursive: true });
  fs.mkdirSync(path.join(sm.paths.workspaceDir, "node_modules"));
  fs.writeFileSync(path.join(sm.paths.workspaceDir, "src/app/page.tsx"), "export default function Page() { return <main>Community deals</main>; }\n");
  fs.writeFileSync(path.join(sm.paths.workspaceDir, ".gitignore"), "node_modules/\n");
  fs.writeFileSync(path.join(sm.paths.workspaceDir, "package.json"), '{"name":"fixture","private":true}');
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: sm.paths.workspaceDir, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr); return result.stdout.trim();
  };
  git("init", "-b", "main"); git("config", "user.name", "HANDY test"); git("config", "user.email", "test@local"); git("add", "."); git("commit", "-qm", "fixture");
  const commitHash = git("rev-parse", "HEAD");
  const timestamp = new Date().toISOString();
  for (const cp of Object.values(sm.state.stages)) { cp.status = "done"; cp.startedAt = new Date(Date.now() - 3000).toISOString(); cp.finishedAt = timestamp; cp.attempts = 1; }
  sm.state.lastCommitHash = commitHash; sm.state.status = "delivered"; sm.state.uiApproved = true;
  const gate: GateReport = { timestamp, commitHash, workspaceDir: sm.paths.workspaceDir, gitDirty: false, passed: true, durationMs: 1,
    checks: [{ name: "typecheck", command: "typecheck", passed: true, exitCode: 0, durationMs: 1, summary: "passed" }], screenshots: [] };
  const qa: QaReport = { timestamp, commitHash, round: 10, passed: true, defects: [], acResults: [], visualReviewSummary: "verified" };
  const cr: CrReport = { timestamp, commitHash, passed: true, findings: [], whatChanged: "fixture", directionReasonable: "yes", acceptable: "yes", summary: "verified" };
  const bundle = { taskId: contract.taskId, title: contract.title, status: "delivered", commitHash, generatedAt: timestamp } as DeliveryBundle;
  fs.writeFileSync(path.join(sm.paths.artifactsDir, "impl-plan.json"), JSON.stringify({ summary: "implemented", commitHash }));
  const input = { contract, state: sm.state, paths: sm.paths, running: false, events: [] as EventRecord[], artifacts: ["artifacts/impl-plan.json"], gateReport: gate, qaReport: qa, crReport: cr, bundle,
    preview: { running: true, commitHash }, templateDir: path.join(root, "template") };
  const persist = () => {
    sm.persist();
    for (const [file, report] of Object.entries({ "gate1-report.json": gate, "qa-report-round-10.json": qa, "cr-report.json": cr }))
      fs.writeFileSync(path.join(sm.paths.artifactsDir, file), JSON.stringify(report));
    fs.writeFileSync(path.join(sm.paths.bundleDir, "bundle.json"), JSON.stringify(bundle));
    for (const file of ["spec.md", "arch.md", "ui-spec.md"]) fs.writeFileSync(path.join(sm.paths.artifactsDir, file), "# Fixture document\nVerified fixture content\n");
    fs.writeFileSync(path.join(sm.paths.artifactsDir, "ac.json"), "[]");
    fs.writeFileSync(path.join(sm.paths.artifactsDir, "design-tokens.json"), "{}");
    fs.writeFileSync(path.join(sm.paths.artifactsDir, "prototype.html"), "<html><body>Fixture prototype</body></html>");
  };
  return { root, sm, git, input, persist, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
