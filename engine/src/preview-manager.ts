import { spawn, spawnSync } from "node:child_process";
import { sameCommit } from "./task-insights.ts";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export interface PreviewInfo {
  taskId: string;
  running: boolean;
  port?: number;
  url?: string;
  mode?: "prod" | "dev";
  startedAt?: string;
  commitHash?: string;
  lastError?: string;
}

interface ActivePreview {
  taskId: string;
  port: number;
  url: string;
  mode: "prod" | "dev";
  pid?: number;
  startedAt: string;
  commitHash?: string;
  logs: string[];
}

const activePreviews = new Map<string, ActivePreview>();

function acquireFreePort(): Promise<number> {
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

function killGroup(pid: number | undefined): void {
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

async function waitForReady(baseUrl: string, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (res.status === 200) return true;
    } catch {
      try {
        const resHome = await fetch(baseUrl, { signal: AbortSignal.timeout(1500) });
        if (resHome.status === 200) return true;
      } catch {
        // still starting
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

export function getPreviewInfo(taskId: string): PreviewInfo {
  const active = activePreviews.get(taskId);
  if (!active) return { taskId, running: false };
  return {
    taskId,
    running: true,
    port: active.port,
    url: active.url,
    mode: active.mode,
    startedAt: active.startedAt,
    commitHash: active.commitHash,
  };
}

export function stopPreview(taskId: string): PreviewInfo {
  const active = activePreviews.get(taskId);
  if (active) {
    killGroup(active.pid);
    activePreviews.delete(taskId);
  }
  return { taskId, running: false };
}

export function stopAllPreviews(): void {
  for (const id of Array.from(activePreviews.keys())) {
    stopPreview(id);
  }
}

export async function startPreview(taskId: string, workspaceDir: string, expectedCommitHash?: string): Promise<PreviewInfo> {
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: workspaceDir, encoding: "utf8", timeout: 2000 });
  const commitHash = expectedCommitHash || (head.status === 0 ? head.stdout.trim() : undefined);
  const existing = activePreviews.get(taskId);
  if (existing) {
    const alive = sameCommit(existing.commitHash, commitHash) && await waitForReady(existing.url, 2500);
    if (alive) return getPreviewInfo(taskId);
    stopPreview(taskId);
  }

  const absDir = path.resolve(workspaceDir);
  if (!fs.existsSync(path.join(absDir, "package.json"))) {
    throw new Error(`任务工作区尚未初始化: ${absDir}`);
  }

  const envFile = path.join(absDir, ".env");
  const envExample = path.join(absDir, ".env.example");
  if (!fs.existsSync(envFile) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envFile);
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    DATABASE_URL: process.env.DATABASE_URL || "file:./dev.db",
  };

  // Ensure SQLite schema is synced before starting preview
  spawnSync("pnpm", ["run", "db:push"], { cwd: absDir, env, encoding: "utf8", timeout: 30_000 });

  const port = await acquireFreePort();
  const url = `http://127.0.0.1:${port}`;
  const hasProdBuild = fs.existsSync(path.join(absDir, ".next", "BUILD_ID"));
  const mode: "prod" | "dev" = hasProdBuild ? "prod" : "dev";
  const nextSubCmd = hasProdBuild ? "start" : "dev";

  const logs: string[] = [];
  const child = spawn(
    "pnpm",
    ["exec", "next", nextSubCmd, "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: absDir,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  child.stdout?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));
  child.stderr?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));

  const entry: ActivePreview = {
    taskId,
    port,
    url,
    mode,
    pid: child.pid,
    startedAt: new Date().toISOString(),
    commitHash,
    logs,
  };
  activePreviews.set(taskId, entry);

  child.on("close", () => {
    if (activePreviews.get(taskId)?.pid === child.pid) {
      activePreviews.delete(taskId);
    }
  });

  const ready = await waitForReady(url, 30_000);
  if (!ready) {
    stopPreview(taskId);
    const tail = logs.join("").trim().split("\n").slice(-15).join("\n");
    throw new Error(`Preview 启动超时（${mode} 模式）:\n${tail || "无输出"}`);
  }

  return getPreviewInfo(taskId);
}

process.on("SIGINT", () => {
  stopAllPreviews();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopAllPreviews();
  process.exit(0);
});
