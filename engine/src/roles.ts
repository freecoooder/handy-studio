import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  BuiltinRoleId,
  CodeMetrics,
  CrReport,
  CustomRoleDef,
  GateReport,
  QaReport,
  RoleId,
  StageId,
  TaskContract,
} from "./types.ts";
import type { RunPaths } from "./state-machine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILLS_DIR = path.resolve(__dirname, "../skills");

function loadRoleSkill(roleId: RoleId): string {
  const skillPath = path.join(SKILLS_DIR, `${roleId}.md`);
  if (!fs.existsSync(skillPath)) return "";
  return fs.readFileSync(skillPath, "utf8").trim();
}

export interface RoleSpec {
  id: RoleId;
  name: string;
  title: string;
  allowedTools: string[];
  forbiddenRules: string[];
}

export const ROLE_SPECS: Record<BuiltinRoleId, RoleSpec> = {
  handy: {
    id: "handy",
    name: "Handy",
    title: "总控编排与熔断器",
    allowedTools: ["Read", "Write"],
    forbiddenRules: ["禁止直接修改业务代码", "禁止跳过 Gate 1 或伪造测试结果"],
  },
  pm: {
    id: "pm",
    name: "阿规",
    title: "产品 PM",
    allowedTools: ["Read", "Write"],
    forbiddenRules: [
      "禁止决定技术实现方案或写业务代码",
      "禁止写无法机测的模糊验收标准（如界面美观、体验好）",
    ],
  },
  ui: {
    id: "ui",
    name: "小彩",
    title: "UI/UX 设计",
    allowedTools: ["Read", "Write"],
    forbiddenRules: [
      "禁止修改产品业务规则",
      "禁止阻塞流程等待用户选 A/B；必须按默认推荐推进并将备选方案记入 auto-decisions.json",
    ],
  },
  arch: {
    id: "arch",
    name: "阿构",
    title: "技术架构",
    allowedTools: ["Read", "Write", "Glob", "Grep"],
    forbiddenRules: ["禁止过度设计", "禁止编写完整业务页面代码（只锁定 Schema/API/文件边界）"],
  },
  eng: {
    id: "eng",
    name: "阿铁",
    title: "全栈工程",
    allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    forbiddenRules: [
      "禁止跳过类型检查或删减测试以绕过门禁",
      "禁止自行宣告验收通过；禁止推送远端 main 分支",
    ],
  },
  qa: {
    id: "qa",
    name: "小核",
    title: "独立黑盒 QA 与交付",
    allowedTools: ["Read", "Write", "Edit", "Bash", "Glob"],
    forbiddenRules: [
      "严禁修改 workspace/src/ 或 workspace/prisma/ 下的业务代码",
      "无真实执行证据不得标记 pass；缺少外部环境必须诚实标记 not_run",
    ],
  },
};

function readIfExists(filePath: string, maxChars = 12_000): string {
  if (!fs.existsSync(filePath)) return "(missing)";
  const content = fs.readFileSync(filePath, "utf8");
  return content.length > maxChars ? content.slice(0, maxChars) + "\n... [truncated]" : content;
}

export interface StagePromptContext {
  stage: StageId;
  contract: TaskContract;
  paths: RunPaths;
  repoRoot?: string;
  gateFeedback?: GateReport;
  crFeedback?: CrReport;
  qaFeedback?: QaReport;
  implementNote?: string;
  codeMetrics?: CodeMetrics;
  qaRound?: number;
  customRole?: CustomRoleDef;
}

const GLOBAL_SANDBOX_GUARDRAIL = [
  `## 全局沙箱底线（所有角色硬约束）`,
  `- 严禁 Read/Glob/Grep 读取 \`node_modules/\`、宿主引擎目录（\`engine/\`、\`web/\`、\`templates/\`）或 \`events.jsonl\`。`,
  `- 所有 JSON 产物必须是严格合法 JSON，禁止用 \`\`\`json 代码块包裹。`,
].join("\n");

function listUpstreamCustomNotes(contract: TaskContract, paths: RunPaths, slots: string[]): string {
  const roles = (contract.customRoles || []).filter((r) => slots.includes(r.slot));
  const blocks: string[] = [];
  for (const r of roles) {
    const file = path.join(paths.artifactsDir, r.outputFile);
    if (fs.existsSync(file)) {
      blocks.push(`### 专家「${r.name}（${r.title}）」产出 (${r.outputFile})\n${readIfExists(file, 4000)}`);
    }
  }
  return blocks.length ? `\n## 上游专家补充产物（请参考吸收）\n${blocks.join("\n\n")}` : "";
}

function buildCustomRolePrompt(ctx: StagePromptContext): {
  role: RoleSpec;
  cwd: string;
  prompt: string;
} {
  const cr = ctx.customRole!;
  const { contract, paths } = ctx;
  const outAbs = path.join(paths.artifactsDir, cr.outputFile);
  const cwd = cr.slot === "after_gate1" || cr.slot === "after_qa" ? paths.workspaceDir : paths.artifactsDir;
  const specSummary = fs.existsSync(path.join(paths.artifactsDir, "spec.md"))
    ? readIfExists(path.join(paths.artifactsDir, "spec.md"), 4500)
    : "(尚未产出 spec.md)";
  const uiSummary = fs.existsSync(path.join(paths.artifactsDir, "ui-spec.md"))
    ? readIfExists(path.join(paths.artifactsDir, "ui-spec.md"), 3000)
    : "";
  const archSummary = fs.existsSync(path.join(paths.artifactsDir, "arch.md"))
    ? readIfExists(path.join(paths.artifactsDir, "arch.md"), 3000)
    : "";
  const roleSpec: RoleSpec = {
    id: cr.id,
    name: cr.name,
    title: cr.title,
    allowedTools: cr.readOnlyCode ? ["Read", "Write", "Glob", "Grep"] : ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
    forbiddenRules: cr.notDuty.length ? cr.notDuty : ["禁止越界修改业务源码"],
  };

  return {
    role: roleSpec,
    cwd,
    prompt: [
      `你是 HANDY 团队的特邀专家角色「${cr.name}（${cr.title}）」，挂载插槽：\`${cr.slot}\`。`,
      `## 你的职责`,
      ...cr.duty.map((d) => `- ${d}`),
      `## 明确不负责（红线）`,
      ...(cr.notDuty.length ? cr.notDuty : ["严禁越界修改其他阶段定稿产物"]).map((d) => `- ${d}`),
      cr.readOnlyCode
        ? `- **硬边界**：严禁修改 \`workspace/src/\`、\`workspace/prisma/\`、\`workspace/package.json\` 下的任何业务代码！`
        : `- 如需调整配置请保持最小改动，严禁破坏已通过测试。`,
      cr.skills.length ? `## 专长 Skills\n${cr.skills.join(" / ")}` : "",
      cr.skillPrompt ? `## 专项执行准则\n${cr.skillPrompt}` : "",
      ``,
      `## 任务目标`,
      `- 标题：${contract.title}`,
      `- 目标：${contract.goal}`,
      specSummary !== "(尚未产出 spec.md)" ? `\n## 产品规格 (spec.md)\n${specSummary}` : "",
      uiSummary ? `\n## UI 规范 (ui-spec.md)\n${uiSummary}` : "",
      archSummary ? `\n## 架构契约 (arch.md)\n${archSummary}` : "",
      ``,
      `## 产出要求（唯一落盘目标）`,
      `- 请将结构化、精炼、可直接供下游角色消费的专业结果写入绝对路径：\`${outAbs}\`（控制篇幅精炼，写入后立即退出）。`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export function buildStagePrompt(ctx: StagePromptContext): {
  role: RoleSpec;
  cwd: string;
  prompt: string;
} {
  if (ctx.customRole) {
    const result = buildCustomRolePrompt(ctx);
    return {
      ...result,
      prompt: `${GLOBAL_SANDBOX_GUARDRAIL}\n\n---\n\n${result.prompt}`,
    };
  }
  const result = buildStagePromptInner(ctx);
  const skill = loadRoleSkill(result.role.id);
  const prefix = [GLOBAL_SANDBOX_GUARDRAIL, skill].filter(Boolean).join("\n\n---\n\n");
  return {
    ...result,
    prompt: `${prefix}\n\n---\n\n${result.prompt}`,
  };
}

function buildStagePromptInner(ctx: StagePromptContext): {
  role: RoleSpec;
  cwd: string;
  prompt: string;
} {
  const { stage, contract, paths } = ctx;
  const contractSummary = JSON.stringify(contract, null, 2);

  switch (stage) {
    case "spec":
      return {
        role: ROLE_SPECS.pm,
        cwd: paths.artifactsDir,
        prompt: [
          `你是 HANDY 团队的产品 PM「${ROLE_SPECS.pm.name}」。`,
          `红线：${ROLE_SPECS.pm.forbiddenRules.join("；")}。`,
          `执行纪律：所有输入信息已在下方给全，**禁止 Glob/Grep/Read 搜索外部代码库**，请立即使用 Write 工具写入以下两个文件后直接结束。`,
          ``,
          `## 任务契约 (contract.json)`,
          contractSummary,
          listUpstreamCustomNotes(contract, paths, ["before_spec"]),
          ``,
          `## 你的产出要求（必须落盘到以下绝对路径）`,
          `1. ${path.join(paths.artifactsDir, "spec.md")}：控制在 160 行以内、零技术实现泄漏。含：① 一句话用户结果锚点（Working Backwards）；② P0/P1 范围与 3~5 条显式 Non-Goals 及 Assumptions；③ EARS 句式核心行为规范（当…时系统必须… / 如果…系统必须…）；④ 5 类边界与异常矩阵（纯空格校验精确文案、首用空态 vs 筛选空态互斥文案、刷新持久化、组合筛选恢复、1280px/390px 可见性）。`,
          `2. ${path.join(paths.artifactsDir, "ac.json")}：严格合法 JSON 数组（不要 markdown 代码块），共 6~8 条可机测验收标准，每条包含 { "id": "AC-001", "title": "...", "given": "...", "when": "...", "then": "...", "priority": "P0|P1|P2", "testability": "e2e|api|not_run_external" }，then 必须含可断言的具体文案/状态/计数变化。`,
        ].join("\n"),
      };

    case "ui": {
      const uiFeedbackPath = path.join(paths.artifactsDir, "ui-feedback.md");
      const hasFeedback = fs.existsSync(uiFeedbackPath);
      const uiFeedbackBlock = hasFeedback
        ? [
            ``,
            `## 用户对上一版交互原型的修改意见（最高优先级，必须逐条修改并同步更新 prototype.html 与 ui-spec.md）`,
            readIfExists(uiFeedbackPath, 3000),
          ]
        : [];
      const uiTargets = [
        { name: "design-tokens.json", abs: path.join(paths.artifactsDir, "design-tokens.json"), desc: "（≤60 行）：严格合法 JSON，仅列核心语义令牌（90%+中性面+单主色+语义色、同心圆角、双层阴影、tabular-nums 字体、纯 CSS 动效时长曲线）。" },
        { name: "ui-spec.md", abs: path.join(paths.artifactsDir, "ui-spec.md"), desc: "（≤80 行，不与 prototype.html 重复抄写样式）：仅写双空态互斥文案（首用空态含「填充示例数据」次要按钮）、加载骨架/内联校验报错/接口失败契约、无障碍属性与 1280px/390px 断点规则。" },
        { name: "ui-decisions.json", abs: path.join(paths.artifactsDir, "ui-decisions.json"), desc: "（3~5 条）：严格合法 JSON 数组（id/topic/chosen/alternatives/rationale）。" },
        { name: "prototype.html", abs: path.join(paths.artifactsDir, "prototype.html"), desc: "（300~480 行，唯一视觉真相源）：单文件自包含可交互 HTML 原型（纯 CSS 动效、内联 SVG、顶部走查工具栏支持一键切换【交互数据态 / 首用空态 / 筛选空态 / 校验报错态 / 390px 移动预览】），供用户直观拍板并作阿铁 1:1 施工蓝图。" },
      ];
      const existingUi = hasFeedback ? [] : uiTargets.filter((t) => fs.existsSync(t.abs));
      const missingUi = hasFeedback ? uiTargets : uiTargets.filter((t) => !fs.existsSync(t.abs));
      const resumeUiBlock =
        existingUi.length > 0 && missingUi.length > 0
          ? [
              ``,
              `## 断点增量续写（严禁重写已落盘文件！）`,
              `以下文件已安全落盘，**不要重新生成**：${existingUi.map((f) => f.name).join("、")}。`,
              ...(existingUi.some((f) => f.name === "design-tokens.json")
                ? [`### 已定稿 design-tokens.json（请直接复用其中的色值与令牌）`, readIfExists(path.join(paths.artifactsDir, "design-tokens.json"), 4000)]
                : []),
              `本轮**只需直接 Write 以下缺失文件**（先写小的再写大的，每轮写 1 个文件）：`,
            ]
          : [];
      const activeUiList = missingUi.length > 0 ? missingUi : uiTargets;
      return {
        role: ROLE_SPECS.ui,
        cwd: paths.artifactsDir,
        prompt: [
          `你是 HANDY 团队的 UI/UX 设计师「${ROLE_SPECS.ui.name}」。`,
          `红线：${ROLE_SPECS.ui.forbiddenRules.join("；")}。`,
          `执行纪律：上游输入已在下方给全，**禁止 Glob/Grep/Read 搜索外部代码库**，请立即逐个使用 Write 工具写入下方文件后直接结束。`,
          ``,
          `## 上游定稿产物`,
          `### spec.md`,
          readIfExists(path.join(paths.artifactsDir, "spec.md")),
          `### ac.json`,
          readIfExists(path.join(paths.artifactsDir, "ac.json")),
          ...uiFeedbackBlock,
          ...resumeUiBlock,
          ``,
          `## 本轮只需落盘的文件（每轮 Write 1 个文件，避免长考断连）`,
          ...activeUiList.map((t, i) => `${i + 1}. ${t.abs}${t.desc}`),
        ].join("\n"),
      };
    }

    case "arch":
      return {
        role: ROLE_SPECS.arch,
        cwd: paths.workspaceDir,
        prompt: [
          `你是 HANDY 团队的技术架构师「${ROLE_SPECS.arch.name}」。`,
          `红线：${ROLE_SPECS.arch.forbiddenRules.join("；")}。`,
          `作用域铁律：严禁 Read/Glob/Grep 宿主引擎目录（如 engine/、templates/、web/、events.jsonl）。只关注当前 workspace 目录和下方给定的上游产物，产出落盘后立即总结退出！`,
          ``,
          `## 黄金技术栈约束`,
          `目标目录：${paths.workspaceDir}（Next.js App Router + TypeScript + Tailwind + Prisma SQLite + Vitest + Playwright）。`,
          ``,
          `## 上游定稿产物`,
          `### spec.md`,
          readIfExists(path.join(paths.artifactsDir, "spec.md")),
          `### ui-spec.md`,
          readIfExists(path.join(paths.artifactsDir, "ui-spec.md")),
          ``,
          `## 你的产出要求（Demo 验证阶段最小代价原则，落盘后立即结束）`,
          `1. 落盘 ${path.join(paths.artifactsDir, "arch.md")}（≤100 行）：1 张核心 Prisma 模型 + ≤2 个扁平 REST 路由文件（GET/POST 集合 + PATCH 单条统一处理状态流转）+ 极简文件清单（核心源码文件总数 ≤8 个，禁止 Service/Repository/碎片组件过度拆分）。`,
          `2. 在 ${paths.workspaceDir}/src/types/contracts.ts（≤80 行）落盘共享 Zod 与 TypeScript 契约，并确认 ${paths.workspaceDir}/prisma/schema.prisma（SQLite 兼容），不要写业务页面实现。`,
        ].join("\n"),
      };

    case "implement": {
      const feedbackBlocks: string[] = [];
      const reworkPath = path.join(paths.artifactsDir, "rework-feedback.md");
      if (fs.existsSync(reworkPath)) {
        feedbackBlocks.push(
          `## 用户醒后局部返工批注（最高优先级，仅增量修改受影响部分，不破坏已有通过的 AC）`,
          readIfExists(reworkPath, 4000),
        );
      }
      if (ctx.implementNote) {
        feedbackBlocks.push(`## 引擎实测打回（最高优先级，先处理）`, ctx.implementNote);
      }
      if (ctx.gateFeedback && !ctx.gateFeedback.passed) {
        feedbackBlocks.push(
          `## 上一轮 Gate 1 确定性门禁失败日志（必须彻底修复）`,
          JSON.stringify(
            ctx.gateFeedback.checks.filter((c) => !c.passed),
            null,
            2,
          ).slice(0, 4000),
        );
      }
      if (ctx.crFeedback && !ctx.crFeedback.passed) {
        feedbackBlocks.push(
          `## 上一轮架构师（阿构）CR 退回的 P0 阻塞缺陷（必须全部修复）`,
          JSON.stringify(
            ctx.crFeedback.findings.filter((f) => f.sev === "P0"),
            null,
            2,
          ).slice(0, 4000),
        );
      }
      if (ctx.qaFeedback && !ctx.qaFeedback.passed) {
        feedbackBlocks.push(
          `## 上一轮独立 QA 退回缺陷单（必须全部闭环，不破坏既有功能）`,
          JSON.stringify(ctx.qaFeedback.defects, null, 2).slice(0, 4000),
        );
      }
      const isFixMode = Boolean(
        (ctx.gateFeedback && !ctx.gateFeedback.passed) ||
          (ctx.crFeedback && !ctx.crFeedback.passed) ||
          (ctx.qaFeedback && !ctx.qaFeedback.passed),
      );
      if (isFixMode) {
        return {
          role: ROLE_SPECS.eng,
          cwd: paths.workspaceDir,
          prompt: [
            `你是 HANDY 团队的全栈工程师「${ROLE_SPECS.eng.name}」，当前处于【定向修复模式】。`,
            `红线：${ROLE_SPECS.eng.forbiddenRules.join("；")}。`,
            `硬约束：严禁读取 node_modules/、engine/、web/；不要重写无关文件；只针对下方报错做最小精准修复！`,
            ...feedbackBlocks,
            ``,
            `## 修复完成后立即退出`,
            `只运行 pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build，确认全部退出码 0 后立刻输出一句话总结并退出！`,
          ].join("\n"),
        };
      }

      const prototypeHtmlPath = path.join(paths.artifactsDir, "prototype.html");
      const prototypeLine = fs.existsSync(prototypeHtmlPath)
        ? [`- 用户已拍板的交互 HTML 原型（1:1 视觉与交互施工蓝图）：${prototypeHtmlPath}`]
        : [];
      const existingSrcFiles: string[] = [];
      const srcDir = path.join(paths.workspaceDir, "src");
      const boilerplate = new Set([
        "src/app/layout.tsx",
        "src/app/globals.css",
        "src/app/page.tsx",
        "src/app/api/health/route.ts",
        "src/lib/db.ts",
        "src/lib/utils.ts",
        "src/types/contracts.ts",
      ]);
      const walkExisting = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, e.name);
          const rel = path.relative(paths.workspaceDir, full).replace(/\\/g, "/");
          if (e.isDirectory()) {
            if (rel !== "src/components/ui") walkExisting(full);
          } else if (/\.(ts|tsx|css)$/.test(e.name) && !boilerplate.has(rel)) {
            existingSrcFiles.push(rel);
          }
        }
      };
      walkExisting(srcDir);
      const resumeEngBlock =
        existingSrcFiles.length > 0
          ? [
              ``,
              `## 断点增量续写（跳过已存在文件，绝不从头重写）`,
              `以下业务文件已落盘，除非编译报错需要修补，否则直接复用不要重头覆盖：${existingSrcFiles.join("、")}。`,
            ]
          : [];
      return {
        role: ROLE_SPECS.eng,
        cwd: paths.workspaceDir,
        prompt: [
          `你是 HANDY 团队的全栈工程师「${ROLE_SPECS.eng.name}」。`,
          `红线：${ROLE_SPECS.eng.forbiddenRules.join("；")}。`,
          `作用域铁律：只读写 ${paths.workspaceDir} 内部文件，只读引用 ${paths.artifactsDir} 下的上游产物；严禁读取 node_modules/ 与宿主引擎目录（engine/、web/、events.jsonl）。`,
          ``,
          `## 目标任务`,
          `${contract.title} — ${contract.goal}`,
          ``,
          `## 上游定稿产物路径（仅读这几个核心契约文件即可开干，禁止再去读 logs/、.gitignore、tsconfig/eslint/next/vitest 等脚手架配置）`,
          `- AC 验收标准：${path.join(paths.artifactsDir, "ac.json")}`,
          `- 架构契约：${path.join(paths.artifactsDir, "arch.md")}`,
          `- UI 规范：${path.join(paths.artifactsDir, "ui-spec.md")}（仅需查色值时再读 design-tokens.json）`,
          ...prototypeLine,
          `- 已落盘的共享类型与 Schema：${path.join(paths.workspaceDir, "src/types/contracts.ts")}、${path.join(paths.workspaceDir, "prisma/schema.prisma")}`,
          `- 脚手架已预装且验证通过：Next 15 App Router、Tailwind v3、Prisma 6 SQLite（src/lib/db.ts 导出 prisma）、Vitest、Playwright、基础 UI 组件（src/components/ui/{button,input,badge,card}.tsx），无需检查配置文件。`,
          ...resumeEngBlock,
          ...feedbackBlocks,
          ``,
          `## 分步执行清单（Demo 验证阶段最小代码行数准则：直接基于小彩设计、最少文件实现，每轮写 2~4 个文件）`,
          `1. 核对并同步数据库：确认 prisma/schema.prisma（SQLite 兼容），立刻执行 pnpm run db:generate && pnpm run db:push。`,
          `2. 极简后端：在 ≤2 个业务 API route.ts 中直接完成 Zod 校验 + Prisma 读写（保留 /api/health 返回 HTTP 200 {"status":"ok","db":"connected"}），不做冗余 Service/Repository 分层。`,
          `3. 极简前端：1:1 复用小彩 prototype.html / ui-spec.md 的纯 CSS 样式与交互，用 src/app/page.tsx + 最多 1~2 个内聚组件写完核心功能、双空态（首用空态内提供「填充示例数据」次要按钮，冷启动数据库保持 0 条）、内联报错、右侧抽屉与 1280px/390px 响应式（核心业务代码力争控制在 350~550 行内），给关键元素加稳定 data-testid 与 aria-label。`,
          `4. 写测分工：保留并确保 tests/e2e/smoke.spec.ts 通过（含 SCREENSHOT_DIR 截图与 0 console/5xx），补充 1 个轻量 Vitest 业务逻辑单测（tests/unit/）；**不要花时间写全量 AC Playwright E2E**（由独立 QA 小核独占编写），以便最快交出提前预览 URL！`,
          `5. 落盘技术实现方案 ${path.join(paths.artifactsDir, "impl-plan.json")}（严格合法 JSON，禁止 markdown 代码块包裹，供 report-hub 自动编译离线 PLAN 报告）：{ "summary": "≤85字实现概要", "design": { "architecture": "开发设计与小彩原型对齐说明", "files": [{ "path": "src/...", "role": "职责", "approxLines": 90 }], "tradeoffs": [{ "topic": "...", "decision": "...", "rationale": "..." }] }, "selfTest": { "commands": [{ "name": "typecheck", "command": "pnpm run typecheck", "result": "PASS", "note": "..." }], "coverageSummary": "单测与 E2E 覆盖摘要" }, "deployment": { "envVars": [{ "name": "DATABASE_URL", "required": true, "example": "file:./prisma/dev.db", "note": "SQLite 路径" }], "steps": [{ "title": "1. 同步数据库", "command": "pnpm run db:push", "detail": "..." }], "healthCheck": "GET /api/health -> HTTP 200", "rollback": "回滚步骤" } }。`,
          `6. 运行 pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build，一旦这 4 项全部退出码 0 且 impl-plan.json 已落盘，**立刻停止探索并输出简短总结退出**，把服务启动、阿构 CR 与独立 QA 交给下游，禁止反复重读已有文件！`,
        ].join("\n"),
      };
    }

    case "cr": {
      const crReportPath = path.join(paths.artifactsDir, "cr-report.json");
      const commitHash = ctx.gateFeedback?.commitHash || "HEAD";
      const metricsSummary = ctx.codeMetrics
        ? `- 机器实测代码规模（不含模板 UI 原语）：**${ctx.codeMetrics.fileCount} 个核心文件，共 ${ctx.codeMetrics.totalLines} 行**（明细：${ctx.codeMetrics.files.slice(0, 10).map((f) => `${f.path}:${f.lines}行`).join("，")}）`
        : `- 请在 workspace 中统计核心源码文件与行数`;
      return {
        role: ROLE_SPECS.arch,
        cwd: paths.workspaceDir,
        prompt: [
          `你是 HANDY 团队的技术架构师「${ROLE_SPECS.arch.name}」，当前执行【代码评审 CR 阶段】。`,
          `绝对红线：严禁修改 workspace/src/、workspace/prisma/、workspace/package.json 任何业务源码；只做只读审查并输出 CR 报告！`,
          ``,
          `## 评审基线（请只读查阅）`,
          `- 架构契约：${path.join(paths.artifactsDir, "arch.md")}`,
          `- AC 验收标准：${path.join(paths.artifactsDir, "ac.json")}`,
          `- 阿铁技术实现方案：${path.join(paths.artifactsDir, "impl-plan.json")}`,
          `- Gate 1 报告：${path.join(paths.artifactsDir, "gate1-report.json")}（Commit: ${commitHash}）`,
          metricsSummary,
          ``,
          `## 评审任务（面向 Demo 最小代价与工程质量）`,
          `1. 在 ${paths.workspaceDir} 检查核心源码与 git stat（仅读 prisma/schema.prisma 与 src/ 核心文件，严禁读 node_modules/）。`,
          `2. 核验四项：① 是否严格对齐 spec/arch/prototype；② 是否遵守最小文件数与最小代码行数原则；③ 校验/错误处理/SQLite 并发幂等与安全脱敏是否到位；④ 是否存在明显阻塞 Bug。`,
          `3. 将严格合法 JSON（禁止 markdown 代码块包裹，供 report-hub 自动编译离线 CR 报告）写入 ${crReportPath}，schema：`,
          `   { "timestamp": "<ISO>", "commitHash": "${commitHash}", "passed": true|false, "whatChanged": "≤110字：本次改了/新增了什么", "directionReasonable": "≤110字：方向与最小代价是否合理", "acceptable": "≤110字：是否可合入与闭环条件", "summary": "≤85字一句话结论", "metrics": { "fileCount": 6, "totalLines": 420 }, "findings": [{ "id": "CR-01", "sev": "P0|P1|P2|P3", "title": "...", "loc": "src/...:12", "text": "问题描述", "fix": "最小修改建议" }], "checks": [{ "text": "契约一致性与校验边界核验", "status": "done|todo|bad" }] }`,
          `   注意：仅当存在 P0 阻塞级缺陷时才设 passed=false；若只有 P1/P2/P3 建议或无缺陷，设 passed=true。写入后立即退出！`,
        ].join("\n"),
      };
    }

    case "qa": {
      const round = ctx.qaRound ?? 1;
      const qaReportPath = path.join(paths.artifactsDir, `qa-report-round-${round}.json`);
      const gateCmd = ctx.repoRoot
        ? `pnpm --dir "${ctx.repoRoot}" run gate -- "${paths.workspaceDir}" --screenshots "${paths.screenshotsDir}"`
        : `SCREENSHOT_DIR="${paths.screenshotsDir}" pnpm run test:e2e`;
      return {
        role: ROLE_SPECS.qa,
        cwd: paths.workspaceDir,
        prompt: [
          `你是 HANDY 团队的独立黑盒 QA「${ROLE_SPECS.qa.name}」（全新隔离上下文）。`,
          `红线：${ROLE_SPECS.qa.forbiddenRules.join("；")}。`,
          ``,
          `## 验收基线文件路径（请直接 Read）`,
          `- AC 验收表：${path.join(paths.artifactsDir, "ac.json")}`,
          `- Gate 1 报告：${path.join(paths.artifactsDir, "gate1-report.json")}`,
          `- 截图目录（SCREENSHOT_DIR）：${paths.screenshotsDir}`,
          ``,
          `## 验收任务`,
          `1. 独立编写 1 个黑盒 Playwright 验收文件 workspace/tests/e2e/ac.spec.ts，逐条覆盖 ac.json 全部 P0 与关键 P1 用例（并在跑出真实多条记录与展开详情抽屉后，额外将 desktop-populated.png [1280x800] 和 mobile-populated.png [390x844] 保存到 process.env.SCREENSHOT_DIR）。`,
          `2. 运行：${gateCmd}（会自动同步所有截图到 ${paths.screenshotsDir}）。`,
          `3. 基于真实测试输出、Gate 1 报告与有数据态/空态截图逐条核验 AC（无证据不得标 pass）。`,
          `4. 将严格合法 JSON（禁止 markdown 代码块包裹）写入 ${qaReportPath}，schema：`,
          `   { "timestamp": "<ISO>", "commitHash": "<同 gate1-report.json>", "round": ${round}, "passed": true|false, "acResults": [{ "acId": "AC-001", "status": "pass|fail|not_run", "evidence": ["..."], "note": "..." }], "defects": [{ "id": "BUG-01", "severity": "P0|P1|P2", "summary": "...", "reproSteps": "..." }], "visualReviewSummary": "..." }`,
        ].join("\n"),
      };
    }

    default:
      throw new Error(`Stage "${stage}" does not use an LLM prompt`);
  }
}
