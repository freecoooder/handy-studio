import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AcItem, ExecutorKind, GateReport, QaReport, StageId } from "./types.ts";
import type { RoleSpec, StagePromptContext } from "./roles.ts";
import { buildStagePrompt } from "./roles.ts";
import { StreamLoopWatchdog } from "./loop-watchdog.ts";

export interface ExecutionResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  costUsd: number;
  durationMs: number;
  sessionId?: string;
}

export interface ExecuteHooks {
  onLine?: (stream: "stdout" | "stderr", line: string) => void;
  onSessionId?: (sessionId: string) => void;
  signal?: AbortSignal;
  modelOverride?: string;
}

export interface AgentExecutor {
  kind: ExecutorKind;
  executeStage(ctx: StagePromptContext, hooks?: ExecuteHooks): Promise<ExecutionResult>;
}

function stripAnsi(s: string): string {
  return s.replace(/\u001b\[[0-9;]*m/g, "");
}

function spawnStreaming(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  hooks?: ExecuteHooks,
  idleTimeoutMs = 240_000,
): Promise<{ code: number; stdout: string; stderr: string; durationMs: number }> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const outChunks: string[] = [];
    const errChunks: string[] = [];
    let outBuf = "";
    let errBuf = "";
    let settled = false;

    let killEscalationTimer: ReturnType<typeof setTimeout> | null = null;
    let forceSettleTimer: ReturnType<typeof setTimeout> | null = null;

    const killTree = () => {
      if (!child.pid) return;
      const sendSig = (sig: NodeJS.Signals) => {
        try {
          process.kill(-child.pid!, sig);
        } catch {
          try {
            child.kill(sig);
          } catch {
            // already exited
          }
        }
      };
      sendSig("SIGTERM");
      if (!killEscalationTimer) {
        killEscalationTimer = setTimeout(() => {
          if (settled) return;
          sendSig("SIGKILL");
        }, 3_000);
      }
      if (!forceSettleTimer) {
        forceSettleTimer = setTimeout(() => {
          if (settled) return;
          errChunks.push("\n[force-close] child process refused to exit after SIGKILL\n");
          finish(1);
        }, 6_000);
      }
    };

    const watchdog = new StreamLoopWatchdog();
    const observeWatchdog = (cleanLine: string) => {
      if (settled || watchdog.tripped) return;
      const hit = watchdog.observe(cleanLine);
      if (hit.tripped && hit.reason) {
        errChunks.push(`\n${hit.reason}\n`);
        hooks?.onLine?.("stderr", hit.reason);
        killTree();
      }
    };

    const flushLines = (stream: "stdout" | "stderr", chunk: string) => {
      const next = (stream === "stdout" ? outBuf : errBuf) + chunk;
      const parts = next.split(/\r?\n/);
      const tail = parts.pop() ?? "";
      if (stream === "stdout") outBuf = tail;
      else errBuf = tail;
      for (const p of parts) {
        const clean = stripAnsi(p).trim();
        if (clean) {
          hooks?.onLine?.(stream, clean);
          observeWatchdog(clean);
        }
      }
    };

    const idleMs = timeoutMs > 0 ? Math.min(idleTimeoutMs, timeoutMs) : idleTimeoutMs;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (settled) return;
        const msg = `[idle-timeout] no output for ${Math.round(idleMs / 1000)}s (upstream stall)`;
        errChunks.push(`\n${msg}\n`);
        hooks?.onLine?.("stderr", msg);
        killTree();
      }, idleMs);
    };
    resetIdleTimer();

    child.stdout?.on("data", (buf: Buffer) => {
      resetIdleTimer();
      const text = buf.toString("utf8");
      outChunks.push(text);
      flushLines("stdout", text);
    });

    child.stderr?.on("data", (buf: Buffer) => {
      resetIdleTimer();
      const text = buf.toString("utf8");
      errChunks.push(text);
      flushLines("stderr", text);
    });

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            if (settled) return;
            const msg = `[timeout] command exceeded ${Math.round(timeoutMs / 1000)}s`;
            errChunks.push(`\n${msg}\n`);
            hooks?.onLine?.("stderr", msg);
            killTree();
          }, timeoutMs)
        : null;

    const onAbort = () => {
      if (settled) return;
      const msg = "[aborted] cancelled by user";
      errChunks.push(`\n${msg}\n`);
      hooks?.onLine?.("stderr", msg);
      killTree();
    };
    hooks?.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (idleTimer) clearTimeout(idleTimer);
      if (killEscalationTimer) clearTimeout(killEscalationTimer);
      if (forceSettleTimer) clearTimeout(forceSettleTimer);
      hooks?.signal?.removeEventListener("abort", onAbort);
      if (outBuf.trim()) hooks?.onLine?.("stdout", stripAnsi(outBuf).trim());
      if (errBuf.trim()) hooks?.onLine?.("stderr", stripAnsi(errBuf).trim());
      resolve({
        code,
        stdout: outChunks.join(""),
        stderr: errChunks.join(""),
        durationMs: Date.now() - t0,
      });
    };

    child.on("error", (err) => {
      errChunks.push(err.message);
      finish(1);
    });
    child.on("close", (code) => {
      finish(code ?? 1);
    });
  });
}

function resolveStageModel(ctx: StagePromptContext, fallbackModel?: string): string | undefined {
  const roleId = ctx.customRole ? ctx.customRole.id : describeStageRole(ctx.stage);
  // Hot-read latest contract.json if available so mid-run per-role model overrides take effect cleanly
  let liveRoleModels = ctx.contract.roleModels;
  try {
    if (fs.existsSync(ctx.paths.contractFile)) {
      const latest = JSON.parse(fs.readFileSync(ctx.paths.contractFile, "utf8")) as {
        roleModels?: Partial<Record<RoleSpec["id"], string>>;
      };
      if (latest.roleModels) liveRoleModels = latest.roleModels;
    }
  } catch {
    // ignore read error and fall back to in-memory contract
  }
  return liveRoleModels?.[roleId] || ctx.customRole?.model || ctx.contract.model || fallbackModel;
}

function findOpencodeSessionByTitle(repoRoot: string, title: string): string | undefined {
  for (const extra of [[], ["--standalone"]]) {
    try {
      const res = spawnSync(
        "opencode",
        ["session", "list", "--format", "json", "-n", "25", ...extra],
        { cwd: repoRoot, encoding: "utf8", timeout: 6_000 },
      );
      if (res.status !== 0 || !res.stdout) continue;
      const list = JSON.parse(res.stdout) as Array<{ id?: string; title?: string }>;
      const match = list.find((s) => s.title === title && s.id);
      if (match?.id) return match.id;
    } catch {
      // try fallback
    }
  }
  return undefined;
}

function deleteOpencodeSession(repoRoot: string, sessionId: string): void {
  try {
    const res = spawnSync("opencode", ["session", "delete", sessionId], {
      cwd: repoRoot,
      encoding: "utf8",
      timeout: 8_000,
    });
    if (res.status !== 0) {
      spawnSync("opencode", ["session", "delete", "--standalone", sessionId], {
        cwd: repoRoot,
        encoding: "utf8",
        timeout: 8_000,
      });
    }
  } catch {
    // best-effort cleanup
  }
}

function createOpencodeExecutor(timeoutMs: number, model?: string): AgentExecutor {
  return {
    kind: "opencode",
    async executeStage(ctx: StagePromptContext, hooks?: ExecuteHooks): Promise<ExecutionResult> {
      const { cwd, prompt } = buildStagePrompt(ctx);
      const stageModel = hooks?.modelOverride || resolveStageModel(ctx, model);
      const nonce = Math.random().toString(36).slice(2, 6);
      const sessionTitle = `HANDY ${ctx.contract.taskId} ${ctx.stage} #${nonce}`;
      const repoRoot = ctx.repoRoot || path.resolve(ctx.paths.root, "../..");
      const args = [
        "run",
        "--standalone",
        "--auto",
        "--thinking",
        "--title",
        sessionTitle,
      ];
      if (stageModel) {
        args.push("--model", stageModel);
      }
      args.push(prompt);

      let discoveredSessionId: string | undefined;
      const discoverTimer = setTimeout(() => {
        const sid = findOpencodeSessionByTitle(repoRoot, sessionTitle);
        if (sid) {
          discoveredSessionId = sid;
          hooks?.onSessionId?.(sid);
        }
      }, 4_500);

      const idleTimeoutMs = stageModel && /#(high|xhigh)\b/i.test(stageModel) ? 480_000 : 240_000;
      const res = await spawnStreaming("opencode", args, cwd, timeoutMs, hooks, idleTimeoutMs);
      clearTimeout(discoverTimer);

      if (!discoveredSessionId) {
        const sid = findOpencodeSessionByTitle(repoRoot, sessionTitle);
        if (sid) {
          discoveredSessionId = sid;
          hooks?.onSessionId?.(sid);
        }
      }

      // Prevent opencode background service from resurrecting killed/aborted/timed-out HANDY sessions
      if (res.code !== 0 && discoveredSessionId) {
        deleteOpencodeSession(repoRoot, discoveredSessionId);
        hooks?.onLine?.(
          "stderr",
          `[session-cleanup] purged aborted opencode session ${discoveredSessionId} to prevent background resurrection`,
        );
      }

      return {
        ok: res.code === 0,
        stdout: res.stdout,
        stderr: res.stderr,
        costUsd: 0,
        durationMs: res.durationMs,
        sessionId: discoveredSessionId,
      };
    },
  };
}

function createClaudeExecutor(timeoutMs: number, model?: string): AgentExecutor {
  return {
    kind: "claude",
    async executeStage(ctx: StagePromptContext, hooks?: ExecuteHooks): Promise<ExecutionResult> {
      const { role, cwd, prompt } = buildStagePrompt(ctx);
      const stageModel = hooks?.modelOverride || resolveStageModel(ctx, model);
      const args = [
        "-p",
        prompt,
        "--output-format",
        "json",
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        role.allowedTools.join(","),
      ];
      if (stageModel) {
        args.push("--model", stageModel);
      }
      const res = await spawnStreaming("claude", args, cwd, timeoutMs, hooks);
      let costUsd = 0;
      if (res.stdout) {
        try {
          const parsed = JSON.parse(res.stdout) as { total_cost_usd?: number };
          if (typeof parsed.total_cost_usd === "number") costUsd = parsed.total_cost_usd;
        } catch {
          // non-JSON output fallback
        }
      }
      return {
        ok: res.code === 0,
        stdout: res.stdout,
        stderr: res.stderr,
        costUsd,
        durationMs: res.durationMs,
      };
    },
  };
}

function createCodexExecutor(timeoutMs: number, model?: string): AgentExecutor {
  return {
    kind: "codex",
    async executeStage(ctx: StagePromptContext, hooks?: ExecuteHooks): Promise<ExecutionResult> {
      const { cwd, prompt } = buildStagePrompt(ctx);
      const stageModel = hooks?.modelOverride || resolveStageModel(ctx, model);
      const args = ["exec", "--full-auto", "-C", cwd];
      if (stageModel) {
        args.push("--model", stageModel);
      }
      args.push(prompt);
      const res = await spawnStreaming("codex", args, cwd, timeoutMs, hooks);
      return {
        ok: res.code === 0,
        stdout: res.stdout,
        stderr: res.stderr,
        costUsd: 0,
        durationMs: res.durationMs,
      };
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function createMockExecutor(): AgentExecutor {
  return {
    kind: "mock",
    async executeStage(ctx: StagePromptContext, hooks?: ExecuteHooks): Promise<ExecutionResult> {
      const t0 = Date.now();
      const { stage, contract, paths, customRole } = ctx;

      if (customRole) {
        hooks?.onLine?.("stdout", `专家「${customRole.name}（${customRole.title}）」正在执行插槽 ${customRole.slot}...`);
        await sleep(500);
        const outPath = path.join(paths.artifactsDir, customRole.outputFile);
        const content = customRole.outputFile.endsWith(".json")
          ? JSON.stringify(
              {
                role: customRole.name,
                title: customRole.title,
                slot: customRole.slot,
                task: contract.title,
                summary: `${customRole.name} 已完成 ${customRole.title} 专项分析。`,
                findings: customRole.duty.map((d, i) => ({ id: `${customRole.id}-${i + 1}`, note: d })),
              },
              null,
              2,
            ) + "\n"
          : [
              `# ${customRole.name}（${customRole.title}）专项产出`,
              ``,
              `- 任务：${contract.title}`,
              `- 挂载插槽：\`${customRole.slot}\``,
              ``,
              `## 核心结论`,
              ...customRole.duty.map((d) => `- ${d}`),
              ``,
            ].join("\n");
        fs.writeFileSync(outPath, content, "utf8");
        hooks?.onLine?.("stdout", `← Write artifacts/${customRole.outputFile}`);
        return { ok: true, stdout: `Custom role ${customRole.id} complete`, stderr: "", costUsd: 0, durationMs: Date.now() - t0 };
      }

      if (stage === "spec") {
        hooks?.onLine?.("stdout", "拆解需求范围，生成 Given/When/Then 可机测验收条目...");
        await sleep(800);
        const specMd = [
          `# 产品需求规格：${contract.title}`,
          ``,
          `## 1. 目标`,
          contract.goal,
          ``,
          `## 2. 边界与异常态`,
          `- 空状态：首次访问展示清晰引导文案与主操作入口`,
          `- 校验失败：提交空字段时展示明确错误提示`,
          `- 服务健康：\`GET /api/health\` 必须返回 HTTP 200 与 \`{"status":"ok"}\``,
        ].join("\n");
        const acItems: AcItem[] = [
          {
            id: "AC-001",
            title: "应用首页正常渲染且无控制台报错",
            given: "服务已启动并监听 Preview 端口",
            when: "用户访问首页 /",
            then: "返回 HTTP 200，主内容区可见，Console 0 error，Network 0 预期外 5xx",
            priority: "P0",
            testability: "e2e",
          },
          {
            id: "AC-002",
            title: "健康检查端点与 SQLite 数据库连通",
            given: "SQLite 数据库已完成 Prisma schema 同步",
            when: "请求 GET /api/health",
            then: "返回 HTTP 200 且响应 JSON 含 status=ok 与 db=connected",
            priority: "P0",
            testability: "api",
          },
        ];
        fs.writeFileSync(path.join(paths.artifactsDir, "spec.md"), specMd + "\n", "utf8");
        fs.writeFileSync(
          path.join(paths.artifactsDir, "ac.json"),
          JSON.stringify(acItems, null, 2) + "\n",
          "utf8",
        );
        hooks?.onLine?.("stdout", "← Write artifacts/spec.md & artifacts/ac.json (2 条 P0 AC)");
      } else if (stage === "ui") {
        hooks?.onLine?.("stdout", "输出设计令牌与全状态页面布局，按默认推荐方案推进...");
        await sleep(800);
        const tokens = {
          theme: "warm-tea-neutral",
          accent: "hsl(24 90% 48%)",
          radius: "0.625rem",
          breakpoints: { mobile: 390, desktop: 1280 },
        };
        const uiSpec = [
          `# UI/UX 交互与状态规范：${contract.title}`,
          ``,
          `- 默认采用单栏清晰卡片布局（桌面 1280px / 移动 390px 自适应）`,
          `- 全状态覆盖：默认态 / 加载态 / 空态 / 错误态`,
        ].join("\n");
        const uiDecisions = [
          {
            id: "DEC-UI-01",
            topic: "首屏布局形态",
            chosen: "简洁单栏卡片 + 顶部状态徽章（默认主方案）",
            alternatives: ["左侧导航三栏后台布局"],
            rationale: "首版任务聚焦核心流程，单栏卡片更适配桌面与移动端，且醒后可一键切三栏。",
          },
        ];
        fs.writeFileSync(
          path.join(paths.artifactsDir, "design-tokens.json"),
          JSON.stringify(tokens, null, 2) + "\n",
          "utf8",
        );
        fs.writeFileSync(path.join(paths.artifactsDir, "ui-spec.md"), uiSpec + "\n", "utf8");
        fs.writeFileSync(
          path.join(paths.artifactsDir, "ui-decisions.json"),
          JSON.stringify(uiDecisions, null, 2) + "\n",
          "utf8",
        );
        const protoHtml = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${contract.title} · 交互原型</title>
<style>
:root{--bg:#F7F7F5;--card:#FFFFFF;--ink:#141416;--muted:#5C5C58;--line:rgba(0,0,0,.08);--accent:#EA580C;--r-card:16px;--r-in:8px}
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans SC",sans-serif;background:var(--bg);color:var(--ink)}
.bar{display:flex;gap:8px;align-items:center;padding:10px 16px;background:#141416;color:#fff;font-size:12px}
.bar button{background:rgba(255,255,255,.12);border:0;color:#fff;padding:4px 10px;border-radius:999px;cursor:pointer;font-size:12px}
.bar button.on{background:var(--accent)}
.wrap{max-width:960px;margin:24px auto;padding:0 16px}.wrap.mobile{max-width:390px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r-card);padding:20px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px -4px rgba(0,0,0,.06)}
h1{margin:0 0 6px;font-size:22px;letter-spacing:-.02em}.sub{color:var(--muted);font-size:13px;margin:0 0 16px}
.empty{padding:36px;text-align:center;color:var(--muted);border:1px dashed var(--line);border-radius:12px}
</style></head><body>
<div class="bar"><b>原型走查</b><button class="on" onclick="setMode('data',this)">有数据态</button><button onclick="setMode('empty',this)">首用空态</button><button onclick="document.getElementById('w').classList.toggle('mobile')">390px 移动预览</button></div>
<main class="wrap" id="w"><div class="card"><h1>${contract.title}</h1><p class="sub">${contract.goal}</p><div id="view"></div></div></main>
<script>
function setMode(m,btn){document.querySelectorAll('.bar button').forEach(b=>b.classList.remove('on'));if(btn)btn.classList.add('on');
document.getElementById('view').innerHTML=m==='empty'?'<div class="empty">还没有数据，提交第一条记录后将在此展示。</div>':'<div style="display:grid;gap:10px"><div style="padding:12px;border:1px solid var(--line);border-radius:10px"><b>示例记录 #1</b> · 交互原型已就绪</div></div>';}
setMode('data');
</script></body></html>\n`;
        fs.writeFileSync(path.join(paths.artifactsDir, "prototype.html"), protoHtml, "utf8");
        hooks?.onLine?.("stdout", "← Write artifacts/design-tokens.json, ui-spec.md & prototype.html");
      } else if (stage === "arch") {
        hooks?.onLine?.("stdout", "锁定 Prisma 数据模型与前后端共享类型契约...");
        await sleep(800);
        const archMd = [
          `# 技术架构契约：${contract.title}`,
          ``,
          `- 技术栈：${contract.stack}`,
          `- 数据库：Prisma + SQLite (\`prisma/schema.prisma\`)`,
          `- 健康接口：\`GET /api/health\` -> \`{ status: "ok", db: "connected" }\``,
          `- 类型契约：\`src/types/contracts.ts\``,
        ].join("\n");
        fs.writeFileSync(path.join(paths.artifactsDir, "arch.md"), archMd + "\n", "utf8");
        const typesDir = path.join(paths.workspaceDir, "src", "types");
        fs.mkdirSync(typesDir, { recursive: true });
        fs.writeFileSync(
          path.join(typesDir, "contracts.ts"),
          `export interface HealthResponse {\n  status: "ok" | "error";\n  db: "connected" | "disconnected";\n  timestamp?: string;\n}\n`,
          "utf8",
        );
        hooks?.onLine?.("stdout", "← Write artifacts/arch.md & workspace/src/types/contracts.ts");
      } else if (stage === "implement") {
        hooks?.onLine?.("stdout", "在隔离沙箱 workspace 中落盘实现代码并准备提交 Gate 1...");
        await sleep(900);
        fs.writeFileSync(
          path.join(paths.workspaceDir, "README.md"),
          `# ${contract.title}\n\n- Task ID: \`${contract.taskId}\`\n- Goal: ${contract.goal}\n- Start locally: \`pnpm install && pnpm run db:push && pnpm run dev\`\n`,
          "utf8",
        );
        hooks?.onLine?.("stdout", "← Write workspace/README.md (提交至 Gate 1 验证)");
        const implPlan = {
          timestamp: new Date().toISOString(),
          summary: `已完成「${contract.title}」最小代价全栈实现（Prisma SQLite + Next.js App Router + Vitest/Playwright）。`,
          design: {
            architecture: "采用单表 SQLite + 扁平 REST API + 单页内聚组件，1:1 对齐小彩交互原型。",
            files: [
              { path: "prisma/schema.prisma", role: "SQLite 核心数据模型", approxLines: 30 },
              { path: "src/app/api/health/route.ts", role: "健康检查接口", approxLines: 20 },
              { path: "src/app/page.tsx", role: "主业务交互页面", approxLines: 140 },
            ],
            tradeoffs: [
              { topic: "最小代码分层", decision: "直接在 route.ts 内完成校验与 Prisma 读写", rationale: "Demo 验证阶段避免 Service/Repository 过度封装" },
            ],
          },
          selfTest: {
            commands: [
              { name: "typecheck", command: "pnpm run typecheck", result: "PASS", note: "0 errors" },
              { name: "lint", command: "pnpm run lint", result: "PASS", note: "0 errors" },
              { name: "unit_test", command: "pnpm run test", result: "PASS", note: "all green" },
              { name: "build", command: "pnpm run build", result: "PASS", note: "Next.js prod build OK" },
            ],
            coverageSummary: "覆盖健康检查单测与核心页面 0 console/5xx 冒烟验证。",
          },
          deployment: {
            envVars: [{ name: "DATABASE_URL", required: true, example: "file:./prisma/dev.db", note: "SQLite 持久化路径" }],
            steps: [
              { title: "1. 同步数据库", command: "pnpm run db:generate && pnpm run db:push", detail: "初始化 SQLite 表结构" },
              { title: "2. 生产构建启动", command: "pnpm run build && pnpm run start", detail: "监听生产端口对外提供服务" },
            ],
            healthCheck: "GET /api/health 返回 HTTP 200 {\"status\":\"ok\",\"db\":\"connected\"}",
            rollback: "git checkout <prev-commit> && 恢复 prisma/dev.db 备份后重启服务",
          },
        };
        fs.writeFileSync(
          path.join(paths.artifactsDir, "impl-plan.json"),
          JSON.stringify(implPlan, null, 2) + "\n",
          "utf8",
        );
      } else if (stage === "cr") {
        hooks?.onLine?.("stdout", "只读审查阿铁代码 Diff、契约一致性与最小代码原则...");
        await sleep(600);
        const crReport = {
          timestamp: new Date().toISOString(),
          commitHash: ctx.gateFeedback?.commitHash || "HEAD",
          passed: true,
          whatChanged: `实现了「${contract.title}」核心模型、API 路由、前端交互与测试基线。`,
          directionReasonable: "完全对齐 spec/arch/prototype，遵守 Demo 最小代价与扁平文件结构原则，无过度抽象。",
          acceptable: "无 P0 阻塞缺陷，可直接进入独立黑盒 QA 验收。",
          summary: `Commit #${ctx.gateFeedback?.commitHash || "HEAD"} 通过架构师 CR，无 P0 阻塞项。`,
          metrics: { fileCount: 5, totalLines: 220 },
          findings: [],
          checks: [
            { text: "契约一致性与 SQLite 兼容性核验", status: "done" },
            { text: "最小文件数与反过度封装核验", status: "done" },
          ],
        };
        fs.writeFileSync(
          path.join(paths.artifactsDir, "cr-report.json"),
          JSON.stringify(crReport, null, 2) + "\n",
          "utf8",
        );
        hooks?.onLine?.("stdout", "← Write artifacts/cr-report.json (CR PASS)");
      } else if (stage === "qa") {
        hooks?.onLine?.("stdout", "独立黑盒上下文核对 Gate 1 报告、AC 矩阵与桌面/移动端截图...");
        await sleep(800);
        const round = ctx.qaRound ?? 1;
        const gatePath = path.join(paths.artifactsDir, "gate1-report.json");
        const gate = JSON.parse(fs.readFileSync(gatePath, "utf8")) as GateReport;
        const acList = JSON.parse(
          fs.readFileSync(path.join(paths.artifactsDir, "ac.json"), "utf8"),
        ) as AcItem[];
        const qaReport: QaReport = {
          timestamp: new Date().toISOString(),
          commitHash: gate.commitHash,
          round,
          passed: gate.passed,
          acResults: acList.map((ac) => ({
            acId: ac.id,
            status: ac.testability === "not_run_external" ? "not_run" : gate.passed ? "pass" : "fail",
            evidence: gate.screenshots,
            note: gate.passed
              ? `Verified against commit ${gate.commitHash} via Gate 1 + Playwright E2E`
              : "Gate 1 did not pass",
          })),
          defects: [],
          visualReviewSummary: `Desktop (1280x800) & mobile (390x844) screenshots captured (${gate.screenshots.length} files), 0 console/page/5xx errors.`,
        };
        fs.writeFileSync(
          path.join(paths.artifactsDir, `qa-report-round-${round}.json`),
          JSON.stringify(qaReport, null, 2) + "\n",
          "utf8",
        );
        hooks?.onLine?.("stdout", `← Write artifacts/qa-report-round-${round}.json (ALL PASS)`);
      }

      return {
        ok: true,
        stdout: `[mock] completed stage ${stage}`,
        stderr: "",
        costUsd: 0,
        durationMs: Date.now() - t0,
      };
    },
  };
}

export function createExecutor(
  kind: ExecutorKind,
  timeoutMs: number,
  model?: string,
): AgentExecutor {
  if (kind === "opencode") return createOpencodeExecutor(timeoutMs, model);
  if (kind === "claude") return createClaudeExecutor(timeoutMs, model);
  if (kind === "codex") return createCodexExecutor(timeoutMs, model);
  return createMockExecutor();
}

export function describeStageRole(stage: StageId): RoleSpec["id"] {
  switch (stage) {
    case "spec":
      return "pm";
    case "ui":
      return "ui";
    case "arch":
      return "arch";
    case "implement":
      return "eng";
    case "gate1":
      return "handy";
    case "cr":
      return "arch";
    case "qa":
      return "qa";
    case "deliver":
      return "handy";
  }
}
