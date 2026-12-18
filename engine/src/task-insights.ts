import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { RunPaths } from "./state-machine.ts";
import type { CrReport, DeliveryBundle, EventRecord, GateReport, QaReport, StageId, TaskContract, TaskState } from "./types.ts";
import { validateImplementationOutput } from "./sandbox.ts";
import { isLoopWatchdogText } from "./loop-watchdog.ts";

export interface WorkspaceRevision {
  commitHash?: string;
  clean: boolean | null;
  lastWrite?: { file: string; ts: string };
}

export function inspectWorkspace(workspaceDir: string): WorkspaceRevision {
  const git = (args: string[]) => spawnSync("git", args, { cwd: workspaceDir, encoding: "utf8", timeout: 2000, maxBuffer: 1024 * 1024 });
  const head = git(["rev-parse", "HEAD"]);
  const dirty = git(["status", "--porcelain", "--", "src", "prisma/*.prisma", "prisma/**/*.sql", "prisma/*.ts", "prisma/*.js", "prisma/*.json", "prisma/*.toml", "package.json", "next.config.*", "tsconfig.json"]);
  const revision: WorkspaceRevision = { commitHash: head.status === 0 ? head.stdout.trim() : undefined, clean: dirty.status === 0 ? !dirty.stdout.trim() : null };
  let latest = 0;
  let visited = 0;
  const walk = (base: string) => {
    if (!fs.existsSync(base)) return;
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (++visited > 2000 || entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const file = path.join(base, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && /\.(tsx?|jsx?|css|scss|json|prisma|sql)$/i.test(entry.name)) {
        const modified = fs.statSync(file).mtimeMs;
        if (modified > latest) {
          latest = modified;
          revision.lastWrite = { file: path.relative(workspaceDir, file), ts: new Date(modified).toISOString() };
        }
      }
    }
  };
  try { walk(path.join(workspaceDir, "src")); walk(path.join(workspaceDir, "prisma")); } catch { /* Files can disappear during an edit. */ }
  return revision;
}

export function sameCommit(a?: string, b?: string): boolean {
  return !!a && !!b && /^[a-f0-9]{7,40}$/i.test(a) && /^[a-f0-9]{7,40}$/i.test(b) && (a.startsWith(b) || b.startsWith(a));
}

const STAGE_NAMES: Record<StageId, string> = { spec: "需求拆解", ui: "原型设计", arch: "架构设计", implement: "代码实现", gate1: "运行验证", cr: "代码审查", qa: "验收测试", deliver: "整理交付" };

export function deriveActivity(state: TaskState, running: boolean, events: EventRecord[], revision: WorkspaceRevision, now = Date.now()) {
  const stage = state.currentStage;
  const checkpoint = stage ? state.stages[stage] : undefined;
  const startedAt = checkpoint?.startedAt || state.startedAt;
  const start = Date.parse(startedAt || "") || 0;
  const outputs = events.filter((e) => e.type === "agent_output" && e.stage === stage && Date.parse(e.ts) >= start);
  const latest = outputs.at(-1);
  const lastOutputAt = latest?.ts;
  const write = revision.lastWrite && Date.parse(revision.lastWrite.ts) >= start ? revision.lastWrite : undefined;
  const quietMs = now - Math.max(Date.parse(lastOutputAt || "") || 0, Date.parse(write?.ts || "") || 0, start || now);
  let kind = "paused";
  let label = "任务已暂停";
  if (state.status === "waiting_user") { kind = "approval"; label = "等你确认原型"; }
  else if (running) {
    if (latest?.data?.retry && quietMs < 15_000) { kind = "retrying"; label = "正在自动重试"; }
    else if (["spec", "ui", "arch", "implement", "cr", "qa"].includes(stage || "") && quietMs > 30_000) { kind = "waiting_model"; label = "等待模型响应"; }
    else { kind = "working"; label = stage ? `正在${STAGE_NAMES[stage]}` : "正在准备任务"; }
  } else if (state.status === "delivered") { kind = "complete"; label = "任务已交付"; }
  else if (state.status === "pending") { kind = "pending"; label = "任务待启动"; }
  else if (state.status !== "aborted" || !/Cancelled by observer/i.test(state.abortReason || "")) { kind = "failed"; label = "任务需要处理"; }
  return { kind, label, stage, startedAt, attempt: checkpoint?.attempts || 0, lastOutputAt, lastWrite: write,
    retryAttempt: latest?.data?.retry, elapsedSec: startedAt ? Math.max(0, Math.floor((now - start) / 1000)) : 0 };
}

export function explainFailure(state: TaskState, gate?: GateReport | null, qa?: QaReport | null, cr?: CrReport | null) {
  const current = state.currentStage;
  const failed = (Object.entries(state.stages) as Array<[StageId, TaskState["stages"][StageId]]>)
    .filter(([, cp]) => cp.status === "failed").sort((a, b) => Date.parse(b[1].finishedAt || "") - Date.parse(a[1].finishedAt || ""));
  const stage = current && state.stages[current].status === "failed" ? current : failed[0]?.[0] || current;
  const technical = String(state.abortReason || (stage && state.stages[stage].lastError) || "任务在检查点暂停")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi, "$1<redacted>")
    .replace(/((?:api[_-]?key|authorization|password|secret|token)\s*[:=]\s*)[^\s,;]+/gi, "$1<redacted>");
  let title = "本轮执行未完成";
  let detail = "可以保留已有产出，从失败的阶段继续处理。";
  let kind = "execution";
  if (/Cancelled by observer/i.test(technical)) { title = "任务已停止"; detail = "已有文件和检查点已保留，可以继续执行。"; kind = "cancelled"; }
  else if (isLoopWatchdogText(technical)) { title = "检测到空转死循环，已自动熔断止损"; detail = "为保护模型额度已主动停止当前轮次，未自动切换模型接棒。请检查报错后手动决定「修复并重试」或「换模型重试」。"; kind = "loop_halted"; }
  else if (/fix loop limit exceeded/i.test(technical)) { title = "自动修复次数已用完"; detail = "检查未通过项后，可以主动开启新一轮修复，或换模型重试。"; kind = "retry_limit"; }
  else if (/Wall-clock limit exceeded/i.test(technical)) { title = "本轮执行时间已用完"; detail = "已有产出已保留，重试会开启新的执行时间窗口。"; kind = "time_limit"; }
  else if (/Token budget limit exceeded/i.test(technical)) { title = "任务预算已用完"; detail = "调整任务预算后再继续，已有费用记录会保留。"; kind = "budget_limit"; }
  else if (/idle-timeout|ECONNRESET|ETIMEDOUT|502|503|socket connection|fetch failed/i.test(technical)) { title = "模型响应中断"; detail = "可以重试当前阶段，或选择其他模型继续。"; kind = "transport"; }
  else if (/implementation evidence|实现产出|golden template|hallucinat/i.test(technical)) { title = "实现产出未通过检查"; detail = "业务页面或实现方案尚未正确落盘，需要继续完成代码实现。"; kind = "implementation"; }
  else if (stage === "gate1") { title = "运行验证未通过"; detail = "根据下方未通过项修复代码后，重新验证当前版本。"; kind = "gate"; }
  else if (stage === "cr") { title = "代码审查需要修改"; detail = "修复审查发现的问题后，重新进行代码审查。"; kind = "cr"; }
  else if (stage === "qa") { title = "验收测试未通过"; detail = "修复复现的问题后，重新验证对应的验收标准。"; kind = "qa"; }
  const failedItems = stage === "gate1" ? (gate?.checks || []).filter((c) => !c.passed).map((c) => c.name)
    : stage === "qa" ? (qa?.defects || []).map((d) => d.summary)
    : stage === "cr" ? (cr?.findings || []).filter((f) => f.sev === "P0").map((f) => f.title) : [];
  return { title, detail, kind, stage, technical, failedItems };
}

type ReportStatus = "current" | "historical" | "pending" | "skipped";
interface VersionedReport { commitHash?: string; timestamp?: string; passed?: boolean; }
export function reportStatus(report: VersionedReport | null | undefined, checkpoint: TaskState["stages"][StageId], revision: WorkspaceRevision): ReportStatus {
  if (checkpoint.status === "skipped") return "skipped";
  if (!report) return "pending";
  const completed = checkpoint.status === "done" || checkpoint.status === "failed";
  const timeMatches = !checkpoint.startedAt || Date.parse(report.timestamp || "") >= Date.parse(checkpoint.startedAt) - 1000;
  const resultMatches = (checkpoint.status === "done" && report.passed === true) || (checkpoint.status === "failed" && report.passed === false);
  return completed && resultMatches && timeMatches && revision.clean === true && sameCommit(report.commitHash, revision.commitHash) ? "current" : "historical";
}

export function buildTaskInsights(input: {
  contract: TaskContract; state: TaskState; paths: RunPaths; running: boolean; events: EventRecord[]; artifacts: string[];
  gateReport: GateReport | null; qaReport: QaReport | null; crReport: CrReport | null; bundle: DeliveryBundle | null;
  preview: { running: boolean; commitHash?: string }; templateDir: string;
}) {
  const { contract, state, paths, gateReport, qaReport, crReport, bundle } = input;
  const revision = inspectWorkspace(paths.workspaceDir);
  const enabled = (s: StageId) => state.stages[s].status !== "skipped" && (!contract.enabledStages?.length || contract.enabledStages.includes(s));
  const status = (report: VersionedReport | null, stage: StageId) => enabled(stage) ? reportStatus(report, state.stages[stage], revision) : "skipped" as const;
  const gate = status(gateReport, "gate1"), qa = status(qaReport, "qa"), cr = status(crReport, "cr");
  const wsOpts = { workspaceMode: contract.workspaceMode, baseBranch: contract.baseBranch };
  const implementationErrors = enabled("implement") && contract.executor !== "mock" ? validateImplementationOutput(input.templateDir, paths.workspaceDir, paths.artifactsDir, wsOpts) : [];
  const implementReady = enabled("implement") && state.stages.implement.status === "done" && revision.clean === true && implementationErrors.length === 0;
  let planCommit: string | undefined;
  let planExists = false;
  try { const plan = JSON.parse(fs.readFileSync(path.join(paths.artifactsDir, "impl-plan.json"), "utf8")); planCommit = plan.commitHash; planExists = true; } catch { /* No verified implementation report. */ }
  const validationsReady = (gate === "skipped" || (gate === "current" && gateReport?.passed === true))
    && (qa === "skipped" || (qa === "current" && qaReport?.passed === true))
    && (cr === "skipped" || (cr === "current" && crReport?.passed === true));
  const bundleCurrent = !!bundle && bundle.status === "delivered" && state.status === "delivered"
    && (enabled("implement") ? sameCommit(bundle.commitHash, revision.commitHash) && implementReady && validationsReady : true);
  const previewReady = implementReady && (gate === "skipped" || (gate === "current" && gateReport?.passed === true));
  const previewStatus = input.preview.running ? (previewReady && sameCommit(input.preview.commitHash, revision.commitHash) ? "current" : "historical") : "pending";
  const screenshots = input.artifacts.filter((f) => /\.(png|jpe?g)$/i.test(f)).map((file) => {
    const relative = (p: string) => path.isAbsolute(p) ? path.relative(paths.root, p) : p.startsWith("screenshots/") ? `artifacts/${p}` : p;
    const gateRefs = (gateReport?.screenshots || []).map(relative);
    const qaRefs = (qaReport?.acResults || []).flatMap((r) => r.evidence || []).map(relative);
    const source = gateRefs.includes(file) ? "gate1" : qaRefs.includes(file) ? "qa" : undefined;
    const evidenceTime = source === "gate1" ? gateReport?.timestamp : qaReport?.timestamp;
    let unchanged = false;
    try { unchanged = fs.statSync(path.join(paths.root, file)).mtimeMs <= Date.parse(evidenceTime || "") + 1000; } catch { /* Missing screenshot remains unverified. */ }
    return { file, source, status: source && unchanged && (source === "gate1" ? gate === "current" : qa === "current") ? "current" : source && unchanged ? "historical" : "pending" };
  });
  const activity = deriveActivity(state, input.running, input.events, revision);
  if (contract.executor === "mock" && state.status === "delivered") activity.label = "演示流程已完成";
  if (state.status === "delivered" && !bundleCurrent) { activity.kind = "needs_validation"; activity.label = "交付结果待验证"; }
  const failed = !input.running && !["pending", "waiting_user", "delivered"].includes(state.status);
  const failure = failed ? explainFailure(state, gateReport, qaReport, crReport) : null;
  return { activity, failure, revision, evidence: { gate, qa, cr, implementation: implementReady && sameCommit(planCommit, revision.commitHash) ? "current" : planExists ? "historical" : "pending", bundle: bundleCurrent ? "current" : bundle ? "historical" : "pending",
    preview: previewStatus, screenshots, deliveryReady: bundleCurrent, previewReady,
    previewReason: !enabled("implement") ? "本任务没有代码实现阶段" : !implementReady ? "代码实现尚未通过校验，或工作区存在未提交改动" : "当前版本的运行验证尚未通过" },
    recovery: { canRetry: !input.running && state.status !== "delivered" && failure?.kind !== "budget_limit",
      canReviseUi: !input.running && enabled("ui") && input.artifacts.includes("artifacts/prototype.html") } };
}
