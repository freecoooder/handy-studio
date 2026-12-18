import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { buildTaskInsights, deriveActivity, explainFailure, inspectWorkspace, reportStatus, sameCommit } from "../src/task-insights.ts";
import { prepareTaskRetry } from "../src/recovery.ts";
import type { EventRecord } from "../src/types.ts";
import { insightFixture } from "./fixtures.ts";


test("current evidence requires matching committed code, completed checks and a delivery bundle", () => {
  const f = insightFixture();
  try {
    const current = buildTaskInsights(f.input);
    assert.equal(current.evidence.deliveryReady, true); assert.equal(current.evidence.preview, "current");
    assert.equal(current.evidence.implementation, "current"); assert.equal(current.evidence.qa, "current");
    fs.appendFileSync(path.join(f.sm.paths.workspaceDir, "src/app/page.tsx"), "// new change\n");
    const dirty = buildTaskInsights(f.input);
    assert.equal(dirty.evidence.deliveryReady, false); assert.equal(dirty.evidence.previewReady, false);
    assert.equal(dirty.evidence.qa, "historical"); assert.equal(dirty.activity.kind, "needs_validation");
    f.git("add", "."); f.git("commit", "-qm", "changed code");
    f.sm.state.lastCommitHash = f.git("rev-parse", "HEAD");
    const changed = buildTaskInsights(f.input);
    assert.equal(changed.evidence.gate, "historical"); assert.equal(changed.evidence.bundle, "historical");
    assert.equal(changed.evidence.preview, "historical");
  } finally { f.cleanup(); }
});

test("rerunning the same commit invalidates earlier reports and screenshots", () => {
  const f = insightFixture();
  try {
    const shot = path.join(f.sm.paths.screenshotsDir, "home.png"); fs.writeFileSync(shot, "fixture");
    f.input.artifacts.push("artifacts/screenshots/home.png"); f.input.gateReport.screenshots.push(shot);
    assert.equal(buildTaskInsights(f.input).evidence.screenshots[0].status, "current");
    f.sm.state.stages.gate1.status = "running";
    assert.equal(buildTaskInsights(f.input).evidence.gate, "historical");
    assert.equal(buildTaskInsights(f.input).evidence.screenshots[0].status, "historical");
    f.sm.state.stages.gate1.status = "done";
    fs.utimesSync(shot, new Date(), new Date(Date.now() + 10000));
    assert.equal(buildTaskInsights(f.input).evidence.screenshots[0].status, "pending");
    f.sm.state.stages.qa.startedAt = new Date(Date.now() + 10000).toISOString();
    assert.equal(buildTaskInsights(f.input).evidence.qa, "historical");
    assert(!sameCommit("HEAD", f.input.qaReport.commitHash));
    assert(sameCommit(f.input.qaReport.commitHash.slice(0, 7), f.input.qaReport.commitHash));
    assert.equal(reportStatus(null, f.sm.state.stages.qa, { clean: true }), "pending");
  } finally { f.cleanup(); }
});

test("activity distinguishes silence, actual code writes, retries and prior attempts", () => {
  const f = insightFixture();
  try {
    const now = Date.now(); const start = new Date(now - 60000).toISOString();
    f.sm.state.status = "running"; f.sm.state.currentStage = "implement"; f.sm.state.stages.implement.startedAt = start;
    assert.equal(deriveActivity(f.sm.state, true, [], { clean: true }, now).kind, "waiting_model");
    assert.equal(deriveActivity(f.sm.state, true, [], { clean: false, lastWrite: { file: "src/app/page.tsx", ts: new Date(now - 1000).toISOString() } }, now).kind, "working");
    const retry: EventRecord = { taskId: "verify", ts: new Date(now - 1000).toISOString(), type: "agent_output", stage: "implement", summary: "retrying", data: { retry: 1 } };
    assert.equal(deriveActivity(f.sm.state, true, [retry], { clean: true }, now).kind, "retrying");
    f.sm.state.stages.implement.startedAt = new Date(now).toISOString();
    assert.equal(deriveActivity(f.sm.state, true, [retry], { clean: true }, now).lastOutputAt, undefined);
    fs.mkdirSync(path.join(f.sm.paths.workspaceDir, "prisma"));
    fs.writeFileSync(path.join(f.sm.paths.workspaceDir, "prisma/dev.db"), "database sync is not a source edit");
    assert.equal(inspectWorkspace(f.sm.paths.workspaceDir).lastWrite?.file, "src/app/page.tsx");
    assert.equal(inspectWorkspace(f.sm.paths.workspaceDir).clean, true);
  } finally { f.cleanup(); }
});

test("manual retry preserves upstream work, attempts and cost while changing the actual engineering model", () => {
  const f = insightFixture();
  try {
    f.sm.state.status = "aborted"; f.sm.state.currentStage = "qa"; f.sm.state.stages.qa.status = "failed";
    f.sm.state.abortReason = "QA fix loop limit exceeded: 4 > 3 rounds"; f.sm.state.qaFixRound = 4;
    f.sm.state.spentBudgetUsd = 3.25; f.sm.state.stages.implement.attempts = 6;
    f.sm.contract.roleModels = { eng: "old-model", ui: "designer-model" };
    assert.equal(explainFailure(f.sm.state, null, f.input.qaReport).kind, "retry_limit");
    assert.equal(prepareTaskRetry(f.sm, { model: "new-model" }), "implement");
    assert.equal(f.sm.state.stages.arch.status, "done"); assert.equal(f.sm.state.stages.ui.status, "done");
    assert.equal(f.sm.state.stages.implement.status, "pending"); assert.equal(f.sm.state.stages.qa.status, "pending");
    assert.equal(f.sm.state.spentBudgetUsd, 3.25); assert.equal(f.sm.state.qaFixRound, 0);
    assert.equal(f.sm.state.stages.implement.attempts, 6);
    assert.equal(f.sm.contract.roleModels.eng, "new-model"); assert.equal(f.sm.contract.roleModels.ui, "designer-model");
    assert.equal(buildTaskInsights(f.input).evidence.gate, "historical");
    f.sm.state.abortReason = "Token budget limit exceeded: $11 > $10";
    assert.throws(() => prepareTaskRetry(f.sm), /预算/);
  } finally { f.cleanup(); }
});
