import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { GateCheckResult, GateCommandSpec, GatePresetKind, GateReport } from "./types.ts";
import { resolveGatePlan } from "./gate-presets.ts";

export interface GateRunnerOptions {
  workspaceDir: string;
  screenshotDir?: string;
  reportOutPath?: string;
  commandTimeoutMs?: number;
  healthTimeoutMs?: number;
  gatePreset?: GatePresetKind;
  gateCommands?: GateCommandSpec[];
  onCheckStart?: (name: string) => void;
  onCheckDone?: (check: GateCheckResult) => void;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Failed to acquire ephemeral port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

function runShellStepAsync(
  name: string,
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<GateCheckResult> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn("bash", ["-lc", command], {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: string[] = [];
    let timedOut = false;
    child.stdout?.on("data", (d: Buffer) => chunks.push(d.toString("utf8")));
    child.stderr?.on("data", (d: Buffer) => chunks.push(d.toString("utf8")));

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child.pid);
    }, timeoutMs);

    const done = (exitCode: number, errMsg?: string) => {
      clearTimeout(timer);
      const durationMs = Date.now() - t0;
      const combined = chunks.join("").trim();
      const lines = combined ? combined.split("\n") : [];
      const logSnippet = lines.slice(-30).join("\n");
      const passed = exitCode === 0 && !timedOut && !errMsg;
      resolve({
        name,
        command,
        passed,
        exitCode: timedOut ? 124 : exitCode,
        durationMs,
        summary: passed
          ? `PASS (${(durationMs / 1000).toFixed(1)}s)`
          : timedOut
            ? `TIMEOUT (${Math.round(timeoutMs / 1000)}s)`
            : errMsg
              ? `ERROR: ${errMsg}`
              : `FAIL (exit ${exitCode}, ${(durationMs / 1000).toFixed(1)}s)`,
        logSnippet: passed ? undefined : logSnippet,
      });
    };

    child.on("error", (err) => done(1, err.message));
    child.on("close", (code) => done(code ?? 1));
  });
}

function inspectGitHead(cwd: string): { commitHash: string; gitDirty: boolean } {
  const rev = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd,
    encoding: "utf8",
  });
  const commitHash = rev.status === 0 ? rev.stdout.trim() : "no-git-commit";
  const st = spawnSync("git", ["status", "--porcelain"], {
    cwd,
    encoding: "utf8",
  });
  const gitDirty = st.status === 0 ? st.stdout.trim().length > 0 : true;
  return { commitHash, gitDirty };
}

async function waitForHealth(
  url: string,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; body: string }> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 0;
  let lastBody = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      lastStatus = res.status;
      lastBody = await res.text();
      if (res.status === 200) {
        try {
          const parsed = JSON.parse(lastBody) as { status?: string };
          if (parsed.status === "ok") {
            return { ok: true, status: 200, body: lastBody };
          }
        } catch {
          // Wait until valid JSON status:ok
        }
      }
    } catch (err) {
      lastBody = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return { ok: false, status: lastStatus, body: lastBody };
}

function killProcessGroup(pid: number | undefined): void {
  if (!pid) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already exited
    }
  }
}

/**
 * Deterministic Gate 1 Runner (zero LLM, zero hallucination):
 *   1. Prisma DB push & generate
 *   2. TypeScript strict typecheck (0 errors)
 *   3. ESLint (0 errors)
 *   4. Vitest unit/API tests
 *   5. Next.js production build
 *   6. Start production server on ephemeral port & verify GET /api/health == 200
 *   7. Run Playwright E2E suite (0 console errors, 0 uncaught page errors, 0 5xx) + capture screenshots
 */
export async function runDeterministicGate(options: GateRunnerOptions): Promise<GateReport> {
  const startedAt = Date.now();
  const workspaceDir = path.resolve(options.workspaceDir);
  const commandTimeoutMs = options.commandTimeoutMs ?? 180_000;
  const healthTimeoutMs = options.healthTimeoutMs ?? 30_000;
  const screenshotDir = options.screenshotDir
    ? path.resolve(options.screenshotDir)
    : path.join(workspaceDir, "test-results", "screenshots");

  const plan = resolveGatePlan(workspaceDir, options.gatePreset || "auto", options.gateCommands);
  const { commitHash, gitDirty } = inspectGitHead(workspaceDir);

  if (!plan.useGoldenNextjsPipeline) {
    const checks: GateCheckResult[] = [];
    const baseEnv: NodeJS.ProcessEnv = { ...process.env, CI: "true" };
    for (const step of plan.commands) {
      options.onCheckStart?.(step.name);
      const res = await runShellStepAsync(step.name, step.command, workspaceDir, baseEnv, commandTimeoutMs);
      checks.push(res);
      options.onCheckDone?.(res);
    }
    const report: GateReport = {
      timestamp: new Date().toISOString(),
      workspaceDir,
      commitHash,
      gitDirty,
      passed: checks.length > 0 && checks.every((c) => c.passed),
      durationMs: Date.now() - startedAt,
      checks,
      screenshots: [],
    };
    if (options.reportOutPath) {
      fs.mkdirSync(path.dirname(options.reportOutPath), { recursive: true });
      fs.writeFileSync(options.reportOutPath, JSON.stringify(report, null, 2) + "\n", "utf8");
    }
    return report;
  }

  if (!fs.existsSync(path.join(workspaceDir, "package.json"))) {
    throw new Error(`Workspace missing package.json: ${workspaceDir}`);
  }

  // Ensure .env exists for SQLite Prisma
  const envFile = path.join(workspaceDir, ".env");
  const envExample = path.join(workspaceDir, ".env.example");
  if (!fs.existsSync(envFile) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envFile);
  }

  const absDbPath = path.join(workspaceDir, "prisma", "dev.db");
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "true",
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: `file:${absDbPath}`,
  };

  const checks: GateCheckResult[] = [];
  let previewPort: number | undefined;
  let screenshots: string[] = [];

  // Step 1: Sync Prisma schema & generate client ONCE
  options.onCheckStart?.("db_sync");
  const dbRes = await runShellStepAsync(
    "db_sync",
    "pnpm run db:generate && pnpm run db:push",
    workspaceDir,
    baseEnv,
    commandTimeoutMs,
  );
  checks.push(dbRes);
  options.onCheckDone?.(dbRes);

  let allPassed = dbRes.passed;

  // Step 2: Run typecheck (tsc only, skipping redundant prisma generate), lint, and unit_test in parallel!
  if (allPassed) {
    const parallelSteps: Array<{ name: string; command: string }> = [
      { name: "typecheck", command: "pnpm exec tsc --noEmit" },
      { name: "lint", command: "pnpm run lint" },
      { name: "unit_test", command: "pnpm run test" },
    ];
    for (const s of parallelSteps) options.onCheckStart?.(s.name);
    const parallelResults = await Promise.all(
      parallelSteps.map(async (step) => {
        const res = await runShellStepAsync(step.name, step.command, workspaceDir, baseEnv, commandTimeoutMs);
        options.onCheckDone?.(res);
        return res;
      }),
    );
    checks.push(...parallelResults);
    if (parallelResults.some((r) => !r.passed)) {
      allPassed = false;
    }
  }

  // Step 3: Production Next.js build (skip redundant prisma generate since db_sync already ran)
  if (allPassed) {
    options.onCheckStart?.("build");
    const buildRes = await runShellStepAsync(
      "build",
      "pnpm exec next build",
      workspaceDir,
      baseEnv,
      commandTimeoutMs,
    );
    checks.push(buildRes);
    options.onCheckDone?.(buildRes);
    if (!buildRes.passed) allPassed = false;
  }

  if (allPassed) {
    previewPort = await getFreePort();
    const baseUrl = `http://127.0.0.1:${previewPort}`;
    const serverLogs: string[] = [];

    const serverProc = spawn(
      "pnpm",
      ["exec", "next", "start", "--hostname", "127.0.0.1", "--port", String(previewPort)],
      {
        cwd: workspaceDir,
        env: baseEnv,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    serverProc.stdout?.on("data", (chunk: Buffer) => serverLogs.push(chunk.toString("utf8")));
    serverProc.stderr?.on("data", (chunk: Buffer) => serverLogs.push(chunk.toString("utf8")));

    try {
      options.onCheckStart?.("preview_health");
      const healthStart = Date.now();
      const health = await waitForHealth(`${baseUrl}/api/health`, healthTimeoutMs);
      const healthDuration = Date.now() - healthStart;
      const healthCheck: GateCheckResult = {
        name: "preview_health",
        command: `GET ${baseUrl}/api/health`,
        passed: health.ok,
        exitCode: health.ok ? 0 : 1,
        durationMs: healthDuration,
        summary: health.ok
          ? `PASS HTTP 200 (${(healthDuration / 1000).toFixed(1)}s)`
          : `FAIL HTTP ${health.status}: ${health.body.slice(0, 200)}`,
        logSnippet: health.ok ? undefined : serverLogs.join("").split("\n").slice(-25).join("\n"),
      };
      checks.push(healthCheck);
      options.onCheckDone?.(healthCheck);

      if (!health.ok) {
        allPassed = false;
      } else {
        fs.mkdirSync(screenshotDir, { recursive: true });
        const e2eEnv: NodeJS.ProcessEnv = {
          ...baseEnv,
          BASE_URL: baseUrl,
          SCREENSHOT_DIR: screenshotDir,
        };
        options.onCheckStart?.("playwright_e2e");
        const e2eResult = await runShellStepAsync(
          "playwright_e2e",
          "pnpm run test:e2e",
          workspaceDir,
          e2eEnv,
          commandTimeoutMs,
        );
        checks.push(e2eResult);
        options.onCheckDone?.(e2eResult);
        if (!e2eResult.passed) {
          allPassed = false;
        }
        if (fs.existsSync(screenshotDir)) {
          screenshots = fs
            .readdirSync(screenshotDir)
            .filter((f) => f.endsWith(".png"))
            .sort()
            .map((f) => path.join(screenshotDir, f));
        }
      }
    } finally {
      killProcessGroup(serverProc.pid);
    }
  }

  const report: GateReport = {
    timestamp: new Date().toISOString(),
    workspaceDir,
    commitHash,
    gitDirty,
    passed: allPassed,
    durationMs: Date.now() - startedAt,
    previewPort,
    checks,
    screenshots,
  };

  if (options.reportOutPath) {
    fs.mkdirSync(path.dirname(options.reportOutPath), { recursive: true });
    fs.writeFileSync(options.reportOutPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  return report;
}
