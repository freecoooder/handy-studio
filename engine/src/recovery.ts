import fs from "node:fs";
import type { TaskStateMachine } from "./state-machine.ts";
import type { ExecutorKind, RoleId, StageId } from "./types.ts";

/** A user-requested retry opens a new fix round while preserving upstream work and cost history. */
export function prepareTaskRetry(sm: TaskStateMachine, options: { executor?: ExecutorKind; model?: string } = {}) {
  const state = sm.state;
  if (state.status === "delivered") throw new Error("已交付任务请使用局部返工");
  if (/Token budget limit exceeded/i.test(state.abortReason || "")) throw new Error("任务预算已用完，请调整预算后再继续");
  const order: StageId[] = ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"];
  const failed = order.find((s) => state.stages[s].status === "failed");
  const source = state.currentStage || failed || order.find((s) => state.stages[s].status === "pending") || "implement";
  const start: StageId = ["gate1", "cr", "qa"].includes(source) ? "implement" : source;
  for (const s of order.slice(order.indexOf(start))) {
    const cp = state.stages[s];
    if (cp.status === "skipped") continue;
    cp.status = "pending";
    cp.lastError = undefined;
    cp.startedAt = undefined;
    cp.finishedAt = undefined;
  }
  state.gateFixRound = 0;
  state.crFixRound = 0;
  state.qaFixRound = 0;
  state.currentStage = null;
  state.previewUrl = undefined;
  const role: Record<StageId, RoleId> = { spec: "pm", ui: "ui", arch: "arch", implement: "eng", gate1: "eng", cr: "eng", qa: "eng", deliver: "handy" };
  if (options.executor) sm.contract.executor = options.executor;
  if (options.model !== undefined) {
    sm.contract.model = options.model || undefined;
    sm.contract.roleModels = { ...sm.contract.roleModels, [role[start]]: options.model || undefined };
  }
  fs.writeFileSync(sm.paths.contractFile, JSON.stringify(sm.contract, null, 2) + "\n", "utf8");
  sm.resetActiveWindow();
  sm.emit({ type: "auto_decision", stage: start, role: "handy", summary: `用户主动开启新一轮${options.model ? "换模型" : ""}重试，保留 ${order.slice(0, order.indexOf(start)).join(" / ") || "已有"} 产出与费用记录`,
    data: { manualRetry: true, restartStage: start, model: options.model } });
  return start;
}
