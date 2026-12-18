import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isDockerDaemonReady } from "./sandbox.ts";
import type { ExecutorKind } from "./types.ts";

export interface DoctorCheckItem {
  id: string;
  label: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
  hint?: string;
}

export interface ExecutorAvailability {
  kind: ExecutorKind;
  available: boolean;
  path?: string;
  hint: string;
}

export interface DoctorReport {
  checkedAt: string;
  ready: boolean;
  hasRealExecutor: boolean;
  recommendedExecutor: ExecutorKind;
  checks: DoctorCheckItem[];
  executors: ExecutorAvailability[];
}

function cmdPath(bin: string): string | null {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [bin], {
    encoding: "utf8",
    timeout: 3_000,
  });
  if (res.status !== 0) return null;
  const first = (res.stdout || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean);
  return first || null;
}

function cmdVersion(bin: string, args: string[]): string | null {
  const res = spawnSync(bin, args, { encoding: "utf8", timeout: 3_000 });
  if (res.status !== 0) return null;
  return (res.stdout || res.stderr || "").trim().split(/\r?\n/)[0] || null;
}

function parseNodeMajorMinor(version: string): [number, number] {
  const m = version.replace(/^v/i, "").match(/^(\d+)\.(\d+)/);
  if (!m) return [0, 0];
  return [Number(m[1]), Number(m[2])];
}

export function runEnvironmentDoctor(templateDir: string): DoctorReport {
  const nodeVer = process.version;
  const [maj, min] = parseNodeMajorMinor(nodeVer);
  const nodeOk = maj > 22 || (maj === 22 && min >= 6);

  const pnpmVer = cmdVersion("pnpm", ["-v"]);
  const gitVer = cmdVersion("git", ["--version"]);
  const dockerOk = isDockerDaemonReady();
  const templateReady = fs.existsSync(path.join(templateDir, "node_modules"));

  const opencodeBin = cmdPath("opencode");
  const claudeBin = cmdPath("claude");
  const codexBin = cmdPath("codex");

  const executors: ExecutorAvailability[] = [
    {
      kind: "opencode",
      available: Boolean(opencodeBin),
      ...(opencodeBin ? { path: opencodeBin } : {}),
      hint: opencodeBin
        ? "支持多模型动态发现与故障自动切换"
        : "未安装：可安装 OpenCode CLI 以使用任意 Provider 模型与自动回退",
    },
    {
      kind: "claude",
      available: Boolean(claudeBin),
      ...(claudeBin ? { path: claudeBin } : {}),
      hint: claudeBin
        ? "已检测到 Claude Code CLI，可直接执行全链路任务"
        : "未安装：npm i -g @anthropic-ai/claude-code",
    },
    {
      kind: "codex",
      available: Boolean(codexBin),
      ...(codexBin ? { path: codexBin } : {}),
      hint: codexBin
        ? "已检测到 Codex CLI，可直接执行全链路任务"
        : "未安装：npm i -g @openai/codex",
    },
    {
      kind: "mock",
      available: true,
      hint: "内置零配置演示模式（无需 API Key，完整跑通原型与真实 Gate 1）",
    },
  ];

  const hasRealExecutor = Boolean(opencodeBin || claudeBin || codexBin);
  const recommendedExecutor: ExecutorKind = opencodeBin
    ? "opencode"
    : claudeBin
      ? "claude"
      : codexBin
        ? "codex"
        : "mock";

  const checks: DoctorCheckItem[] = [
    {
      id: "node",
      label: "Node.js (>= 22.6)",
      ok: nodeOk,
      detail: nodeVer,
      ...(!nodeOk ? { hint: "需要 Node.js 22.6+（推荐 Node 24）以原生执行 TypeScript" } : {}),
    },
    {
      id: "pnpm",
      label: "pnpm",
      ok: Boolean(pnpmVer),
      detail: pnpmVer || "未安装",
      ...(!pnpmVer ? { hint: "运行 corepack enable 或 npm i -g pnpm 安装" } : {}),
    },
    {
      id: "git",
      label: "Git",
      ok: Boolean(gitVer),
      detail: gitVer || "未安装",
      ...(!gitVer ? { hint: "Gate 1 与 Diff 视图需要本机安装 Git" } : {}),
    },
    {
      id: "template",
      label: "Next.js 黄金脚手架依赖",
      ok: templateReady,
      detail: templateReady ? "已就绪 (node_modules)" : "尚未安装依赖",
      ...(!templateReady ? { hint: "运行 pnpm --dir templates/golden-nextjs install" } : {}),
    },
    {
      id: "docker",
      label: "Docker Daemon（可选）",
      ok: dockerOk,
      optional: true,
      detail: dockerOk ? "运行中（容器隔离）" : "未启动（自动降级为本机隔离工作区）",
    },
  ];

  const coreReady = nodeOk && Boolean(pnpmVer) && Boolean(gitVer) && templateReady;

  return {
    checkedAt: new Date().toISOString(),
    ready: coreReady,
    hasRealExecutor,
    recommendedExecutor,
    checks,
    executors,
  };
}
