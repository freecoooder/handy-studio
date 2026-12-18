import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { StreamLoopWatchdog } from "../src/loop-watchdog.ts";
import { executeWithRetry } from "../src/orchestrator.ts";
import { explainFailure } from "../src/task-insights.ts";
import { insightFixture } from "./fixtures.ts";

test("StreamLoopWatchdog halts on consecutive Edit failures and resets on genuine progress", () => {
  const wd = new StreamLoopWatchdog({ maxConsecutiveEditFailures: 4, maxWindowEditFailures: 8 });
  for (let i = 0; i < 3; i++) {
    assert.equal(wd.observe("Error: Edit failed — oldString not found in src/app/page.tsx").tripped, false);
  }
  assert.equal(wd.observe("Successfully wrote src/app/page.tsx").tripped, false);
  for (let i = 0; i < 3; i++) {
    assert.equal(wd.observe("Edit failed: old_string not found").tripped, false);
  }
  const hit = wd.observe("Edit failed: old_string not found");
  assert.equal(hit.tripped, true);
  assert(hit.reason?.includes("[loop-watchdog]"));
  assert(hit.reason?.includes("不自动换模型接棒"));
});

test("StreamLoopWatchdog halts on repeated identical TypeScript compiler errors", () => {
  const wd = new StreamLoopWatchdog({ maxRepeatedErrors: 4 });
  for (let i = 1; i <= 3; i++) {
    assert.equal(
      wd.observe(`src/app/page.tsx(${10 + i},5): error TS2345: Property 'id' is missing in type 'DealInput'`).tripped,
      false,
    );
  }
  const hit = wd.observe("src/app/page.tsx(22,5): error TS2345: Property 'id' is missing in type 'DealInput'");
  assert.equal(hit.tripped, true);
  assert(hit.reason?.includes("[loop-watchdog]"));
});

test("executeWithRetry NEVER auto-switches or retries on [loop-watchdog] even when autoSwitchModel is true", async () => {
  const f = insightFixture();
  try {
    f.sm.contract.executor = "opencode";
    f.sm.contract.model = "anthropic/claude-sonnet-4-5";
    f.sm.contract.autoSwitchModel = true;
    f.sm.contract.fallbackModels = ["openai/gpt-5", "google/gemini-2.5-pro"];
    fs.writeFileSync(f.sm.paths.contractFile, JSON.stringify(f.sm.contract));

    const calls: string[] = [];
    const fakeExecutor = {
      kind: "opencode" as const,
      async executeStage(_ctx: unknown, hooks?: { modelOverride?: string }) {
        calls.push(hooks?.modelOverride || f.sm.contract.model || "");
        return {
          ok: false,
          stdout: "",
          stderr: "[loop-watchdog] 连续 6 次 Edit/匹配失败，已自动熔断止损（为保护模型额度已停止运行，不自动换模型接棒）",
          costUsd: 0,
          durationMs: 12,
        };
      },
    };

    const res = await executeWithRetry(
      fakeExecutor as never,
      { stage: "implement", contract: f.sm.contract, paths: f.sm.paths } as never,
      {},
      f.sm,
      "eng",
      2,
      undefined,
      { maxSwitches: 2, waitMs: () => 0 },
    );

    assert.equal(res.ok, false);
    assert.deepEqual(calls, ["anthropic/claude-sonnet-4-5"]);
    assert.equal(f.sm.contract.roleModels?.eng, undefined);
  } finally {
    f.cleanup();
  }
});

test("executeWithRetry does NOT auto-switch models by default when autoSwitchModel is unset", async () => {
  const f = insightFixture();
  try {
    f.sm.contract.executor = "opencode";
    f.sm.contract.model = "anthropic/claude-sonnet-4-5";
    delete f.sm.contract.autoSwitchModel;
    f.sm.contract.fallbackModels = ["openai/gpt-5"];
    fs.writeFileSync(f.sm.paths.contractFile, JSON.stringify(f.sm.contract));

    const calls: string[] = [];
    const fakeExecutor = {
      kind: "opencode" as const,
      async executeStage(_ctx: unknown, hooks?: { modelOverride?: string }) {
        calls.push(hooks?.modelOverride || f.sm.contract.model || "");
        return {
          ok: false,
          stdout: "",
          stderr: "Error: 429 Too Many Requests",
          costUsd: 0,
          durationMs: 10,
        };
      },
    };

    const res = await executeWithRetry(
      fakeExecutor as never,
      { stage: "implement", contract: f.sm.contract, paths: f.sm.paths } as never,
      {},
      f.sm,
      "eng",
      1,
      undefined,
      { maxSwitches: 2, waitMs: () => 0 },
    );

    assert.equal(res.ok, false);
    assert.deepEqual(calls, ["anthropic/claude-sonnet-4-5"]);
  } finally {
    f.cleanup();
  }
});

test("explainFailure classifies [loop-watchdog] halts as loop_halted with quota-protection copy", () => {
  const f = insightFixture();
  try {
    f.sm.state.status = "aborted";
    f.sm.state.currentStage = "implement";
    f.sm.state.stages.implement.status = "failed";
    f.sm.state.abortReason = "[loop-watchdog] 连续 6 次 Edit/匹配失败，已自动熔断止损";
    const explained = explainFailure(f.sm.state);
    assert.equal(explained.kind, "loop_halted");
    assert(explained.title.includes("熔断"));
    assert(explained.detail.includes("未自动切换模型接棒"));
  } finally {
    f.cleanup();
  }
});
