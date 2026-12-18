import fs from "node:fs";
import path from "node:path";
import type { CrReport, CustomRoleDef, GateReport, QaReport, RoleId, RoleSlot, StageId } from "./types.ts";
import { TaskStateMachine } from "./state-machine.ts";
import { runDeterministicGate } from "./gate-runner.ts";
import {
  exportAllTaskReports,
  exportCrReport,
  exportImplPlanReport,
  exportQaReport,
} from "./report-exporter.ts";
import {
  commitWorkspaceChanges,
  ensureIsolatedArtifactsRoot,
  validateImplementationOutput,
  measureWorkspaceCodeMetrics,
  prepareGitWorktreeWorkspace,
  prepareTaskWorkspace,
  verifyQaDidNotMutateAppCode,
} from "./sandbox.ts";
import { createExecutor, describeStageRole } from "./executors.ts";
import { writeDeliveryBundle } from "./delivery-bundle.ts";
import { startPreview, stopPreview } from "./preview-manager.ts";
import { buildDefaultFallbackPool, getOpencodeModelCatalog, pickNextFallbackModel } from "./model-catalog.ts";
import { isLoopWatchdogText } from "./loop-watchdog.ts";

export interface OrchestratorOptions {
  repoRoot: string;
  runsRoot: string;
  templateDir: string;
  signal?: AbortSignal;
}

function ingestUiAutoDecisions(sm: TaskStateMachine): void {
  const decisionFile = path.join(sm.paths.artifactsDir, "ui-decisions.json");
  if (!fs.existsSync(decisionFile)) return;
  try {
    const items = JSON.parse(fs.readFileSync(decisionFile, "utf8")) as Array<{
      id: string;
      topic: string;
      chosen: string;
      alternatives?: string[];
      rationale: string;
    }>;
    if (!Array.isArray(items) || items.length === 0) return;
    // Replace superseded UI-stage decisions on revision so autoDecisions always reflects the latest approved UI round
    sm.state.autoDecisions = sm.state.autoDecisions.filter((d) => d.stage !== "ui");
    sm.persist();
    for (const item of items) {
      sm.recordAutoDecision({
        id: item.id,
        stage: "ui",
        role: "ui",
        topic: item.topic,
        chosen: item.chosen,
        alternatives: item.alternatives ?? [],
        rationale: item.rationale,
        reversible: true,
      });
    }
  } catch {
    // Ignore malformed optional ui-decisions.json
  }
}

function tailError(stderr: string, stdout = ""): string {
  const clean = stripAnsi((stderr || stdout || "").trim());
  if (!clean) return "(no error output)";
  return clean.length > 500 ? "..." + clean.slice(-500) : clean;
}

function isTransientTransportError(res: { ok: boolean; stderr: string; stdout: string }): boolean {
  if (res.ok) return false;
  const text = `${res.stderr}\n${res.stdout}`;
  return /socket connection was closed|ECONNRESET|ETIMEDOUT|fetch failed|HTTP 50[234]|502 Bad Gateway|503 Service|429 Too Many|rate.?limit|quota|overload|Transport:|\[idle-timeout\]|\[timeout\]/i.test(
    text,
  );
}

function isLoopWatchdogError(res: { ok: boolean; stderr: string; stdout: string }): boolean {
  return !res.ok && isLoopWatchdogText(`${res.stderr}\n${res.stdout}`);
}

function isImmediateModelSwitchError(res: { ok: boolean; stderr: string; stdout: string }): boolean {
  if (res.ok) return false;
  if (isLoopWatchdogError(res)) return false;
  const text = `${res.stderr}\n${res.stdout}`;
  return /model[_\s-]*(?:not[_\s-]*found|unavailable)|unknown model|429 Too Many|rate.?limit|insufficient.?quota|quota exceeded|provider.*unavailable/i.test(
    text,
  );
}

function resolveRoleCurrentModel(sm: TaskStateMachine, role: RoleId): string | undefined {
  return sm.contract.roleModels?.[role] || sm.contract.model;
}

function resolveFallbackPool(sm: TaskStateMachine, currentModel?: string, overridePool?: string[]): string[] {
  if (overridePool && overridePool.length > 0) return overridePool;
  if (Array.isArray(sm.contract.fallbackModels) && sm.contract.fallbackModels.length > 0) {
    return sm.contract.fallbackModels;
  }
  const catalog = getOpencodeModelCatalog();
  return buildDefaultFallbackPool(catalog.models, currentModel);
}

function applyRoleModelSwitch(
  sm: TaskStateMachine,
  stage: StageId,
  role: RoleId,
  prevModel: string | undefined,
  nextModel: string,
  reason: string,
): void {
  sm.contract.roleModels = { ...(sm.contract.roleModels || {}), [role]: nextModel };
  fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
  const summary = `自动切换模型：${prevModel || "默认模型"} → ${nextModel}（${reason}）`;
  logStep(`[${stage}/${role}] ${summary}`);
  sm.emit({
    type: "agent_output",
    stage,
    role,
    summary,
    data: { stream: "stderr", modelSwitched: true, fromModel: prevModel, toModel: nextModel },
  });
  sm.emit({
    type: "auto_decision",
    stage,
    role: "handy",
    summary,
    data: {
      modelSwitched: true,
      roleId: role,
      fromModel: prevModel,
      toModel: nextModel,
      decision: {
        topic: `${role} 阶段模型自动回退`,
        chosen: nextModel,
        rationale: reason,
      },
    },
  });
  sm.persist();
}

export async function executeWithRetry(
  executor: ReturnType<typeof createExecutor>,
  ctx: Parameters<ReturnType<typeof createExecutor>["executeStage"]>[0],
  hooks: Parameters<ReturnType<typeof createExecutor>["executeStage"]>[1],
  sm: TaskStateMachine,
  role: RoleId,
  maxRetries = 2,
  isDone?: () => boolean,
  retryOpts?: {
    maxSwitches?: number;
    fallbackPool?: string[];
    waitMs?: (attempt: number) => number;
  },
) {
  // Opt-in only (default false) so HANDY never silently burns through backup model quotas.
  const allowAutoSwitch =
    sm.contract.executor === "opencode" && sm.contract.autoSwitchModel === true;
  const maxSwitches = retryOpts?.maxSwitches ?? 2;
  const waitMsFn = retryOpts?.waitMs ?? ((n: number) => n * 5_000);
  const attemptedModels = new Set<string>();
  let currentModel = resolveRoleCurrentModel(sm, role);
  if (currentModel) {
    attemptedModels.add(currentModel.toLowerCase());
    attemptedModels.add(currentModel.replace(/#[^#]+$/, "").toLowerCase());
  }

  let sameModelRetries = 0;
  let switchesUsed = 0;
  let activeOverride: string | undefined;

  while (true) {
    const runHooks = activeOverride ? { ...hooks, modelOverride: activeOverride } : hooks;
    const res = await executor.executeStage(ctx, runHooks);
    if (res.ok || hooks?.signal?.aborted || isDone?.()) {
      return res;
    }

    // Strict circuit-breaker: loop watchdog halts immediately without retrying or handing off to another model.
    if (isLoopWatchdogError(res)) {
      logStep(`[${ctx.stage}/${role}] loop watchdog tripped — halting without auto-retry or model handoff to protect quota`);
      return res;
    }

    const immediateSwitch = isImmediateModelSwitchError(res);
    const transient = isTransientTransportError(res);
    if (!immediateSwitch && !transient) {
      return res;
    }

    const perModelLimit = allowAutoSwitch ? Math.min(1, maxRetries) : maxRetries;
    if (!immediateSwitch && sameModelRetries < perModelLimit) {
      sameModelRetries += 1;
      const delayMs = waitMsFn(sameModelRetries);
      const waitSec = Math.max(0, Math.round(delayMs / 1000));
      const msg = `检测到上游网关抖动（${tailError(res.stderr).slice(0, 120)}），${waitSec}s 后自动重试 (${sameModelRetries}/${perModelLimit})...`;
      logStep(`[${ctx.stage}/${role}] ${msg}`);
      sm.emit({
        type: "agent_output",
        stage: ctx.stage,
        role,
        summary: msg,
        data: { stream: "stderr", retry: sameModelRetries },
      });
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }

    if (allowAutoSwitch && switchesUsed < maxSwitches) {
      const pool = resolveFallbackPool(sm, currentModel, retryOpts?.fallbackPool);
      const nextModel = pickNextFallbackModel(currentModel, attemptedModels, pool);
      if (nextModel) {
        switchesUsed += 1;
        sameModelRetries = 0;
        const reason = immediateSwitch
          ? `模型限流或不可用：${tailError(res.stderr, res.stdout).slice(0, 90)}`
          : `上游超时/抖动重试失败：${tailError(res.stderr, res.stdout).slice(0, 90)}`;
        applyRoleModelSwitch(sm, ctx.stage, role, currentModel, nextModel, reason);
        currentModel = nextModel;
        activeOverride = nextModel;
        attemptedModels.add(nextModel.toLowerCase());
        attemptedModels.add(nextModel.replace(/#[^#]+$/, "").toLowerCase());
        continue;
      }
    }

    return res;
  }
}

/** Extracts the last top-level JSON object found in executor stdout (tolerates ```json fences). */
function extractJsonObject(stdout: string): Record<string, unknown> | null {
  const text = stdout.replace(/```(?:json)?/gi, "");
  let best: Record<string, unknown> | null = null;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    let depth = 0;
    let inStr = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (ch === "\\") j++;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        try {
          const obj = JSON.parse(text.slice(i, j + 1));
          if (obj && typeof obj === "object" && !Array.isArray(obj)) best = obj;
        } catch {
          // not a JSON object, keep scanning
        }
        i = j;
        break;
      }
    }
  }
  return best;
}

function abortWithBundle(
  sm: TaskStateMachine,
  reason: string,
  gateReport?: GateReport,
  qaReport?: QaReport,
): void {
  sm.emit({ type: "circuit_breaker", role: "handy", summary: reason });
  sm.setStatus("aborted", reason);
  const { bundleJsonPath, deliveryMdPath } = writeDeliveryBundle(
    sm,
    "aborted",
    gateReport,
    qaReport,
  );
  sm.emit({
    type: "task_aborted",
    role: "handy",
    summary: reason,
    data: { bundleJsonPath, deliveryMdPath },
  });
}

function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

function logStep(msg: string): void {
  const ts = new Date().toTimeString().slice(0, 8);
  console.log(`[${ts}] ${stripAnsi(msg)}`);
}

function saveStageLog(
  artifactsDir: string,
  stage: StageId,
  attempt: number,
  stdout: string,
  stderr: string,
): void {
  const logsDir = path.join(artifactsDir, "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  const content = [
    `=== STDOUT ===`,
    stdout || "(empty)",
    ``,
    `=== STDERR ===`,
    stderr || "(empty)",
  ].join("\n");
  fs.writeFileSync(path.join(logsDir, `${stage}-attempt-${attempt}.log`), content, "utf8");
}

/**
 * Executes the M0 unattended end-to-end pipeline with checkpoint/resume,
 * deterministic Gate 1 enforcement, isolated QA context, and bounded fix loops.
 */
export async function runPipeline(
  sm: TaskStateMachine,
  opts: OrchestratorOptions,
): Promise<{ status: "delivered" | "aborted" | "waiting_user"; deliveryMdPath: string }> {
  const { contract, paths } = sm;
  // Agent stages are guarded by idle-stall watchdog (240s) + task-level maxWallClockMinutes,
  // NOT killed mid-work by single-shell maxCommandTimeoutSec (which stays for Gate 1 commands).
  const executor = createExecutor(
    contract.executor,
    0,
    contract.model,
  );

  sm.setStatus("running");
  logStep(
    `START ${contract.taskId} · executor=${contract.executor}${contract.model ? ` (${contract.model})` : ""}`,
  );
  sm.emit({
    type: "task_started",
    role: "handy",
    summary: `Started task "${contract.title}" using executor=${contract.executor}${contract.model ? ` model=${contract.model}` : ""}`,
  });

  const enabledSet = new Set<StageId>(
    Array.isArray(contract.enabledStages) && contract.enabledStages.length > 0
      ? contract.enabledStages
      : ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"],
  );
  const isStageEnabled = (s: StageId) => enabledSet.has(s);

  // Mark disabled stages as skipped up-front so UI progress & stepper reflect Handy's plan
  let markedSkipped = false;
  for (const s of ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"] as StageId[]) {
    if (!isStageEnabled(s) && sm.state.stages[s].status === "pending") {
      sm.state.stages[s].status = "skipped";
      markedSkipped = true;
    }
  }
  if (markedSkipped) sm.persist();

  // Isolate artifactsDir from parent repo .git AND prepare isolated app workspace (only if engineering stages are enabled)
  ensureIsolatedArtifactsRoot(paths.artifactsDir);
  if (isStageEnabled("implement") || isStageEnabled("arch")) {
    let baselineCommit: string;
    if (contract.workspaceMode === "git_worktree" && contract.sourceRepoPath) {
      const wt = prepareGitWorktreeWorkspace({
        sourceRepoPath: contract.sourceRepoPath,
        workspaceDir: paths.workspaceDir,
        baseBranch: contract.baseBranch,
        branchName: contract.worktreeBranch || `handy/${contract.taskId}`,
      });
      baselineCommit = wt.commitHash;
      if (contract.worktreeBranch !== wt.branchName || contract.baseBranch !== wt.baseBranch) {
        contract.worktreeBranch = wt.branchName;
        contract.baseBranch = wt.baseBranch;
        fs.writeFileSync(paths.contractFile, JSON.stringify(contract, null, 2) + "\n", "utf8");
      }
      logStep(`[workspace/handy] isolated git worktree ready on branch ${wt.branchName} (base ${wt.baseBranch} @ ${baselineCommit})`);
    } else {
      baselineCommit = prepareTaskWorkspace(opts.templateDir, paths.workspaceDir);
    }
    if (!sm.state.lastCommitHash) {
      sm.state.lastCommitHash = baselineCommit;
      sm.persist();
    }
  }

  const slotAnchorStage: Record<RoleSlot, StageId> = {
    before_spec: "spec",
    before_ui: "ui",
    after_gate1: "cr",
    after_qa: "deliver",
  };

  const runCustomSlot = async (slot: RoleSlot): Promise<boolean> => {
    const customList: CustomRoleDef[] = (contract.customRoles || []).filter((r) => r.slot === slot);
    if (customList.length === 0) return true;
    if (!sm.state.customRoleStates) sm.state.customRoleStates = {};

    for (const cr of customList) {
      if (opts.signal?.aborted) {
        abortWithBundle(sm, "Cancelled by observer");
        return false;
      }
      const outPath = path.join(paths.artifactsDir, cr.outputFile);
      const prev = sm.state.customRoleStates[cr.id];
      if (prev?.status === "done" && fs.existsSync(outPath)) {
        continue; // Resume checkpoint hit
      }
      const anchor = slotAnchorStage[slot];
      const now = new Date().toISOString();
      const startMs = Date.now();
      sm.state.customRoleStates[cr.id] = {
        status: "running",
        attempts: (prev?.attempts ?? 0) + 1,
        startedAt: now,
      };
      sm.persist();
      logStep(`[slot:${slot}/${cr.name}] starting (${cr.outputFile})...`);
      sm.emit({
        type: "stage_started",
        stage: anchor,
        role: cr.id,
        summary: `特邀专家「${cr.name}（${cr.title}）」介入插槽 ${slot}，产出 ${cr.outputFile}`,
        data: { customRoleId: cr.id, slot, outputFile: cr.outputFile },
      });

      const preDirty =
        cr.readOnlyCode && fs.existsSync(path.join(paths.workspaceDir, ".git"))
          ? new Set(verifyQaDidNotMutateAppCode(paths.workspaceDir))
          : new Set<string>();

      const isOutReady = () =>
        fs.existsSync(outPath) &&
        fs.statSync(outPath).size > 20 &&
        fs.statSync(outPath).mtimeMs >= startMs - 1000;

      const crHooks = {
        signal: opts.signal,
        onSessionId: (sessionId: string) => {
          if (sm.state.customRoleStates?.[cr.id]) {
            sm.state.customRoleStates[cr.id].sessionId = sessionId;
            sm.persist();
          }
          sm.emit({
            type: "agent_output",
            stage: anchor,
            role: cr.id,
            summary: `Session ID: ${sessionId}（终端接入: opencode -s ${sessionId}）`,
            data: { stream: "stderr", sessionId, customRoleId: cr.id },
          });
        },
        onLine: (stream: "stdout" | "stderr", line: string) => {
          const text = stripAnsi(line).trim();
          if (!text) return;
          sm.emit({
            type: "agent_output",
            stage: anchor,
            role: cr.id,
            summary: text.slice(0, 260),
            data: { stream, customRoleId: cr.id },
          });
        },
      };

      const res = await executeWithRetry(
        executor,
        { stage: anchor, contract, paths, repoRoot: opts.repoRoot, customRole: cr },
        crHooks,
        sm,
        cr.id,
        1,
        isOutReady,
      );
      sm.addSpentBudget(res.costUsd);

      if (cr.readOnlyCode && fs.existsSync(path.join(paths.workspaceDir, ".git"))) {
        const mutations = verifyQaDidNotMutateAppCode(paths.workspaceDir).filter((f) => !preDirty.has(f));
        if (mutations.length > 0) {
          const errMsg = `Specialist ${cr.name} boundary violation: modified app source files: ${mutations.join(", ")}`;
          sm.state.customRoleStates[cr.id].status = "failed";
          sm.state.customRoleStates[cr.id].lastError = errMsg;
          sm.persist();
          sm.emit({ type: "stage_failed", stage: anchor, role: cr.id, summary: errMsg });
          abortWithBundle(sm, errMsg);
          return false;
        }
      }

      const okClean = !opts.signal?.aborted && fs.existsSync(outPath) && fs.statSync(outPath).size > 20;
      if (!res.ok && !okClean) {
        const errMsg = `Specialist ${cr.name} failed: ${tailError(res.stderr, res.stdout)}`;
        sm.state.customRoleStates[cr.id].status = "failed";
        sm.state.customRoleStates[cr.id].lastError = errMsg;
        sm.persist();
        sm.emit({ type: "stage_failed", stage: anchor, role: cr.id, summary: errMsg });
        abortWithBundle(sm, errMsg);
        return false;
      }

      sm.state.customRoleStates[cr.id].status = "done";
      sm.state.customRoleStates[cr.id].artifactPath = outPath;
      sm.state.customRoleStates[cr.id].finishedAt = new Date().toISOString();
      sm.persist();
      logStep(`[slot:${slot}/${cr.name}] DONE (${(res.durationMs / 1000).toFixed(1)}s)`);
      sm.emit({
        type: "stage_completed",
        stage: anchor,
        role: cr.id,
        summary: `专家「${cr.name}（${cr.title}）」已完成并落盘 ${cr.outputFile}`,
        data: { customRoleId: cr.id, slot, artifactPaths: [outPath] },
      });
    }
    return true;
  };

  // Stage 1-3: Upstream contract convergence (spec -> ui -> arch)
  const upstreamStages: Array<{ stage: StageId; expectedFiles: string[] }> = [
    {
      stage: "spec",
      expectedFiles: [
        path.join(paths.artifactsDir, "spec.md"),
        path.join(paths.artifactsDir, "ac.json"),
      ],
    },
    {
      stage: "ui",
      expectedFiles: [
        path.join(paths.artifactsDir, "design-tokens.json"),
        path.join(paths.artifactsDir, "ui-spec.md"),
        path.join(paths.artifactsDir, "prototype.html"),
      ],
    },
    {
      stage: "arch",
      expectedFiles: [path.join(paths.artifactsDir, "arch.md")],
    },
  ];

  const makeHooks = (stage: StageId, role: ReturnType<typeof describeStageRole>) => ({
    signal: opts.signal,
    onSessionId: (sessionId: string) => {
      sm.setStageSessionId(stage, sessionId);
      sm.emit({
        type: "agent_output",
        stage,
        role,
        summary: `Session ID: ${sessionId}（终端接入: opencode -s ${sessionId}）`,
        data: { stream: "stderr", sessionId },
      });
    },
    onLine: (stream: "stdout" | "stderr", line: string) => {
      const text = stripAnsi(line).trim();
      if (!text) return;
      sm.emit({
        type: "agent_output",
        stage,
        role,
        summary: text.slice(0, 260),
        data: { stream },
      });
    },
  });

  if (!(await runCustomSlot("before_spec"))) {
    return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
  }

  for (const { stage, expectedFiles } of upstreamStages) {
    if (stage === "ui") {
      if (!(await runCustomSlot("before_ui"))) {
        return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
    }
    if (!isStageEnabled(stage)) {
      logStep(`[${stage}/handy] skipped by Handy team plan`);
      continue;
    }
    if (opts.signal?.aborted) {
      abortWithBundle(sm, "Cancelled by observer");
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }
    const breaker = sm.checkCircuitBreaker();
    if (breaker) {
      abortWithBundle(sm, breaker);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    // Legacy completed UI stages without prototype.html still resume cleanly
    const legacyUiDone =
      stage === "ui" &&
      sm.state.stages.ui.status === "done" &&
      fs.existsSync(path.join(paths.artifactsDir, "design-tokens.json")) &&
      fs.existsSync(path.join(paths.artifactsDir, "ui-spec.md"));
    const allExist = expectedFiles.every((f) => fs.existsSync(f));
    if ((sm.state.stages[stage].status === "done" && allExist) || legacyUiDone) {
      // If UI approval gate is enabled and user has not approved yet, pause before arch/implement
      if (stage === "ui" && contract.autonomyPolicy.requireUiApproval && !sm.state.uiApproved) {
        logStep(`[ui/handy] waiting for user approval on interactive prototype.html`);
        sm.setStatus("waiting_user");
        sm.emit({
          type: "ui_review_ready",
          stage: "ui",
          role: "ui",
          summary: "小彩已产出可交互原型图 prototype.html，等待你体验拍板后再启动阿构与阿铁开发",
          data: { prototypePath: "artifacts/prototype.html" },
        });
        return { status: "waiting_user", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
      continue; // Resume checkpoint hit
    }

    const role = describeStageRole(stage);
    logStep(`[${stage}/${role}] starting...`);
    sm.startStage(stage, role, `Executing stage ${stage}`);
    const checkFilesReady = () =>
      expectedFiles.every((f) => fs.existsSync(f) && fs.statSync(f).size > 20);
    const execRes = await executeWithRetry(
      executor,
      { stage, contract, paths, repoRoot: opts.repoRoot },
      makeHooks(stage, role),
      sm,
      role,
      2,
      checkFilesReady,
    );
    saveStageLog(paths.artifactsDir, stage, sm.state.stages[stage].attempts, execRes.stdout, execRes.stderr);
    sm.addSpentBudget(execRes.costUsd);

    const missing = expectedFiles.filter((f) => !fs.existsSync(f));
    const allFilesWrittenCleanly =
      missing.length === 0 &&
      checkFilesReady() &&
      !opts.signal?.aborted;
    if ((!execRes.ok && !allFilesWrittenCleanly) || missing.length > 0) {
      const errMsg = !execRes.ok
        ? `Executor failed at ${stage}: ${tailError(execRes.stderr, execRes.stdout)}`
        : `Stage ${stage} missing required artifacts: ${missing.join(", ")}`;
      logStep(`[${stage}/${role}] FAILED: ${errMsg}`);
      sm.failStage(stage, role, errMsg);
      abortWithBundle(sm, errMsg);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    if (stage === "ui") {
      ingestUiAutoDecisions(sm);
    }
    logStep(`[${stage}/${role}] DONE (${(execRes.durationMs / 1000).toFixed(1)}s)`);
    sm.completeStage(stage, role, expectedFiles, `Stage ${stage} completed`);

    if (stage === "ui" && contract.autonomyPolicy.requireUiApproval && !sm.state.uiApproved) {
      logStep(`[ui/handy] waiting for user approval on interactive prototype.html`);
      sm.setStatus("waiting_user");
      sm.emit({
        type: "ui_review_ready",
        stage: "ui",
        role: "ui",
        summary: "小彩已产出可交互原型图 prototype.html，等待你体验拍板后再启动阿构与阿铁开发",
        data: { prototypePath: "artifacts/prototype.html" },
      });
      return { status: "waiting_user", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }
  }

  // Stage 4-7: Implement -> Gate 1 -> Arch CR -> Independent QA (with bounded fix loops)
  let latestGate: GateReport | undefined;
  let latestCr: CrReport | undefined;
  let latestQa: QaReport | undefined;
  const docsDir = path.join(opts.repoRoot, ".docs");

  const tryBuildReport = (
    label: string,
    fn: () => { htmlPath: string; reportCode: string } | null,
    key: "implPlanUrl" | "crReportUrl" | "qaReportUrl",
  ) => {
    try {
      const built = fn();
      if (!built) return;
      const url = `/docs/${path.basename(built.htmlPath)}`;
      sm.state.reports = { ...(sm.state.reports || {}), [key]: url, hubUrl: "/docs/report-hub.html" };
      sm.persist();
      sm.emit({
        type: "report_generated",
        role: "handy",
        summary: `已生成离线${label}：${path.basename(built.htmlPath)}`,
        data: { key, url, reportCode: built.reportCode },
      });
    } catch (err) {
      logStep(`[report-hub] ${label} 生成跳过: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  let hallucinationNote: string | undefined;
  while (isStageEnabled("implement")) {
    if (opts.signal?.aborted) {
      abortWithBundle(sm, "Cancelled by observer", latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }
    const breaker = sm.checkCircuitBreaker();
    if (breaker) {
      abortWithBundle(sm, breaker, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    // Implement (or fix round)
    const wsOpts = { workspaceMode: contract.workspaceMode, baseBranch: contract.baseBranch };
    if (contract.executor !== "mock" && sm.state.stages.implement.status === "done") {
      const errors = validateImplementationOutput(opts.templateDir, paths.workspaceDir, paths.artifactsDir, wsOpts);
      if (errors.length) {
        stopPreview(contract.taskId);
        sm.failStage("implement", "eng", `实现检查点缺少有效产出：${errors.join("；")}`);
        hallucinationNote = `恢复检查点时发现：${errors.join("；")}。必须实际改写目标业务代码并落盘合法的 impl-plan.json，然后才能进入 Gate 1。`;
      }
    }
    const needImplement =
      sm.state.stages.implement.status !== "done" ||
      (latestGate && !latestGate.passed) ||
      (latestCr && !latestCr.passed) ||
      (latestQa && !latestQa.passed);

    if (needImplement) {
      const implSummary =
        latestQa && !latestQa.passed
          ? `Fixing QA defects (round ${sm.state.qaFixRound})`
          : latestCr && !latestCr.passed
            ? `Fixing Architect CR P0 findings (round ${sm.state.crFixRound ?? 0})`
            : latestGate && !latestGate.passed
              ? `Fixing Gate 1 failures (round ${sm.state.gateFixRound})`
              : "Implementing full-stack application in isolated workspace";
      logStep(`[implement/eng] ${implSummary}...`);
      sm.startStage("implement", "eng", implSummary);
      const engRes = await executeWithRetry(
        executor,
        {
          stage: "implement",
          contract,
          paths,
          repoRoot: opts.repoRoot,
          gateFeedback: latestGate,
          implementNote: hallucinationNote,
          crFeedback: latestCr,
          qaFeedback: latestQa,
        },
        makeHooks("implement", "eng"),
        sm,
        "eng",
      );
      saveStageLog(
        paths.artifactsDir,
        "implement",
        sm.state.stages.implement.attempts,
        engRes.stdout,
        engRes.stderr,
      );
      sm.addSpentBudget(engRes.costUsd);

      const implPlanPath = path.join(paths.artifactsDir, "impl-plan.json");
      const misplacedImplPlanPath = path.join(paths.workspaceDir, "artifacts", "impl-plan.json");
      if (!fs.existsSync(implPlanPath) && fs.existsSync(misplacedImplPlanPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(misplacedImplPlanPath, "utf8"));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            fs.writeFileSync(implPlanPath, JSON.stringify(parsed, null, 2) + "\n", "utf8");
            fs.rmSync(misplacedImplPlanPath, { force: true });
            const wsArtDir = path.join(paths.workspaceDir, "artifacts");
            if (fs.existsSync(wsArtDir) && fs.readdirSync(wsArtDir).length === 0) {
              fs.rmdirSync(wsArtDir);
            }
            logStep(`[implement/eng] salvaged misplaced workspace/artifacts/impl-plan.json into artifacts/impl-plan.json`);
          }
        } catch {
          // Leave invalid JSON for validateImplementationOutput to reject cleanly
        }
      }
      const implementationErrors = contract.executor === "mock" ? []
        : validateImplementationOutput(opts.templateDir, paths.workspaceDir, paths.artifactsDir, wsOpts);
      const implFinishedCleanly =
        !opts.signal?.aborted &&
        implementationErrors.length === 0 &&
        fs.existsSync(implPlanPath) &&
        fs.statSync(implPlanPath).size > 50 &&
        engRes.stdout.trim().length > 40;

      if (!engRes.ok && !implFinishedCleanly) {
        const errMsg = `Engineering execution failed: ${tailError(engRes.stderr, engRes.stdout)}`;
        logStep(`[implement/eng] FAILED: ${errMsg}`);
        sm.failStage("implement", "eng", errMsg);
        abortWithBundle(sm, errMsg, latestGate, latestQa);
        return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
      if (!engRes.ok && implFinishedCleanly) {
        logStep(`[implement/eng] opencode teardown exited non-zero after clean impl-plan.json output; handing over to Gate 1`);
      }

      // A successful process exit still needs real implementation evidence on disk.
      if (implementationErrors.length > 0) {
        const warn = implementationErrors.join("；");
        if (hallucinationNote) {
          const errMsg = `Engineering implementation evidence is still invalid after correction: ${warn}`;
          logStep(`[implement/eng] FAILED: ${errMsg}`);
          sm.failStage("implement", "eng", errMsg);
          abortWithBundle(sm, errMsg, latestGate, latestQa);
          return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
        }
        logStep(`[implement/eng] HALLUCINATED COMPLETION: executor claimed done but ${warn}; forcing one corrective pass`);
        sm.failStage("implement", "eng", `实现产出校验失败，打回重写：${warn}`);
        if (contract.executor === "opencode" && contract.autoSwitchModel === true) {
          const prevModel = resolveRoleCurrentModel(sm, "eng");
          const pool = resolveFallbackPool(sm, prevModel);
          const attempted = new Set<string>(prevModel ? [prevModel.toLowerCase(), prevModel.replace(/#[^#]+$/, "").toLowerCase()] : []);
          const nextModel = pickNextFallbackModel(prevModel, attempted, pool);
          if (nextModel) {
            applyRoleModelSwitch(sm, "implement", "eng", prevModel, nextModel, `实现产出未通过校验（${warn.slice(0, 80)}），切换备选模型重写`);
          }
        }
        hallucinationNote = `你上一轮的落盘产出未通过引擎校验：${warn}。必须实际用 Write/Edit 改写业务首页，并将实现方案写入绝对路径 ${implPlanPath}（合法 JSON 对象），禁止只输出完成总结。`;
        continue;
      }

      const commitMsg =
        sm.state.qaFixRound > 0
          ? `fix: address QA defects (round ${sm.state.qaFixRound})`
          : sm.state.gateFixRound > 0
            ? `fix: resolve Gate 1 failures (round ${sm.state.gateFixRound})`
            : `feat: implement ${contract.title}`;
      const commitHash = commitWorkspaceChanges(paths.workspaceDir, commitMsg);
      if (fs.existsSync(implPlanPath)) {
        try {
          const plan = JSON.parse(fs.readFileSync(implPlanPath, "utf8"));
          plan.commitHash = commitHash;
          fs.writeFileSync(implPlanPath, JSON.stringify(plan, null, 2) + "\n", "utf8");
        } catch { /* Invalid output is rejected above for real executors. */ }
      }
      sm.state.lastCommitHash = commitHash;
      sm.state.codeMetrics = measureWorkspaceCodeMetrics(paths.workspaceDir, wsOpts);
      logStep(
        `[implement/eng] DONE (${(engRes.durationMs / 1000).toFixed(1)}s) commit=${commitHash} (${sm.state.codeMetrics.fileCount} files / ${sm.state.codeMetrics.totalLines} LOC)`,
      );
      sm.completeStage(
        "implement",
        "eng",
        [paths.workspaceDir],
        `Committed ${commitHash} (${sm.state.codeMetrics.fileCount} files · ${sm.state.codeMetrics.totalLines} 行)`,
      );
    }

    // Gate 1: Deterministic Runtime Gate (zero hallucination)
    // Stop any previous preview server cleanly before `next build` rewrites .next/
    stopPreview(contract.taskId);
    logStep(`[gate1/handy] running deterministic checks on commit ${sm.state.lastCommitHash}...`);
    sm.startStage("gate1", "handy", `Running deterministic Gate 1 on commit ${sm.state.lastCommitHash}`);
    const gateReportPath = path.join(paths.artifactsDir, "gate1-report.json");
    latestGate = await runDeterministicGate({
      workspaceDir: paths.workspaceDir,
      screenshotDir: paths.screenshotsDir,
      reportOutPath: gateReportPath,
      commandTimeoutMs: contract.limits.maxCommandTimeoutSec * 1000,
      gatePreset: contract.gatePreset,
      gateCommands: contract.gateCommands,
      onCheckStart: (name) => {
        sm.emit({
          type: "gate_check",
          stage: "gate1",
          role: "handy",
          summary: `Running ${name}...`,
          data: { name, status: "running" },
        });
      },
      onCheckDone: (check) => {
        sm.emit({
          type: "gate_check",
          stage: "gate1",
          role: "handy",
          summary: `${check.name}: ${check.summary}`,
          data: { name: check.name, status: check.passed ? "pass" : "fail", durationMs: check.durationMs },
        });
      },
    });
    logStep(
      `[gate1/handy] ${latestGate.passed ? "PASS" : "FAIL"} (${(latestGate.durationMs / 1000).toFixed(1)}s, screenshots=${latestGate.screenshots.length})`,
    );
    sm.emit({
      type: "gate_result",
      stage: "gate1",
      role: "handy",
      summary: latestGate.passed
        ? `Gate 1 PASSED on ${latestGate.commitHash}`
        : `Gate 1 FAILED on ${latestGate.commitHash}`,
      data: { passed: latestGate.passed, commitHash: latestGate.commitHash },
    });

    // Early Live Preview: as soon as build + healthcheck pass, launch a real Preview URL
    // immediately so the user can inspect and catch issues while CR / QA / E2E fixes run!
    const buildPassed = Boolean(latestGate.checks.find((c) => c.name === "build")?.passed);
    const healthPassed = Boolean(latestGate.checks.find((c) => c.name === "preview_health")?.passed);
    if (latestGate.passed && buildPassed && healthPassed) {
      try {
        const pv = await startPreview(contract.taskId, paths.workspaceDir, latestGate.commitHash);
        if (pv.running && pv.url) {
          sm.state.previewUrl = pv.url;
          sm.persist();
          logStep(`[preview/handy] early live preview ready at ${pv.url}`);
          sm.emit({
            type: "preview_ready",
            stage: "gate1",
            role: "handy",
            summary: `当前代码预览已就绪：${pv.url}（运行验证已通过，验收测试待完成）`,
            data: {
              url: pv.url,
              port: pv.port,
              commitHash: latestGate.commitHash,
              gatePassed: latestGate.passed,
            },
          });
        }
      } catch (err) {
        logStep(`[preview/handy] early preview start skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (!latestGate.passed) {
      sm.failStage("gate1", "handy", "Deterministic Gate 1 failed");
      sm.state.gateFixRound += 1;
      sm.setStatus("gate_failed");
      const postGateBreaker = sm.checkCircuitBreaker();
      if (postGateBreaker) {
        abortWithBundle(sm, postGateBreaker, latestGate, latestQa);
        return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
      continue; // Loop back to 阿铁 with exact Gate 1 logs
    }

    sm.completeStage("gate1", "handy", [gateReportPath, ...latestGate.screenshots], "Gate 1 PASSED");

    // Compile 阿铁技术实现方案 (PLAN) via report-hub if impl-plan.json was emitted
    tryBuildReport("阿铁技术实现方案（PLAN）", () => exportImplPlanReport(sm, docsDir), "implPlanUrl");

    if (!(await runCustomSlot("after_gate1"))) {
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    // Stage 5.5: Architect Code Review (阿构只读审查阿铁代码 -> CR Report via report-hub)
    if (isStageEnabled("cr")) {
    const crReportPath = path.join(paths.artifactsDir, "cr-report.json");
    const preCrDirty = new Set(verifyQaDidNotMutateAppCode(paths.workspaceDir));
    if (!sm.state.codeMetrics) {
      sm.state.codeMetrics = measureWorkspaceCodeMetrics(paths.workspaceDir, wsOpts);
      sm.persist();
    }
    const crStartMs = Date.now();
    const isCrReady = () =>
      fs.existsSync(crReportPath) &&
      fs.statSync(crReportPath).size > 30 &&
      fs.statSync(crReportPath).mtimeMs >= crStartMs - 1000;
    logStep(`[cr/arch] starting read-only Architect Code Review on ${latestGate.commitHash}...`);
    sm.startStage("cr", "arch", `Architect Code Review on ${latestGate.commitHash}`);
    const crRes = await executeWithRetry(
      executor,
      {
        stage: "cr",
        contract,
        paths,
        repoRoot: opts.repoRoot,
        gateFeedback: latestGate,
        codeMetrics: sm.state.codeMetrics,
      },
      makeHooks("cr", "arch"),
      sm,
      "arch",
      2,
      isCrReady,
    );
    saveStageLog(
      paths.artifactsDir,
      "cr",
      sm.state.stages.cr.attempts,
      crRes.stdout,
      crRes.stderr,
    );
    sm.addSpentBudget(crRes.costUsd);

    const crMutations = verifyQaDidNotMutateAppCode(paths.workspaceDir).filter(
      (f) => !preCrDirty.has(f),
    );
    if (crMutations.length > 0) {
      const errMsg = `CR boundary violation: architect modified app source files: ${crMutations.join(", ")}`;
      sm.failStage("cr", "arch", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    const crReady = !opts.signal?.aborted && isCrReady();
    if (!fs.existsSync(crReportPath)) {
      // Some models print the CR JSON to stdout instead of writing the file; salvage it deterministically
      const salvaged = extractJsonObject(crRes.stdout);
      if (
        salvaged &&
        salvaged.passed !== undefined &&
        typeof salvaged.whatChanged === "string" &&
        typeof salvaged.acceptable === "string" &&
        typeof salvaged.summary === "string"
      ) {
        fs.writeFileSync(crReportPath, JSON.stringify(salvaged, null, 2) + "\n", "utf8");
        logStep(`[cr/arch] cr-report.json missing on disk; salvaged CR JSON from stdout`);
      }
    }
    if ((!crRes.ok && !crReady) || !fs.existsSync(crReportPath)) {
      const errMsg = !crRes.ok
        ? `CR execution failed: ${tailError(crRes.stderr, crRes.stdout)}`
        : `Architect CR did not emit required report: ${crReportPath}`;
      logStep(`[cr/arch] FAILED: ${errMsg}`);
      sm.failStage("cr", "arch", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    try {
      const rawCr = fs
        .readFileSync(crReportPath, "utf8")
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
      latestCr = JSON.parse(rawCr) as CrReport;
    } catch (parseErr) {
      const errMsg = `Malformed CR report JSON at ${crReportPath}: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`;
      sm.failStage("cr", "arch", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    const p0CrCount = (latestCr.findings || []).filter((f) => f.sev === "P0").length;
    logStep(`[cr/arch] ${latestCr.passed ? "PASS" : `REJECTED (${p0CrCount} P0)`} (${(crRes.durationMs / 1000).toFixed(1)}s)`);
    sm.emit({
      type: "cr_result",
      stage: "cr",
      role: "arch",
      summary: latestCr.passed
        ? `阿构 CR 通过（${latestCr.findings?.length ?? 0} 条建议，0 P0）`
        : `阿构 CR 打回（${p0CrCount} 个 P0 阻塞缺陷）`,
      data: { passed: latestCr.passed, findingCount: latestCr.findings?.length ?? 0, p0Count: p0CrCount },
    });
    tryBuildReport("阿构代码评审报告（CR）", () => exportCrReport(sm, docsDir), "crReportUrl");

    if (!latestCr.passed) {
      sm.failStage("cr", "arch", `Architect CR rejected with ${p0CrCount} P0 findings`);
      sm.state.crFixRound = (sm.state.crFixRound ?? 0) + 1;
      sm.setStatus("gate_failed");
      const postCrBreaker = sm.checkCircuitBreaker();
      if (postCrBreaker) {
        abortWithBundle(sm, postCrBreaker, latestGate, latestQa);
        return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
      continue; // Loop back to 阿铁 to fix P0 CR findings
    }

    sm.completeStage("cr", "arch", [crReportPath], `CR PASSED on ${latestGate.commitHash}`);
    } else {
      logStep(`[cr/handy] skipped by Handy team plan`);
    }

    if (!isStageEnabled("qa")) {
      logStep(`[qa/handy] skipped by Handy team plan`);
      break;
    }

    // Snapshot any pre-existing dirty files before QA so QA is only blamed for files IT mutates
    const preQaDirty = new Set(verifyQaDidNotMutateAppCode(paths.workspaceDir));

    // Stage 6: Independent Black-Box QA (brand-new isolated context)
    const qaRound = sm.state.qaFixRound + 1;
    const qaReportPath = path.join(paths.artifactsDir, `qa-report-round-${qaRound}.json`);
    const qaStartMs = Date.now();
    const isQaReady = () =>
      fs.existsSync(qaReportPath) &&
      fs.statSync(qaReportPath).size > 30 &&
      fs.statSync(qaReportPath).mtimeMs >= qaStartMs - 1000;
    logStep(`[qa/qa] starting independent black-box verification round ${qaRound}...`);
    sm.startStage("qa", "qa", `Running independent QA round ${qaRound} on ${latestGate.commitHash}`);
    const qaRes = await executeWithRetry(
      executor,
      {
        stage: "qa",
        contract,
        paths,
        repoRoot: opts.repoRoot,
        gateFeedback: latestGate,
        qaRound,
      },
      makeHooks("qa", "qa"),
      sm,
      "qa",
      2,
      isQaReady,
    );
    saveStageLog(
      paths.artifactsDir,
      "qa",
      sm.state.stages.qa.attempts,
      qaRes.stdout,
      qaRes.stderr,
    );
    sm.addSpentBudget(qaRes.costUsd);

    // Hard boundary check: QA MUST NOT modify application source code
    const illegalMutations = verifyQaDidNotMutateAppCode(paths.workspaceDir).filter(
      (f) => !preQaDirty.has(f),
    );
    if (illegalMutations.length > 0) {
      const errMsg = `QA boundary violation: modified app source files: ${illegalMutations.join(", ")}`;
      sm.failStage("qa", "qa", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    const qaReady = !opts.signal?.aborted && isQaReady();
    if ((!qaRes.ok && !qaReady) || !fs.existsSync(qaReportPath)) {
      const errMsg = !qaRes.ok
        ? `QA execution failed: ${tailError(qaRes.stderr, qaRes.stdout)}`
        : `QA did not emit required report: ${qaReportPath}`;
      logStep(`[qa/qa] FAILED: ${errMsg}`);
      sm.failStage("qa", "qa", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }

    try {
      const rawQa = fs
        .readFileSync(qaReportPath, "utf8")
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
      latestQa = JSON.parse(rawQa) as QaReport;
    } catch (parseErr) {
      const errMsg = `Malformed QA report JSON at ${qaReportPath}: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`;
      logStep(`[qa/qa] FAILED: ${errMsg}`);
      sm.failStage("qa", "qa", errMsg);
      abortWithBundle(sm, errMsg, latestGate, latestQa);
      return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
    }
    logStep(
      `[qa/qa] ${latestQa.passed ? "PASS" : `REJECTED (${latestQa.defects?.length ?? 0} defects)`} (${(qaRes.durationMs / 1000).toFixed(1)}s)`,
    );
    sm.emit({
      type: "qa_result",
      stage: "qa",
      role: "qa",
      summary: latestQa.passed
        ? `QA PASSED (round ${qaRound})`
        : `QA REJECTED (round ${qaRound}, ${latestQa.defects.length} defects)`,
      data: { passed: latestQa.passed, round: qaRound, defectCount: latestQa.defects.length },
    });

    if (!latestQa.passed) {
      sm.failStage("qa", "qa", `QA rejected with ${latestQa.defects.length} defects`);
      sm.state.qaFixRound += 1;
      sm.setStatus("qa_rejected");
      const postQaBreaker = sm.checkCircuitBreaker();
      if (postQaBreaker) {
        abortWithBundle(sm, postQaBreaker, latestGate, latestQa);
        return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
      }
      continue; // Bounded fix loop back to 阿铁
    }

    sm.completeStage("qa", "qa", [qaReportPath], `QA PASSED on ${latestGate.commitHash}`);
    tryBuildReport("小核 QA 检测报告", () => exportQaReport(sm, docsDir), "qaReportUrl");
    break;
  }

  if (!(await runCustomSlot("after_qa"))) {
    return { status: "aborted", deliveryMdPath: path.join(paths.bundleDir, "DELIVERY.md") };
  }

  // Stage 7: Delivery Bundle assembly + full report-hub index refresh
  sm.startStage("deliver", "handy", "Assembling wake-up Delivery Bundle & Report Hub");
  const { bundleJsonPath, deliveryMdPath } = writeDeliveryBundle(
    sm,
    "delivered",
    latestGate,
    latestQa,
  );
  try {
    exportAllTaskReports(sm, docsDir);
  } catch (err) {
    logStep(`[report-hub] final hub refresh skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
  sm.completeStage("deliver", "handy", [bundleJsonPath, deliveryMdPath], "Delivery Bundle ready");
  sm.setStatus("delivered");
  sm.emit({
    type: "task_delivered",
    role: "handy",
    summary: `Task delivered at commit ${sm.state.lastCommitHash}`,
    data: { bundleJsonPath, deliveryMdPath },
  });

  return { status: "delivered", deliveryMdPath };
}
