import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  buildDefaultFallbackPool,
  parseOpencodeModelsOutput,
  pickNextFallbackModel,
} from "../src/model-catalog.ts";
import { executeWithRetry } from "../src/orchestrator.ts";
import { startHandyServer } from "../src/server.ts";
import { TaskStateMachine } from "../src/state-machine.ts";
import { insightFixture } from "./fixtures.ts";

test("parseOpencodeModelsOutput and buildDefaultFallbackPool organize multi-provider models cleanly", () => {
  const sample = [
    "anthropic/claude-sonnet-4-5",
    "openai/gpt-5",
    "google/gemini-2.5-pro",
    "deepseek/deepseek-chat",
    "openrouter/anthropic/claude-sonnet-4.5",
    "ollama/qwen2.5-coder:32b",
    "anthropic/claude-sonnet-4-5",
  ].join("\n");

  const parsed = parseOpencodeModelsOutput(sample);
  assert.equal(parsed.length, 6);
  assert.deepEqual(
    parsed.map((m) => m.provider),
    ["anthropic", "openai", "google", "deepseek", "openrouter", "ollama"],
  );
  const pool = buildDefaultFallbackPool(parsed, "anthropic/claude-sonnet-4-5");
  assert(!pool.includes("anthropic/claude-sonnet-4-5"));
  assert.equal(pool[0], "openai/gpt-5");
  assert(pool.includes("google/gemini-2.5-pro"));
  assert(pool.includes("deepseek/deepseek-chat"));

  const attempted = new Set<string>(["anthropic/claude-sonnet-4-5", "openai/gpt-5"]);
  const next = pickNextFallbackModel("openai/gpt-5", attempted, pool);
  assert.equal(next, "google/gemini-2.5-pro");
});

test("executeWithRetry automatically switches to next fallback model on 429/timeout and persists roleModels", async () => {
  const f = insightFixture();
  try {
    f.sm.contract.executor = "opencode";
    f.sm.contract.model = "anthropic/claude-sonnet-4-5";
    f.sm.contract.autoSwitchModel = true;
    f.sm.contract.fallbackModels = [
      "openai/gpt-5",
      "google/gemini-2.5-pro",
    ];
    fs.writeFileSync(f.sm.paths.contractFile, JSON.stringify(f.sm.contract));

    const calls: string[] = [];
    const fakeExecutor = {
      kind: "opencode" as const,
      async executeStage(_ctx: unknown, hooks?: { modelOverride?: string }) {
        const used = hooks?.modelOverride || f.sm.contract.model || "";
        calls.push(used);
        if (calls.length === 1) {
          return { ok: false, stdout: "", stderr: "Error: Model unavailable: anthropic/claude-sonnet-4-5", costUsd: 0, durationMs: 10 };
        }
        if (calls.length === 2 || calls.length === 3) {
          return { ok: false, stdout: "", stderr: "[idle-timeout] no output for 240s", costUsd: 0, durationMs: 10 };
        }
        return { ok: true, stdout: "implemented cleanly", stderr: "", costUsd: 0, durationMs: 10 };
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

    assert.equal(res.ok, true);
    assert.deepEqual(calls, [
      "anthropic/claude-sonnet-4-5",
      "openai/gpt-5",
      "openai/gpt-5",
      "google/gemini-2.5-pro",
    ]);
    const reloaded = TaskStateMachine.load(f.root, "verify");
    assert.equal(reloaded.contract.roleModels?.eng, "google/gemini-2.5-pro");
  } finally {
    f.cleanup();
  }
});

test("GET /api/models, GET /api/doctor, and PATCH /api/tasks/:id/model-policy work without proprietary dependencies", async () => {
  const f = insightFixture();
  const repoRoot = path.join(f.root, "repository");
  fs.mkdirSync(repoRoot);
  const server = startHandyServer({ repoRoot, runsRoot: f.root, templateDir: f.input.templateDir, port: 0 });
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    f.persist();

    const modelsRes = await (await fetch(`${base}/api/models`)).json();
    assert(Array.isArray(modelsRes.models) && modelsRes.models.length >= 4);
    assert(Array.isArray(modelsRes.providers) && modelsRes.providers.length >= 1);
    assert(Array.isArray(modelsRes.groups) && modelsRes.groups.length >= 1);
    assert(Array.isArray(modelsRes.defaultFallbackPool) && modelsRes.defaultFallbackPool.length >= 2);
    assert(typeof modelsRes.defaultModel === "string" && modelsRes.defaultModel.includes("/"));

    const doctorRes = await (await fetch(`${base}/api/doctor`)).json();
    assert.equal(typeof doctorRes.ready, "boolean");
    assert(Array.isArray(doctorRes.checks) && doctorRes.checks.length >= 4);
    assert(Array.isArray(doctorRes.executors) && doctorRes.executors.some((e: { kind: string; available: boolean }) => e.kind === "mock" && e.available));
    assert(["opencode", "claude", "codex", "mock"].includes(doctorRes.recommendedExecutor));

    const patchRes = await fetch(`${base}/api/tasks/verify/model-policy`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        autoSwitchModel: false,
        fallbackModels: ["openai/gpt-5", "google/gemini-2.5-pro"],
      }),
    });
    assert.equal(patchRes.status, 200);
    const policy = await patchRes.json();
    assert.equal(policy.autoSwitchModel, false);
    assert.deepEqual(policy.fallbackModels, ["openai/gpt-5", "google/gemini-2.5-pro"]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    f.cleanup();
  }
});
