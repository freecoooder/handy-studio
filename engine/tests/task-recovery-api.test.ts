import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { startHandyServer } from "../src/server.ts";
import { TaskStateMachine } from "../src/state-machine.ts";
import { insightFixture } from "./fixtures.ts";

test("snapshot, retry and prototype revision keep current evidence and upstream work consistent", async () => {
  const f = insightFixture(); const repoRoot = path.join(f.root, "repository"); fs.mkdirSync(repoRoot);
  const server = startHandyServer({ repoRoot, runsRoot: f.root, templateDir: f.input.templateDir, port: 0 });
  try {
    await once(server, "listening"); const address = server.address(); assert(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    const request = (url: string, body?: unknown) => fetch(base + url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const idle = async () => {
      for (let i = 0; i < 50; i++) {
        const health = await (await request("/api/health")).json();
        if (!health.activeRuns.length) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.fail("mock execution did not finish");
    };
    f.persist();
    fs.writeFileSync(path.join(f.sm.paths.artifactsDir, "qa-report-round-9.json"), JSON.stringify({ ...f.input.qaReport, round: 9 }));
    const initial = await (await request("/api/tasks/verify")).json();
    assert.equal(initial.qaReport.round, 10); assert.equal(initial.insights.evidence.deliveryReady, true);
    assert.equal((await request("/api/tasks/verify/retry", {})).status, 409);

    f.sm.contract.executor = "mock";
    f.sm.state.status = "aborted"; f.sm.state.currentStage = "spec"; f.sm.state.stages.spec.status = "failed";
    f.sm.state.spentBudgetUsd = 1.25; f.sm.contract.enabledStages = ["spec"];
    f.sm.state.abortReason = "upstream transport failed"; f.persist();
    fs.writeFileSync(f.sm.paths.contractFile, JSON.stringify(f.sm.contract));
    assert.equal((await request("/api/tasks/verify/retry", { executor: "invalid" })).status, 400);
    const retry = await request("/api/tasks/verify/retry", { model: "replacement-model" }); assert.equal(retry.status, 200);
    assert.equal((await request("/api/tasks/verify/retry", {})).status, 409);
    await idle();
    let saved = TaskStateMachine.load(f.root, "verify");
    assert.equal(saved.state.spentBudgetUsd, 1.25); assert.equal(saved.contract.roleModels?.pm, "replacement-model");

    saved.contract.enabledStages = undefined; saved.contract.executor = "mock"; saved.state.status = "delivered";
    for (const cp of Object.values(saved.state.stages)) cp.status = "done";
    saved.state.uiApproved = true; saved.persist(); fs.writeFileSync(saved.paths.contractFile, JSON.stringify(saved.contract));
    assert.equal((await request("/api/tasks/verify/revise-ui", { feedback: "调整原型导航" })).status, 200);
    await idle(); saved = TaskStateMachine.load(f.root, "verify");
    assert.equal(saved.state.status, "waiting_user"); assert.equal(saved.state.uiApproved, false);
    assert.equal(saved.state.stages.spec.status, "done"); assert.equal(saved.state.stages.arch.status, "pending");
    assert.equal(saved.state.stages.implement.status, "pending"); assert.equal(saved.state.stages.qa.status, "pending");
    const revised = await (await request("/api/tasks/verify")).json();
    assert.equal(revised.insights.evidence.gate, "historical"); assert.equal(revised.insights.evidence.deliveryReady, false);
    assert.equal(revised.insights.evidence.previewReady, false);
  } finally {
    server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); f.cleanup();
  }
});
