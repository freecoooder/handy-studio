import fs from "node:fs";
import path from "node:path";
import { eventBus } from "./event-bus.ts";
import type {
  AutoDecision,
  EventRecord,
  StageId,
  TaskContract,
  TaskState,
  TaskStatus,
} from "./types.ts";

export const ALL_STAGES: StageId[] = [
  "spec",
  "ui",
  "arch",
  "implement",
  "gate1",
  "cr",
  "qa",
  "deliver",
];

export interface RunPaths {
  root: string;
  contractFile: string;
  stateFile: string;
  eventsFile: string;
  artifactsDir: string;
  screenshotsDir: string;
  bundleDir: string;
  workspaceDir: string;
}

export function getRunPaths(runsRoot: string, taskId: string): RunPaths {
  const root = path.join(runsRoot, taskId);
  const artifactsDir = path.join(root, "artifacts");
  return {
    root,
    contractFile: path.join(root, "contract.json"),
    stateFile: path.join(root, "state.json"),
    eventsFile: path.join(root, "events.jsonl"),
    artifactsDir,
    screenshotsDir: path.join(artifactsDir, "screenshots"),
    bundleDir: path.join(root, "bundle"),
    workspaceDir: path.join(root, "workspace"),
  };
}

export class TaskStateMachine {
  readonly paths: RunPaths;
  readonly contract: TaskContract;
  state: TaskState;

  constructor(paths: RunPaths, contract: TaskContract, state: TaskState) {
    this.paths = paths;
    this.contract = contract;
    this.state = state;
  }

  static create(runsRoot: string, contract: TaskContract): TaskStateMachine {
    const paths = getRunPaths(runsRoot, contract.taskId);
    fs.mkdirSync(paths.artifactsDir, { recursive: true });
    fs.mkdirSync(paths.screenshotsDir, { recursive: true });
    fs.mkdirSync(paths.bundleDir, { recursive: true });

    const now = new Date().toISOString();
    const emptyStage = (): TaskState["stages"][StageId] => ({
      status: "pending",
      attempts: 0,
      artifactPaths: [],
    });
    const stages: TaskState["stages"] = {
      spec: emptyStage(),
      ui: emptyStage(),
      arch: emptyStage(),
      implement: emptyStage(),
      gate1: emptyStage(),
      cr: emptyStage(),
      qa: emptyStage(),
      deliver: emptyStage(),
    };

    const state: TaskState = {
      taskId: contract.taskId,
      status: "pending",
      currentStage: null,
      createdAt: now,
      updatedAt: now,
      gateFixRound: 0,
      crFixRound: 0,
      qaFixRound: 0,
      spentBudgetUsd: 0,
      stages,
      autoDecisions: [],
    };

    fs.writeFileSync(paths.contractFile, JSON.stringify(contract, null, 2) + "\n", "utf8");
    const sm = new TaskStateMachine(paths, contract, state);
    sm.persist();
    return sm;
  }

  static load(runsRoot: string, taskId: string): TaskStateMachine {
    const paths = getRunPaths(runsRoot, taskId);
    if (!fs.existsSync(paths.contractFile) || !fs.existsSync(paths.stateFile)) {
      throw new Error(`Task "${taskId}" not found under ${runsRoot}`);
    }
    const contract = JSON.parse(fs.readFileSync(paths.contractFile, "utf8")) as TaskContract;
    const state = JSON.parse(fs.readFileSync(paths.stateFile, "utf8")) as TaskState;
    // Backward compatibility for tasks created before the CR stage existed
    if (!state.stages.cr) {
      state.stages.cr = {
        status: state.status === "delivered" ? "done" : "pending",
        attempts: 0,
        artifactPaths: [],
      };
    }
    if (typeof state.crFixRound !== "number") {
      state.crFixRound = 0;
    }
    return new TaskStateMachine(paths, contract, state);
  }

  persist(): void {
    this.state.updatedAt = new Date().toISOString();
    fs.writeFileSync(this.paths.stateFile, JSON.stringify(this.state, null, 2) + "\n", "utf8");
    eventBus.publishState(this.state);
  }

  emit(event: Omit<EventRecord, "ts" | "taskId">): void {
    const full: EventRecord = {
      ts: new Date().toISOString(),
      taskId: this.contract.taskId,
      ...event,
    };
    fs.appendFileSync(this.paths.eventsFile, JSON.stringify(full) + "\n", "utf8");
    eventBus.publishEvent(full);
  }

  setStatus(status: TaskStatus, abortReason?: string): void {
    this.state.status = status;
    if (status === "running" && !this.state.startedAt) {
      this.state.startedAt = new Date().toISOString();
    }
    if (status === "delivered" || status === "aborted") {
      this.state.finishedAt = new Date().toISOString();
    }
    this.state.abortReason = abortReason;
    this.persist();
  }

  /**
   * Resets the active wall-clock budget window when a user explicitly resumes a paused/aborted task.
   */
  resetActiveWindow(): void {
    this.state.startedAt = new Date().toISOString();
    this.state.finishedAt = undefined;
    this.state.abortReason = undefined;
    if (
      this.state.status === "aborted" ||
      this.state.status === "gate_failed" ||
      this.state.status === "qa_rejected" ||
      this.state.status === "waiting_user"
    ) {
      this.state.status = "running";
    }
    this.persist();
  }

  startStage(stage: StageId, role: EventRecord["role"], summary: string): void {
    const cp = this.state.stages[stage];
    cp.status = "running";
    cp.attempts += 1;
    cp.startedAt = new Date().toISOString();
    cp.lastError = undefined;
    this.state.currentStage = stage;
    this.state.status = "running";
    this.persist();
    this.emit({ type: "stage_started", stage, role, summary });
  }

  setStageSessionId(stage: StageId, sessionId: string): void {
    const cp = this.state.stages[stage];
    if (cp.sessionId === sessionId) return;
    cp.sessionId = sessionId;
    this.persist();
  }

  completeStage(
    stage: StageId,
    role: EventRecord["role"],
    artifactPaths: string[],
    summary: string,
  ): void {
    const cp = this.state.stages[stage];
    cp.status = "done";
    cp.finishedAt = new Date().toISOString();
    cp.artifactPaths = artifactPaths;
    this.persist();
    this.emit({
      type: "stage_completed",
      stage,
      role,
      summary,
      data: { artifactPaths },
    });
  }

  failStage(stage: StageId, role: EventRecord["role"], errorMessage: string): void {
    const cp = this.state.stages[stage];
    cp.status = "failed";
    cp.finishedAt = new Date().toISOString();
    cp.lastError = errorMessage;
    this.persist();
    this.emit({
      type: "stage_failed",
      stage,
      role,
      summary: errorMessage,
    });
  }

  recordAutoDecision(decision: Omit<AutoDecision, "timestamp">): void {
    const full: AutoDecision = {
      ...decision,
      timestamp: new Date().toISOString(),
    };
    this.state.autoDecisions.push(full);
    this.persist();
    this.emit({
      type: "auto_decision",
      stage: decision.stage,
      role: decision.role,
      summary: `${decision.topic} -> ${decision.chosen}`,
      data: { decision: full },
    });
  }

  addSpentBudget(usd: number): void {
    if (usd > 0) {
      this.state.spentBudgetUsd = Number((this.state.spentBudgetUsd + usd).toFixed(4));
      this.persist();
    }
  }

  /**
   * Checks wall-clock, budget, and fix-loop circuit breakers.
   * Returns a human-readable abort reason if tripped, or null if healthy.
   */
  checkCircuitBreaker(): string | null {
    const { limits } = this.contract;
    if (this.state.startedAt) {
      const elapsedMin = (Date.now() - Date.parse(this.state.startedAt)) / 60_000;
      if (elapsedMin > limits.maxWallClockMinutes) {
        return `Wall-clock limit exceeded: ${elapsedMin.toFixed(1)}m > ${limits.maxWallClockMinutes}m`;
      }
    }
    if (this.state.spentBudgetUsd > limits.maxTokenBudgetUsd) {
      return `Token budget limit exceeded: $${this.state.spentBudgetUsd.toFixed(2)} > $${limits.maxTokenBudgetUsd}`;
    }
    if (this.state.gateFixRound > limits.maxGateFixRounds) {
      return `Gate 1 fix loop limit exceeded: ${this.state.gateFixRound} > ${limits.maxGateFixRounds} rounds`;
    }
    const maxCr = limits.maxCrFixRounds ?? 2;
    if ((this.state.crFixRound ?? 0) > maxCr) {
      return `Architect CR fix loop limit exceeded: ${this.state.crFixRound} > ${maxCr} rounds`;
    }
    if (this.state.qaFixRound > limits.maxQaFixRounds) {
      return `QA fix loop limit exceeded: ${this.state.qaFixRound} > ${limits.maxQaFixRounds} rounds`;
    }
    return null;
  }
}
