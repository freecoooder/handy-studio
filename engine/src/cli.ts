import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ExecutorKind, TaskContract } from "./types.ts";
import { TaskStateMachine } from "./state-machine.ts";
import { runDeterministicGate } from "./gate-runner.ts";
import { isDockerDaemonReady } from "./sandbox.ts";
import { runPipeline } from "./orchestrator.ts";
import { startHandyServer } from "./server.ts";
import { runEnvironmentDoctor } from "./doctor.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const RUNS_ROOT = path.join(REPO_ROOT, "runs");
const TEMPLATE_DIR = path.join(REPO_ROOT, "templates", "golden-nextjs");

function parseFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function runDoctor(): void {
  const report = runEnvironmentDoctor(TEMPLATE_DIR);
  console.log("HANDY Studio · 环境自检 (Doctor)");
  for (const c of report.checks) {
    const badge = c.ok ? "✓" : c.optional ? "•" : "✗";
    console.log(`  ${c.label.padEnd(22)} : ${c.detail} ${badge}`);
    if (c.hint) console.log(`    ↳ ${c.hint}`);
  }
  console.log("\n可用执行器 (Bring Your Own Coding CLI):");
  for (const ex of report.executors) {
    const status = ex.available ? `${ex.path || "built-in"} ✓` : "missing";
    console.log(`  ${ex.kind.padEnd(14)} : ${status}`);
  }
  console.log(`\n推荐默认执行器 : ${report.recommendedExecutor}`);
}

function createContractCommand(args: string[]): void {
  const title = parseFlag(args, "--title") || "团队需求收集与排期看板";
  const goal =
    parseFlag(args, "--goal") ||
    "做一个简洁的团队需求收集与排期看板：支持提交需求表单、状态流转（待评估/排期中/进行中/已完成）、按状态筛选与关键字搜索、右侧详情抽屉、SQLite 持久化、完整空状态与表单校验报错提示。";
  const executor = (parseFlag(args, "--executor") || "opencode") as ExecutorKind;
  const model = parseFlag(args, "--model");
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  const taskId = parseFlag(args, "--task-id") || `task_${stamp}`;

  const contract: TaskContract = {
    taskId,
    title,
    goal,
    stack: "Next.js (App Router) + TypeScript + Tailwind + shadcn + SQLite/Prisma + Playwright",
    createdAt: now.toISOString(),
    clarifications: [
      { question: "首版面向什么场景与部署形态？", answer: "0→1 标准全栈 Web 应用，本机可直接启动 Preview" },
      { question: "视觉风格与响应式要求？", answer: "简洁高可读现代卡片风，同时适配 1280px 桌面与 390px 移动端" },
      { question: "允许 Mock 的外部依赖？", answer: "邮件/IM 通知与外部 SSO 允许 Mock，核心业务数据必须真实落 SQLite" },
    ],
    autonomyPolicy: {
      reversibleDecisions: "auto_proceed_with_log",
      irreversibleActions: ["merge_main", "prod_deploy", "paid_external_api"],
    },
    limits: {
      maxQaFixRounds: 3,
      maxGateFixRounds: 3,
      maxWallClockMinutes: 90,
      maxCommandTimeoutSec: 600,
      maxTokenBudgetUsd: 15,
    },
    mockAllowed: ["email_notify", "im_webhook", "sso_oauth"],
    executor,
    ...(model ? { model } : {}),
    sandboxMode: isDockerDaemonReady() ? "docker" : "local",
  };

  const sm = TaskStateMachine.create(RUNS_ROOT, contract);
  console.log(`✓ 已创建并锁定任务契约: ${sm.paths.contractFile}`);
  console.log(`  taskId   : ${contract.taskId}`);
  console.log(`  executor : ${contract.executor}${contract.model ? ` (${contract.model})` : ""}`);
  console.log(`  sandbox  : ${contract.sandboxMode}`);
}

async function runGateCommand(args: string[]): Promise<void> {
  const target = args[0] && !args[0].startsWith("--") ? args[0] : TEMPLATE_DIR;
  const absTarget = path.resolve(target);
  const ssIdx = args.indexOf("--screenshots");
  const screenshotDir =
    ssIdx >= 0 && args[ssIdx + 1]
      ? path.resolve(args[ssIdx + 1])
      : process.env.SCREENSHOT_DIR
        ? path.resolve(process.env.SCREENSHOT_DIR)
        : undefined;
  console.log(`运行 Gate 1 确定性硬门禁: ${absTarget}`);
  const report = await runDeterministicGate({
    workspaceDir: absTarget,
    screenshotDir,
    reportOutPath: path.join(absTarget, "test-results", "gate1-report.json"),
  });

  console.log(`\nGate 1 报告 · commit=${report.commitHash}${report.gitDirty ? " (dirty)" : ""}`);
  for (const c of report.checks) {
    console.log(`  [${c.passed ? "PASS" : "FAIL"}] ${c.name.padEnd(16)} ${c.summary}`);
    if (!c.passed && c.logSnippet) {
      console.log("    --- failure tail ---");
      console.log(
        c.logSnippet
          .split("\n")
          .map((l) => `    ${l}`)
          .join("\n"),
      );
    }
  }
  console.log(`  截图数: ${report.screenshots.length}`);
  console.log(`  总耗时: ${(report.durationMs / 1000).toFixed(1)}s · 结论: ${report.passed ? "PASS ✓" : "FAIL ✗"}`);
  if (!report.passed) process.exit(2);
}

async function runTaskCommand(args: string[], isResume = false): Promise<void> {
  const target = args[0];
  if (!target) {
    console.error("用法: handy run <taskId | path/to/contract.json>");
    process.exit(1);
  }
  let sm: TaskStateMachine;
  if (target.endsWith(".json") && fs.existsSync(target)) {
    const contract = JSON.parse(fs.readFileSync(target, "utf8")) as TaskContract;
    const stateFile = path.join(RUNS_ROOT, contract.taskId, "state.json");
    sm = fs.existsSync(stateFile)
      ? TaskStateMachine.load(RUNS_ROOT, contract.taskId)
      : TaskStateMachine.create(RUNS_ROOT, contract);
  } else {
    sm = TaskStateMachine.load(RUNS_ROOT, target);
  }
  if (isResume) {
    sm.resetActiveWindow();
  }

  const res = await runPipeline(sm, {
    repoRoot: REPO_ROOT,
    runsRoot: RUNS_ROOT,
    templateDir: TEMPLATE_DIR,
  });

  console.log(`\n流水线结束 · status=${res.status.toUpperCase()}`);
  console.log(`  Delivery Bundle : ${res.deliveryMdPath}`);
  console.log(`  Event Log       : ${sm.paths.eventsFile}`);
  if (res.status !== "delivered") process.exit(2);
}

function statusCommand(args: string[]): void {
  const taskId = args[0];
  if (!taskId) {
    if (!fs.existsSync(RUNS_ROOT)) {
      console.log("暂无任务记录（runs/ 为空）");
      return;
    }
    const ids = fs.readdirSync(RUNS_ROOT).filter((d) => fs.existsSync(path.join(RUNS_ROOT, d, "state.json")));
    if (!ids.length) {
      console.log("暂无任务记录");
      return;
    }
    for (const id of ids.sort()) {
      const sm = TaskStateMachine.load(RUNS_ROOT, id);
      console.log(
        `${id.padEnd(22)} status=${sm.state.status.padEnd(11)} commit=${(sm.state.lastCommitHash || "-").padEnd(9)} gateFix=${sm.state.gateFixRound} qaFix=${sm.state.qaFixRound}`,
      );
    }
    return;
  }

  const sm = TaskStateMachine.load(RUNS_ROOT, taskId);
  console.log(`Task: ${sm.contract.taskId} — ${sm.contract.title}`);
  console.log(`Status: ${sm.state.status} | Commit: ${sm.state.lastCommitHash || "-"} | Spent: $${sm.state.spentBudgetUsd}`);
  for (const [stage, cp] of Object.entries(sm.state.stages)) {
    console.log(`  - ${stage.padEnd(10)} ${cp.status.padEnd(8)} attempts=${cp.attempts}`);
  }
}

async function main(): Promise<void> {
  const [, , cmd, ...rawRest] = process.argv;
  const rest = rawRest[0] === "--" ? rawRest.slice(1) : rawRest;
  switch (cmd) {
    case "doctor":
      runDoctor();
      break;
    case "init-contract":
      createContractCommand(rest);
      break;
    case "gate":
      await runGateCommand(rest);
      break;
    case "run":
      await runTaskCommand(rest, false);
      break;
    case "resume":
      await runTaskCommand(rest, true);
      break;
    case "status":
      statusCommand(rest);
      break;
    case "serve": {
      const port = Number(parseFlag(rest, "--port") || process.env.PORT || 4310);
      const host = parseFlag(rest, "--host") || "127.0.0.1";
      startHandyServer({
        repoRoot: REPO_ROOT,
        runsRoot: RUNS_ROOT,
        templateDir: TEMPLATE_DIR,
        port,
        host,
      });
      break;
    }
    default:
      console.log("HANDY M0 Headless CLI");
      console.log("  serve [--port 4310]                      启动后端服务 + 实时可视化观测工作台");
      console.log("  doctor                                   检查本地环境与脚手架");
      console.log("  init-contract [--title ...] [--executor] 创建并锁定睡前契约 contract.json");
      console.log("  gate [workspaceDir]                      独立运行确定性 Gate 1 硬门禁");
      console.log("  run <taskId | contract.json>             启动端到端无人值守流水线");
      console.log("  resume <taskId>                          从最近检查点断点续跑");
      console.log("  status [taskId]                          查看任务状态机进度");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
