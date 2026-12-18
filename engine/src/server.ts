import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import type {
  CustomRoleDef,
  DeliveryBundle,
  EventRecord,
  ExecutorKind,
  GateReport,
  QaReport,
  StageId,
  TaskContract,
  TaskState,
} from "./types.ts";
import { ALL_STAGES, TaskStateMachine } from "./state-machine.ts";
import {
  assertSafeGitRef,
  inspectLocalGitRepo,
  isDockerDaemonReady,
  removeGitWorktreeIfPresent,
  validateImplementationOutput,
} from "./sandbox.ts";
import { runPipeline } from "./orchestrator.ts";
import { eventBus } from "./event-bus.ts";
import { getPreviewInfo, startPreview, stopPreview } from "./preview-manager.ts";
import { exportAllTaskReports } from "./report-exporter.ts";
import { buildTaskInsights } from "./task-insights.ts";
import { prepareTaskRetry } from "./recovery.ts";
import { getWorkspaceDiff } from "./workspace-diff.ts";
import type { DiffScope } from "./workspace-diff.ts";
import { getOpencodeModelCatalog } from "./model-catalog.ts";
import { runEnvironmentDoctor } from "./doctor.ts";
import { normalizeGateCommands } from "./gate-presets.ts";
import {
  ROLE_SLOT_META,
  ROLE_TEMPLATES,
  deleteCustomRole,
  inferTeamPlan,
  listCustomRoles,
  saveCustomRole,
  suggestCustomRoleFromText,
} from "./custom-roles.ts";

export interface ServerConfig {
  repoRoot: string;
  runsRoot: string;
  templateDir: string;
  port: number;
  host?: string;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const activeRuns = new Map<string, AbortController>();

function generateClarificationQuestions(title: string, goal: string) {
  const combined = `${title} ${goal}`.toLowerCase();
  const hasAuth = /登录|账号|权限|角色|sso|oauth|用户/.test(combined);
  const hasNotify = /通知|邮件|飞书|slack|提醒|消息|webhook/.test(combined);
  const hasBoard = /看板|排期|任务|工单|列表|需求|crm|表格/.test(combined);

  return [
    {
      id: "q_data",
      question: "数据持久化与首次打开时的初始状态？",
      options: [
        { label: "真实落 SQLite，并预置 4~6 条高质量示例数据（推荐，醒来直接可操作）", recommended: true },
        { label: "真实落 SQLite，首次打开保持干净空态（突出空态引导）", recommended: false },
      ],
    },
    {
      id: "q_style",
      question: "默认视觉风格与信息密度偏好？",
      options: hasBoard
        ? [
            { label: "现代卡片看板风（高可读 + 状态徽章 + 右侧详情抽屉，推荐）", recommended: true },
            { label: "高密度效率表格风（类似 Linear / Jira 列表视图）", recommended: false },
          ]
        : [
            { label: "温暖简洁现代卡片风（适配桌面 1280px 与移动 390px，推荐）", recommended: true },
            { label: "极简线性工作台风（黑白灰 + 单一主强调色）", recommended: false },
          ],
    },
    {
      id: "q_autonomy",
      question: "小彩产出交互 HTML 原型后，需要停下来等你拍板再开工吗？",
      options: [
        { label: "先看交互原型再开工：小彩出可点 HTML 原型后暂停等我确认，再让阿构/阿铁开发（推荐，避免开发期反复调原型）", recommended: true },
        { label: "睡前全自动不打扰：小彩出原型后直接推进到底，醒来统一验货", recommended: false },
      ],
    },
    {
      id: "q_mock",
      question: "哪些外部依赖允许在沙箱内 Mock（不在沙箱里卡死）？",
      options: [
        {
          label:
            hasAuth || hasNotify
              ? "外部登录鉴权（SSO）与邮件/IM 通知允许 Mock，核心业务数据 100% 真实落库（推荐）"
              : "所有外部第三方通知/回调允许 Mock，核心 CRUD 与状态流转 100% 真实落 SQLite（推荐）",
          recommended: true,
        },
        { label: "全部纯本地自包含实现，不引入任何外部第三方接口", recommended: false },
      ],
    },
  ];
}

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
const SAFE_TASK_ID_RE = /^[a-zA-Z0-9_-]+$/;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

class HttpRequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function normalizeHostname(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    return end > 0 ? s.slice(1, end) : s;
  }
  const colon = s.indexOf(":");
  return colon >= 0 ? s.slice(0, colon) : s;
}

function isAllowedLocalHostname(hostname: string, boundHost: string): boolean {
  const h = hostname.toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === boundHost.toLowerCase();
}

function validateRequestSecurity(
  req: http.IncomingMessage,
  boundHost: string,
  actualPort: number,
): { ok: true } | { ok: false; status: number; error: string } {
  const hostHeader = String(req.headers.host || "").trim();
  if (hostHeader) {
    const reqHost = normalizeHostname(hostHeader);
    if (!isAllowedLocalHostname(reqHost, boundHost)) {
      return { ok: false, status: 403, error: "Forbidden host header" };
    }
  }

  const method = (req.method || "GET").toUpperCase();
  if (MUTATING_METHODS.has(method)) {
    const fetchSite = String(req.headers["sec-fetch-site"] || "").trim().toLowerCase();
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
      return { ok: false, status: 403, error: "Cross-site mutating request rejected" };
    }
    const origin = String(req.headers.origin || "").trim();
    if (origin) {
      try {
        const parsed = new URL(origin);
        const originPort = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
        const originHost = parsed.hostname.replace(/^\[|\]$/g, "");
        if (!isAllowedLocalHostname(originHost, boundHost) || (actualPort > 0 && originPort !== actualPort)) {
          return { ok: false, status: 403, error: "Cross-origin mutating request rejected" };
        }
      } catch {
        return { ok: false, status: 403, error: "Invalid Origin header" };
      }
    }
  }
  return { ok: true };
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

function sendFile(
  res: http.ServerResponse,
  filePath: string,
  extraHeaders?: Record<string, string>,
): void {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" });
    res.end("Not Found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".png" || ext === ".svg" ? "public, max-age=300" : "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(extraHeaders || {}),
  });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let rejected = false;
    req.on("data", (c: Buffer) => {
      if (rejected) return;
      totalBytes += c.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        rejected = true;
        req.resume();
        reject(new HttpRequestError(413, "Request payload too large (max 2MB)"));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (rejected) return;
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      const ct = String(req.headers["content-type"] || "").toLowerCase();
      if (ct && !ct.includes("application/json")) {
        return reject(new HttpRequestError(415, "Content-Type must be application/json"));
      }
      try {
        resolve(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        reject(new HttpRequestError(400, "Invalid JSON payload"));
      }
    });
    req.on("error", reject);
  });
}

function computeProgress(state: TaskState): number {
  let done = 0;
  let total = 0;
  for (const s of ALL_STAGES) {
    const st = state.stages[s]?.status;
    if (st === "skipped") continue;
    total += 1;
    if (st === "done") done += 1;
    else if (st === "running") done += 0.45;
  }
  if (total === 0) return state.status === "delivered" ? 100 : 0;
  return Math.min(100, Math.round((done / total) * 100));
}

function readEventsTail(eventsFile: string, limit = 300): EventRecord[] {
  if (!fs.existsSync(eventsFile)) return [];
  const lines = fs.readFileSync(eventsFile, "utf8").split("\n").filter(Boolean);
  return lines.slice(-limit).flatMap((line) => {
    try {
      return [JSON.parse(line) as EventRecord];
    } catch {
      return [];
    }
  });
}

function listRelativeArtifacts(taskRoot: string): string[] {
  const results: string[] = [];
  const walk = (base: string, prefix: string) => {
    if (!fs.existsSync(base)) return;
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(base, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        results.push(rel);
      }
    }
  };
  walk(path.join(taskRoot, "artifacts"), "artifacts");
  walk(path.join(taskRoot, "bundle"), "bundle");
  return results.sort();
}

function readJsonIfExists<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function loadTaskSnapshot(runsRoot: string, taskId: string, templateDir: string) {
  const sm = TaskStateMachine.load(runsRoot, taskId);
  const { paths, contract, state } = sm;
  const gateReport = readJsonIfExists<GateReport>(path.join(paths.artifactsDir, "gate1-report.json"));
  const bundle = readJsonIfExists<DeliveryBundle>(path.join(paths.bundleDir, "bundle.json"));

  let qaReport: QaReport | null = null;
  if (fs.existsSync(paths.artifactsDir)) {
    const qaFiles = fs
      .readdirSync(paths.artifactsDir)
      .filter((f) => /^qa-report-round-\d+\.json$/.test(f))
      .sort((a, b) => Number(a.match(/round-(\d+)/)?.[1]) - Number(b.match(/round-(\d+)/)?.[1]));
    const lastQa = qaFiles[qaFiles.length - 1];
    if (lastQa) {
      qaReport = readJsonIfExists<QaReport>(path.join(paths.artifactsDir, lastQa));
    }
  }

  const running = activeRuns.has(taskId);
  const preview = getPreviewInfo(taskId);
  const events = readEventsTail(paths.eventsFile, 300);
  const artifacts = listRelativeArtifacts(paths.root);
  const crReport = readJsonIfExists<import("./types.ts").CrReport>(path.join(paths.artifactsDir, "cr-report.json"));
  const insights = buildTaskInsights({ contract, state, paths, running, preview, events, artifacts, gateReport, qaReport, crReport, bundle, templateDir });
  return {
    taskId,
    running,
    progressPct: computeProgress(state),
    preview,
    contract,
    state,
    events,
    artifacts,
    gateReport,
    qaReport,
    crReport,
    bundle,
    insights,
  };
}

function listAllTasks(runsRoot: string) {
  if (!fs.existsSync(runsRoot)) return [];
  const dirs = fs
    .readdirSync(runsRoot)
    .filter((d) => fs.existsSync(path.join(runsRoot, d, "state.json")));

  const items = dirs.map((id) => {
    const sm = TaskStateMachine.load(runsRoot, id);
    return {
      taskId: id,
      title: sm.contract.title,
      goal: sm.contract.goal,
      executor: sm.contract.executor,
      model: sm.contract.model || null,
      running: activeRuns.has(id),
      status: sm.state.status,
      currentStage: sm.state.currentStage,
      progressPct: computeProgress(sm.state),
      commitHash: sm.state.lastCommitHash || null,
      gateFixRound: sm.state.gateFixRound,
      qaFixRound: sm.state.qaFixRound,
      createdAt: sm.state.createdAt,
      updatedAt: sm.state.updatedAt,
      archived: Boolean(sm.state.archived),
      archivedAt: sm.state.archivedAt || null,
      stages: sm.state.stages,
    };
  });

  items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return items;
}

function startTaskInBackground(sm: TaskStateMachine, cfg: ServerConfig): void {
  const taskId = sm.contract.taskId;
  if (activeRuns.has(taskId)) return;

  const controller = new AbortController();
  activeRuns.set(taskId, controller);

  runPipeline(sm, {
    repoRoot: cfg.repoRoot,
    runsRoot: cfg.runsRoot,
    templateDir: cfg.templateDir,
    signal: controller.signal,
  })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      sm.setStatus("aborted", msg);
      sm.emit({ type: "task_aborted", role: "handy", summary: msg });
    })
    .finally(() => {
      activeRuns.delete(taskId);
      eventBus.publishState(sm.state);
    });
}

export function startHandyServer(cfg: ServerConfig): http.Server {
  const host = cfg.host || "127.0.0.1";
  const webDir = path.join(cfg.repoRoot, "web");
  const avatarsDir = path.join(webDir, "assets", "avatars");
  const brandDir = path.join(webDir, "assets", "brand");

  const server = http.createServer(async (req, res) => {
    try {
      const addr = server.address();
      const actualPort = addr && typeof addr === "object" ? addr.port : cfg.port;
      const sec = validateRequestSecurity(req, host, actualPort);
      if (!sec.ok) {
        return sendJson(res, sec.status, { error: sec.error });
      }
      const url = new URL(req.url || "/", `http://${host}:${actualPort}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method || "GET";

      // Static frontend & brand/avatar assets
      if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        return sendFile(res, path.join(webDir, "index.html"));
      }
      if (method === "GET" && (pathname === "/app.js" || pathname === "/styles.css")) {
        return sendFile(res, path.join(webDir, pathname.slice(1)));
      }
      if (method === "GET" && pathname.startsWith("/assets/avatars/")) {
        const name = path.basename(pathname.slice("/assets/avatars/".length));
        return sendFile(res, path.join(avatarsDir, name));
      }
      if (method === "GET" && pathname.startsWith("/assets/brand/")) {
        const name = path.basename(pathname.slice("/assets/brand/".length));
        return sendFile(res, path.join(brandDir, name));
      }
      if (method === "GET" && pathname.startsWith("/assets/models/")) {
        const name = path.basename(pathname.slice("/assets/models/".length));
        return sendFile(res, path.join(webDir, "assets", "models", name));
      }
      if (method === "GET" && pathname.startsWith("/docs/")) {
        const name = path.basename(pathname.slice("/docs/".length));
        return sendFile(res, path.join(cfg.repoRoot, ".docs", name));
      }

      // API: Health
      if (method === "GET" && pathname === "/api/health") {
        return sendJson(res, 200, {
          status: "ok",
          activeRuns: Array.from(activeRuns.keys()),
          dockerReady: isDockerDaemonReady(),
          capabilities: {
            taskInsights: true,
            versionedEvidence: true,
            manualRetry: true,
            taskArchive: true,
            workspaceDiff: true,
            dynamicModels: true,
            autoModelSwitch: true,
          },
        });
      }

      // API: Inspect local Git repository for git_worktree mode (branch discovery + Gate 1 preset detection)
      if (method === "POST" && pathname === "/api/repos/inspect") {
        const body = await readJsonBody(req);
        const repoPath = String(body.repoPath || "").trim();
        const info = inspectLocalGitRepo(repoPath);
        return sendJson(res, info.valid ? 200 : 400, info);
      }

      // API: Environment Doctor (Node / pnpm / Git / Template / Docker / Coding CLIs)
      if (method === "GET" && pathname === "/api/doctor") {
        return sendJson(res, 200, runEnvironmentDoctor(cfg.templateDir));
      }

      // API: Live opencode provider-agnostic model catalog
      if (method === "GET" && pathname === "/api/models") {
        const refresh = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";
        const includeAll = url.searchParams.get("provider") === "all";
        const catalog = getOpencodeModelCatalog({ refresh });
        return sendJson(res, 200, {
          source: catalog.source,
          refreshedAt: catalog.refreshedAt,
          defaultModel: catalog.defaultModel,
          models: catalog.models,
          providers: catalog.providers,
          groups: catalog.groups,
          defaultFallbackPool: catalog.defaultFallbackPool,
          ...(includeAll ? { allModels: catalog.allModels } : { allCount: catalog.allModels.length }),
        });
      }

      // API: 2-minute Pre-Sleep Contract Clarification + Handy Team Planner
      if (method === "POST" && pathname === "/api/clarify") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim();
        const goal = String(body.goal || "").trim();
        const customRoles = listCustomRoles(cfg.repoRoot);
        return sendJson(res, 200, {
          questions: generateClarificationQuestions(title, goal),
          teamPlan: inferTeamPlan(title, goal, customRoles),
          customRoles,
        });
      }

      // API: Custom Specialist Roles Library (templates + slots + CRUD + magic suggest)
      if (method === "GET" && pathname === "/api/roles") {
        return sendJson(res, 200, {
          customRoles: listCustomRoles(cfg.repoRoot),
          templates: ROLE_TEMPLATES,
          slots: ROLE_SLOT_META,
        });
      }

      if (method === "POST" && pathname === "/api/roles/suggest") {
        const body = await readJsonBody(req);
        const desc = String(body.description || "").trim();
        return sendJson(res, 200, { suggestion: suggestCustomRoleFromText(desc) });
      }

      if (method === "POST" && pathname === "/api/roles") {
        const body = await readJsonBody(req);
        const saved = saveCustomRole(cfg.repoRoot, body as Partial<CustomRoleDef>);
        const joinTaskId = body.joinTaskId ? String(body.joinTaskId).trim() : "";
        let joinedTask = false;
        if (joinTaskId) {
          try {
            const sm = TaskStateMachine.load(cfg.runsRoot, joinTaskId);
            const cur = sm.contract.customRoles || [];
            const next = [...cur.filter((r) => r.id !== saved.id), saved];
            sm.contract.customRoles = next;
            if (saved.model) {
              sm.contract.roleModels = { ...(sm.contract.roleModels || {}), [saved.id]: saved.model };
            }
            fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
            sm.emit({
              type: "auto_decision",
              role: "handy",
              summary: `已为本任务新增专家角色「${saved.name}（${saved.title}）」，挂载于 ${saved.slot}（产出 ${saved.outputFile}）`,
              data: { teamUpdated: true, customRoleId: saved.id },
            });
            eventBus.publishState(sm.state);
            joinedTask = true;
          } catch {
            // ignore missing task
          }
        }
        return sendJson(res, 201, { role: saved, joinedTask, customRoles: listCustomRoles(cfg.repoRoot) });
      }

      const roleDelMatch = pathname.match(/^\/api\/roles\/([^/]+)$/);
      if (roleDelMatch && method === "DELETE") {
        const deleted = deleteCustomRole(cfg.repoRoot, roleDelMatch[1]);
        return sendJson(res, deleted ? 200 : 404, { deleted, customRoles: listCustomRoles(cfg.repoRoot) });
      }

      // API: Read/Update Role Skills (engine/skills/<role>.md)
      const skillMatch = pathname.match(/^\/api\/skills\/(pm|ui|arch|eng|qa)$/);
      if (skillMatch) {
        const roleId = skillMatch[1];
        const skillFile = path.join(cfg.repoRoot, "engine", "skills", `${roleId}.md`);
        if (method === "GET") {
          const content = fs.existsSync(skillFile) ? fs.readFileSync(skillFile, "utf8") : "";
          return sendJson(res, 200, { roleId, content, path: skillFile });
        }
        if (method === "PUT") {
          const body = await readJsonBody(req);
          const content = String(body.content ?? "");
          fs.mkdirSync(path.dirname(skillFile), { recursive: true });
          fs.writeFileSync(skillFile, content.endsWith("\n") ? content : content + "\n", "utf8");
          return sendJson(res, 200, { roleId, saved: true, bytes: Buffer.byteLength(content, "utf8") });
        }
      }

      // API: List tasks
      if (method === "GET" && pathname === "/api/tasks") {
        return sendJson(res, 200, { tasks: listAllTasks(cfg.runsRoot) });
      }

      // API: Create & launch a new task in background
      if (method === "POST" && pathname === "/api/tasks") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim() || "未命名全栈需求";
        const goal = String(body.goal || "").trim() || title;
        const executor = (String(body.executor || "opencode") as ExecutorKind);
        const model = body.model ? String(body.model).trim() : undefined;
        const now = new Date();
        const stamp = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
        const rawId = body.taskId ? String(body.taskId).replace(/[^a-zA-Z0-9_-]/g, "") : "";
        const taskId = rawId || `task_${stamp}`;

        const allLibraryRoles = listCustomRoles(cfg.repoRoot);
        const rawEnabled = Array.isArray(body.enabledStages)
          ? (body.enabledStages as unknown[])
              .map((s) => String(s))
              .filter((s): s is StageId => (ALL_STAGES as string[]).includes(s))
          : undefined;
        const enabledStages: StageId[] | undefined =
          rawEnabled && rawEnabled.length > 0
            ? (Array.from(new Set([...rawEnabled, "deliver"])) as StageId[])
            : undefined;
        const requestedCustomIds = Array.isArray(body.customRoleIds)
          ? new Set((body.customRoleIds as unknown[]).map((x) => String(x)))
          : null;
        const customRoles: CustomRoleDef[] | undefined = requestedCustomIds
          ? allLibraryRoles.filter((r) => requestedCustomIds.has(r.id))
          : Array.isArray(body.customRoles)
            ? (body.customRoles as CustomRoleDef[])
            : undefined;

        const liveCatalog = executor === "opencode" ? getOpencodeModelCatalog() : null;
        const defaultQaModel =
          liveCatalog?.models.find((m) => /(flash|mini|haiku)/i.test(m.id))?.id ||
          liveCatalog?.defaultFallbackPool[1] ||
          liveCatalog?.defaultModel;
        const mergedRoleModels: Partial<Record<string, string>> =
          body.roleModels && typeof body.roleModels === "object"
            ? { ...(body.roleModels as Record<string, string>) }
            : executor === "opencode" && defaultQaModel
              ? { qa: defaultQaModel }
              : {};
        for (const cr of customRoles || []) {
          if (cr.model && !mergedRoleModels[cr.id]) mergedRoleModels[cr.id] = cr.model;
        }
        const autoSwitchModel = Boolean(body.autoSwitchModel);
        const fallbackModels = Array.isArray(body.fallbackModels)
          ? (body.fallbackModels as unknown[]).map((x) => String(x).trim()).filter(Boolean)
          : undefined;

        const workspaceMode = body.workspaceMode === "git_worktree" ? "git_worktree" : "template";
        let sourceRepoPath: string | undefined;
        let baseBranch: string | undefined;
        let worktreeBranch: string | undefined;
        let detectedStack = "Next.js (App Router) + TypeScript + Tailwind + shadcn + SQLite/Prisma + Playwright";
        if (workspaceMode === "git_worktree") {
          const inspected = inspectLocalGitRepo(String(body.sourceRepoPath || ""));
          if (!inspected.valid || !inspected.topLevel) {
            return sendJson(res, 400, { error: inspected.error || "无效的本地 Git 仓库路径" });
          }
          sourceRepoPath = inspected.topLevel;
          try {
            baseBranch = assertSafeGitRef(String(body.baseBranch || "").trim() || inspected.currentBranch || "HEAD", "baseBranch");
          } catch (err) {
            return sendJson(res, 400, { error: err instanceof Error ? err.message : "Invalid baseBranch" });
          }
          worktreeBranch = `handy/${taskId}`;
          detectedStack = inspected.gatePlan?.stackLabel || "Local Git Repository (Worktree)";
        }
        const gatePreset =
          body.gatePreset && ["auto", "golden-nextjs", "node", "python", "go", "rust", "custom"].includes(String(body.gatePreset))
            ? (String(body.gatePreset) as TaskContract["gatePreset"])
            : undefined;
        const parsedGateCommands = normalizeGateCommands(body.gateCommands);
        const gateCommands = parsedGateCommands.length > 0 ? parsedGateCommands : undefined;

        const contract: TaskContract = {
          taskId,
          title,
          goal,
          stack: detectedStack,
          createdAt: now.toISOString(),
          clarifications: Array.isArray(body.clarifications)
            ? (body.clarifications as TaskContract["clarifications"])
            : workspaceMode === "git_worktree"
              ? [
                  { question: "代码隔离策略", answer: `在独立 git worktree 分支 ${worktreeBranch} 上开发，绝不直接改动 ${baseBranch}` },
                  { question: "门禁验证策略", answer: `按仓库栈（${detectedStack}）执行确定性 Gate 1 校验` },
                  { question: "可逆决策策略", answer: "自动按最小改动方案推进并写入透明清单" },
                ]
              : [
                  { question: "交付形态与持久化", answer: "0→1 标准全栈 Web 应用，真实落 SQLite 数据库并可本地启动 Preview" },
                  { question: "视觉与响应式基准", answer: "高可读现代卡片风，同时适配 1280px 桌面端与 390px 移动端" },
                  { question: "可逆决策策略", answer: "自动按主推荐方案推进并写入透明清单，不中途阻塞等待" },
                ],
          autonomyPolicy: {
            reversibleDecisions: "auto_proceed_with_log",
            irreversibleActions: ["merge_main", "prod_deploy", "paid_external_api"],
            requireUiApproval: body.requireUiApproval !== false,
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
          roleModels: Object.keys(mergedRoleModels).length ? mergedRoleModels : undefined,
          autoSwitchModel,
          ...(fallbackModels && fallbackModels.length ? { fallbackModels } : {}),
          sandboxMode: isDockerDaemonReady() ? "docker" : "local",
          workspaceMode,
          ...(sourceRepoPath ? { sourceRepoPath } : {}),
          ...(baseBranch ? { baseBranch } : {}),
          ...(worktreeBranch ? { worktreeBranch } : {}),
          ...(gatePreset ? { gatePreset } : {}),
          ...(gateCommands && gateCommands.length ? { gateCommands } : {}),
          ...(enabledStages ? { enabledStages } : {}),
          ...(body.teamProfile ? { teamProfile: String(body.teamProfile) } : {}),
          ...(body.teamRationale ? { teamRationale: String(body.teamRationale) } : {}),
          ...(customRoles && customRoles.length > 0 ? { customRoles } : {}),
        };

        const sm = TaskStateMachine.create(cfg.runsRoot, contract);
        startTaskInBackground(sm, cfg);
        return sendJson(res, 201, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
      }

      // Match /api/tasks/:taskId[/action]
      const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)(?:\/(.+))?$/);
      if (taskMatch) {
        const taskId = taskMatch[1];
        const action = taskMatch[2] || "";
        if (!SAFE_TASK_ID_RE.test(taskId)) {
          return sendJson(res, 400, { error: "Invalid taskId" });
        }

        if (method === "GET" && action === "") {
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "GET" && action === "diff") {
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          const rawScope = String(url.searchParams.get("scope") || "auto");
          const scope: DiffScope = rawScope === "working" || rawScope === "commit" ? rawScope : "auto";
          const commit = url.searchParams.get("commit") || undefined;
          return sendJson(res, 200, getWorkspaceDiff(sm.paths.workspaceDir, { scope, commit }));
        }

        if (method === "POST" && action === "archive") {
          if (activeRuns.has(taskId)) {
            return sendJson(res, 409, { error: "任务正在运行中，请先停止再归档" });
          }
          const body = await readJsonBody(req);
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          const nextArchived = body.archived === undefined ? !sm.state.archived : Boolean(body.archived);
          sm.state.archived = nextArchived;
          sm.state.archivedAt = nextArchived ? new Date().toISOString() : undefined;
          sm.persist();
          return sendJson(res, 200, {
            taskId,
            archived: Boolean(sm.state.archived),
            archivedAt: sm.state.archivedAt || null,
          });
        }

        if (method === "DELETE" && action === "") {
          if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) {
            return sendJson(res, 400, { error: "Invalid taskId" });
          }
          if (activeRuns.has(taskId)) {
            return sendJson(res, 409, { error: "任务正在运行中，请先停止再删除" });
          }
          const taskDir = path.resolve(cfg.runsRoot, taskId);
          const rootResolved = path.resolve(cfg.runsRoot);
          if (!taskDir.startsWith(rootResolved + path.sep) || !fs.existsSync(taskDir)) {
            return sendJson(res, 404, { error: "Task not found" });
          }
          stopPreview(taskId);
          try {
            const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
            if (sm.contract.workspaceMode === "git_worktree" && sm.contract.sourceRepoPath) {
              removeGitWorktreeIfPresent(sm.contract.sourceRepoPath, sm.paths.workspaceDir);
            }
          } catch {
            // ignore missing/corrupt contract on deletion
          }
          fs.rmSync(taskDir, { recursive: true, force: true });
          return sendJson(res, 200, { deleted: true, taskId });
        }

        if (method === "POST" && action === "retry") {
          if (activeRuns.has(taskId)) return sendJson(res, 409, { error: "任务正在运行，请先停止或等待本轮结束" });
          const body = await readJsonBody(req);
          if (body.executor !== undefined && !["opencode", "claude", "codex", "mock"].includes(String(body.executor))) {
            return sendJson(res, 400, { error: "不支持的执行器" });
          }
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (sm.state.status === "delivered" || /Token budget limit exceeded/i.test(sm.state.abortReason || "")) {
            return sendJson(res, 409, { error: "已交付任务请使用局部返工；预算用完的任务需要先调整预算" });
          }
          stopPreview(taskId);
          prepareTaskRetry(sm, { executor: body.executor as ExecutorKind | undefined,
            model: body.model === undefined ? undefined : String(body.model).trim() });
          startTaskInBackground(sm, cfg);
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "POST" && action === "resume") {
          const body = await readJsonBody(req);
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (!activeRuns.has(taskId)) {
            let contractChanged = false;
            if (body.executor) {
              sm.contract.executor = String(body.executor) as ExecutorKind;
              contractChanged = true;
            }
            if (body.model !== undefined) {
              sm.contract.model = body.model ? String(body.model).trim() : undefined;
              contractChanged = true;
            }
            if (contractChanged) {
              fs.writeFileSync(
                sm.paths.contractFile,
                JSON.stringify(sm.contract, null, 2) + "\n",
                "utf8",
              );
            }
            sm.resetActiveWindow();
            startTaskInBackground(sm, cfg);
          }
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "POST" && action === "cancel") {
          const ctrl = activeRuns.get(taskId);
          if (ctrl) ctrl.abort();
          return sendJson(res, 200, { taskId, cancelled: Boolean(ctrl) });
        }

        if (method === "PATCH" && action === "role-model") {
          const body = await readJsonBody(req);
          const roleId = String(body.roleId || "").trim();
          const model = String(body.model || "").trim();
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          const customIds = new Set((sm.contract.customRoles || []).map((r) => r.id));
          if (!["pm", "ui", "arch", "eng", "qa", "handy"].includes(roleId) && !customIds.has(roleId)) {
            return sendJson(res, 400, { error: `Invalid roleId: ${roleId}` });
          }
          sm.contract.roleModels = { ...(sm.contract.roleModels || {}) };
          if (model) {
            sm.contract.roleModels[roleId as keyof NonNullable<TaskContract["roleModels"]>] = model;
          } else {
            delete sm.contract.roleModels[roleId as keyof NonNullable<TaskContract["roleModels"]>];
          }
          fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
          sm.emit({
            type: "auto_decision",
            role: "handy",
            summary: `角色 ${roleId} 模型已切换为 ${model || sm.contract.model || sm.contract.executor}`,
          });
          eventBus.publishState(sm.state);
          return sendJson(res, 200, { taskId, roleId, roleModels: sm.contract.roleModels });
        }

        if (method === "PATCH" && action === "model-policy") {
          const body = await readJsonBody(req);
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (body.autoSwitchModel !== undefined) {
            sm.contract.autoSwitchModel = Boolean(body.autoSwitchModel);
          }
          if (Array.isArray(body.fallbackModels)) {
            const list = (body.fallbackModels as unknown[]).map((x) => String(x).trim()).filter(Boolean);
            sm.contract.fallbackModels = list.length ? list : undefined;
          }
          fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
          sm.emit({
            type: "auto_decision",
            role: "handy",
            summary: `模型自动切换策略已更新：${sm.contract.autoSwitchModel !== false ? "已开启自动回退" : "仅使用指定模型"}`,
          });
          sm.persist();
          return sendJson(res, 200, {
            taskId,
            autoSwitchModel: sm.contract.autoSwitchModel !== false,
            fallbackModels: sm.contract.fallbackModels || [],
          });
        }

        if (method === "PATCH" && action === "team") {
          const body = await readJsonBody(req);
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          const cur = sm.contract.customRoles || [];
          let next = [...cur];
          let msg = "";
          if (body.addRoleId) {
            const lib = listCustomRoles(cfg.repoRoot);
            const found = lib.find((r) => r.id === String(body.addRoleId));
            if (!found) return sendJson(res, 404, { error: "Custom role not found" });
            next = [...next.filter((r) => r.id !== found.id), found];
            msg = `专家角色「${found.name}（${found.title}）」已加入当前任务`;
          } else if (body.removeRoleId) {
            const rid = String(body.removeRoleId);
            const removed = next.find((r) => r.id === rid);
            next = next.filter((r) => r.id !== rid);
            msg = removed ? `已将专家角色「${removed.name}」移出当前任务` : `已更新任务角色编制`;
          }
          sm.contract.customRoles = next;
          fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
          if (msg) {
            sm.emit({
              type: "auto_decision",
              role: "handy",
              summary: msg,
              data: { teamUpdated: true },
            });
          }
          eventBus.publishState(sm.state);
          return sendJson(res, 200, { taskId, customRoles: next });
        }

        if (method === "POST" && action === "preview/start") {
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (sm.contract.executor !== "mock") {
            const errors = validateImplementationOutput(cfg.templateDir, sm.paths.workspaceDir, sm.paths.artifactsDir, {
              workspaceMode: sm.contract.workspaceMode,
              baseBranch: sm.contract.baseBranch,
            });
            if (errors.length) {
              return sendJson(res, 409, { error: `实现产出尚未通过校验，无法启动预览：${errors.join("；")}` });
            }
          }
          const current = loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir);
          if (!current.insights.evidence.previewReady) {
            return sendJson(res, 409, { error: current.insights.evidence.previewReason });
          }
          const info = await startPreview(taskId, sm.paths.workspaceDir, current.insights.revision.commitHash);
          return sendJson(res, 200, info);
        }

        if (method === "POST" && action === "preview/stop") {
          return sendJson(res, 200, stopPreview(taskId));
        }

        if (method === "POST" && action === "export-report") {
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          const docsDir = path.join(cfg.repoRoot, ".docs");
          const result = exportAllTaskReports(sm, docsDir);
          const primary = result.built[result.built.length - 1];
          return sendJson(res, 200, {
            ...result,
            reportCode: primary?.reportCode,
            reportUrl: result.links.deliveryUrl || result.links.hubUrl,
            hubUrl: result.links.hubUrl || "/docs/report-hub.html",
            reports: result.links,
          });
        }

        if (method === "POST" && action === "approve-ui") {
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (activeRuns.has(taskId)) {
            return sendJson(res, 409, { error: "任务正在运行中，请稍候" });
          }
          sm.state.uiApproved = true;
          sm.resetActiveWindow();
          sm.emit({
            type: "auto_decision",
            stage: "ui",
            role: "handy",
            summary: "用户已拍板通过小彩交互原型，启动 阿构 → 阿铁 → Gate 1 → 小核全自动交付",
          });
          startTaskInBackground(sm, cfg);
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "POST" && action === "revise-ui") {
          const body = await readJsonBody(req);
          const feedback = String(body.feedback || "").trim();
          if (!feedback) {
            return sendJson(res, 400, { error: "请填写对交互原型的具体修改意见" });
          }
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (activeRuns.has(taskId)) {
            return sendJson(res, 409, { error: "任务正在运行中，请先停止或等待本轮结束" });
          }
          const fbFile = path.join(sm.paths.artifactsDir, "ui-feedback.md");
          fs.appendFileSync(
            fbFile,
            `\n### 原型修改意见（${new Date().toISOString()}）\n${feedback}\n`,
            "utf8",
          );
          sm.state.uiApproved = false;
          stopPreview(taskId);
          sm.state.previewUrl = undefined;
          for (const stage of ["ui", "arch", "implement", "gate1", "cr", "qa", "deliver"] as const) {
            if (sm.state.stages[stage].status === "skipped") continue;
            sm.state.stages[stage].status = "pending";
            sm.state.stages[stage].lastError = undefined;
            sm.state.stages[stage].startedAt = undefined;
            sm.state.stages[stage].finishedAt = undefined;
          }
          sm.state.gateFixRound = 0; sm.state.crFixRound = 0; sm.state.qaFixRound = 0;
          sm.resetActiveWindow();
          sm.emit({
            type: "auto_decision",
            stage: "ui",
            role: "handy",
            summary: `收到用户原型修改意见，仅重跑小彩调整 prototype.html（不动后端与开发）：${feedback.slice(0, 140)}`,
          });
          startTaskInBackground(sm, cfg);
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "POST" && action === "rework") {
          const body = await readJsonBody(req);
          const feedback = String(body.feedback || "").trim();
          if (!feedback) {
            return sendJson(res, 400, { error: "请提供具体的局部返工批注内容" });
          }
          const sm = TaskStateMachine.load(cfg.runsRoot, taskId);
          if (activeRuns.has(taskId)) {
            return sendJson(res, 409, { error: "任务正在运行中，请先停止或等待本轮结束" });
          }
          stopPreview(taskId);
          const reworkFile = path.join(sm.paths.artifactsDir, "rework-feedback.md");
          sm.state.previewUrl = undefined;
          const entry = `\n### 局部返工批注（${new Date().toISOString()}）\n${feedback}\n`;
          fs.appendFileSync(reworkFile, entry, "utf8");

          // Only reset engineering -> gate1 -> cr -> qa -> deliver; keep spec/ui/arch intact
          for (const st of ["implement", "gate1", "cr", "qa", "deliver"] as const) {
            sm.state.stages[st].status = "pending";
            sm.state.stages[st].lastError = undefined;
          }
          sm.state.gateFixRound = 0;
          sm.state.crFixRound = 0;
          sm.state.qaFixRound = 0;
          sm.resetActiveWindow();
          sm.emit({
            type: "auto_decision",
            stage: "implement",
            role: "handy",
            summary: `收到用户局部返工批注，保留 Spec/UI/Arch，仅重跑 阿铁 → Gate 1 → 小核：${feedback.slice(0, 140)}`,
          });
          startTaskInBackground(sm, cfg);
          return sendJson(res, 200, loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));
        }

        if (method === "GET" && action === "file") {
          const rel = url.searchParams.get("path") || "";
          const taskRoot = path.resolve(cfg.runsRoot, taskId);
          const target = path.resolve(taskRoot, rel);
          if (!target.startsWith(taskRoot + path.sep)) {
            return sendJson(res, 403, { error: "Forbidden path" });
          }
          if (!fs.existsSync(taskRoot) || !fs.existsSync(target)) {
            return sendJson(res, 404, { error: "File not found" });
          }
          const realRoot = fs.realpathSync(taskRoot);
          const realTarget = fs.realpathSync(target);
          if (!realTarget.startsWith(realRoot + path.sep)) {
            return sendJson(res, 403, { error: "Forbidden symlink target" });
          }
          const ext = path.extname(realTarget).toLowerCase();
          const sandboxHeaders =
            ext === ".html" || ext === ".htm" || ext === ".svg"
              ? { "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-modals" }
              : undefined;
          return sendFile(res, realTarget, sandboxHeaders);
        }

        if (method === "GET" && action === "stream") {
          req.socket.setTimeout(0);
          req.socket.setNoDelay(true);
          req.socket.setKeepAlive(true);
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          });
          res.flushHeaders?.();

          const writeSse = (event: string, data: unknown) => {
            if (res.writableEnded) return;
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          };

          writeSse("snapshot", loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir));

          const unsubscribe = eventBus.subscribeTask(taskId, (msg) => {
            if (msg.kind === "event") {
              writeSse("log", msg.event);
            } else {
              const fresh = loadTaskSnapshot(cfg.runsRoot, taskId, cfg.templateDir);
              writeSse("state", {
                state: msg.state,
                running: activeRuns.has(taskId),
                progressPct: computeProgress(msg.state),
                insights: fresh.insights,
                preview: fresh.preview,
              });
            }
          });

          const heartbeat = setInterval(() => {
            writeSse("ping", { ts: Date.now() });
          }, 12_000);

          req.on("close", () => {
            clearInterval(heartbeat);
            unsubscribe();
          });
          return;
        }
      }

      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Not Found" }));
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.status : 500;
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, status, { error: msg });
    }
  });

  // Disable Node's default 5-minute request timeout so long-lived SSE streams never drop
  server.requestTimeout = 0;
  server.headersTimeout = 0;

  server.listen(cfg.port, host, () => {
    console.log(`HANDY Live Workspace Server running at http://${host}:${cfg.port}`);
    console.log(`  Runs Dir : ${cfg.runsRoot}`);
    console.log(`  Web UI   : ${webDir}`);
  });

  return server;
}
