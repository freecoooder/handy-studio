import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { startHandyServer } from "../src/server.ts";
import { TaskStateMachine } from "../src/state-machine.ts";
import type { TaskContract } from "../src/types.ts";

test("task deletion and preview validation use isolated runs without touching user tasks", async () => {
  const runsRoot = fs.mkdtempSync(path.join(os.tmpdir(), "handy-task-deletion-"));
  const sourceRepoRoot = fileURLToPath(new URL("../..", import.meta.url));
  const repoRoot = path.join(runsRoot, "repository");
  fs.mkdirSync(repoRoot);
  const createTask = (taskId: string, executor: TaskContract["executor"] = "mock") => TaskStateMachine.create(runsRoot, {
    taskId, title: "Disposable test task", goal: "Verify task deletion", stack: "Next.js",
    createdAt: new Date().toISOString(), clarifications: [],
    autonomyPolicy: { reversibleDecisions: "auto_proceed_with_log", irreversibleActions: [] },
    limits: { maxQaFixRounds: 0, maxGateFixRounds: 0, maxWallClockMinutes: 1, maxCommandTimeoutSec: 1, maxTokenBudgetUsd: 1 },
    mockAllowed: [], executor, sandboxMode: "local", enabledStages: ["spec"],
  });
  const server = startHandyServer({ repoRoot, runsRoot, templateDir: path.join(sourceRepoRoot, "templates/golden-nextjs"), port: 0 });
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    const request = (url: string, method = "GET") => fetch(base + url, { method });
    assert.equal((await request("/api/tasks/invalid%20id", "DELETE")).status, 400);
    assert.equal((await request("/api/tasks/missing", "DELETE")).status, 404);

    const disposable = createTask("disposable");
    fs.writeFileSync(path.join(disposable.paths.artifactsDir, "spec.md"), "fixture");
    fs.writeFileSync(path.join(disposable.paths.artifactsDir, ".DS_Store"), "hidden");
    const snapshot = await (await request("/api/tasks/disposable")).json();
    assert(snapshot.artifacts.includes("artifacts/spec.md"));
    assert(!snapshot.artifacts.some((f: string) => f.includes(".DS_Store")));
    assert.equal((await request("/api/tasks/disposable", "DELETE")).status, 200);
    assert(!fs.existsSync(disposable.paths.root));

    const invalid = createTask("invalid_preview", "opencode");
    assert.equal((await request("/api/tasks/invalid_preview/preview/start", "POST")).status, 409);
    assert(fs.existsSync(invalid.paths.root));

    const running = createTask("running");
    assert.equal((await request("/api/tasks/running/resume", "POST")).status, 200);
    assert.equal((await request("/api/tasks/running", "DELETE")).status, 409);
    assert(fs.existsSync(running.paths.root));
    await request("/api/tasks/running/cancel", "POST");
    for (let i = 0; i < 30; i++) {
      const health = await (await request("/api/health")).json();
      if (!health.activeRuns.includes("running")) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal((await request("/api/tasks/running", "DELETE")).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(runsRoot, { recursive: true, force: true });
  }
});
