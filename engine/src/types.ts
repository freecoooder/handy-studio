export type TaskStatus =
  | "pending"
  | "running"
  | "gate_failed"
  | "qa_rejected"
  | "waiting_user"
  | "delivered"
  | "aborted";

export type StageId =
  | "spec"
  | "ui"
  | "arch"
  | "implement"
  | "gate1"
  | "cr"
  | "qa"
  | "deliver";

export type BuiltinRoleId = "handy" | "pm" | "ui" | "arch" | "eng" | "qa";
export type RoleId = BuiltinRoleId | (string & {});

export type RoleSlot = "before_spec" | "before_ui" | "after_gate1" | "after_qa";

export interface CustomRoleDef {
  id: string;
  name: string;
  title: string;
  avatar: string;
  hue?: number;
  slot: RoleSlot;
  outputFile: string;
  readOnlyCode: boolean;
  duty: string[];
  notDuty: string[];
  skills: string[];
  model?: string;
  skillPrompt?: string;
  createdAt?: string;
}

export interface CustomRoleRunState {
  status: "pending" | "running" | "done" | "failed";
  attempts: number;
  artifactPath?: string;
  sessionId?: string;
  startedAt?: string;
  finishedAt?: string;
  lastError?: string;
}

export type ExecutorKind = "opencode" | "claude" | "codex" | "mock";
export type SandboxMode = "local" | "docker";
export type WorkspaceMode = "template" | "git_worktree";
export type GatePresetKind = "auto" | "golden-nextjs" | "node" | "python" | "go" | "rust" | "custom";

export interface GateCommandSpec {
  name: string;
  command: string;
}

export interface ClarificationQA {
  question: string;
  answer: string;
}

export interface TaskLimits {
  maxQaFixRounds: number;
  maxGateFixRounds: number;
  maxCrFixRounds?: number;
  maxWallClockMinutes: number;
  maxCommandTimeoutSec: number;
  maxTokenBudgetUsd: number;
}

export interface TaskContract {
  taskId: string;
  title: string;
  goal: string;
  stack: string;
  createdAt: string;
  clarifications: ClarificationQA[];
  autonomyPolicy: {
    reversibleDecisions: "auto_proceed_with_log";
    irreversibleActions: string[];
    requireUiApproval?: boolean;
  };
  limits: TaskLimits;
  mockAllowed: string[];
  executor: ExecutorKind;
  model?: string;
  roleModels?: Partial<Record<RoleId, string>>;
  autoSwitchModel?: boolean;
  fallbackModels?: string[];
  sandboxMode: SandboxMode;
  workspaceMode?: WorkspaceMode;
  sourceRepoPath?: string;
  baseBranch?: string;
  worktreeBranch?: string;
  gatePreset?: GatePresetKind;
  gateCommands?: GateCommandSpec[];
  enabledStages?: StageId[];
  teamProfile?: string;
  teamRationale?: string;
  customRoles?: CustomRoleDef[];
}

export interface AcItem {
  id: string;
  title: string;
  given: string;
  when: string;
  then: string;
  priority: "P0" | "P1" | "P2";
  testability: "e2e" | "api" | "not_run_external";
}

export interface AutoDecision {
  id: string;
  stage: StageId;
  role: RoleId;
  topic: string;
  chosen: string;
  alternatives: string[];
  rationale: string;
  reversible: boolean;
  timestamp: string;
}

export interface GateCheckResult {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  summary: string;
  logSnippet?: string;
}

export interface GateReport {
  timestamp: string;
  workspaceDir: string;
  commitHash: string;
  gitDirty: boolean;
  passed: boolean;
  durationMs: number;
  previewPort?: number;
  checks: GateCheckResult[];
  screenshots: string[];
}

export interface QaDefect {
  id: string;
  severity: "P0" | "P1" | "P2";
  summary: string;
  reproSteps: string;
  screenshot?: string;
}

export interface QaAcResult {
  acId: string;
  status: "pass" | "fail" | "not_run";
  evidence: string[];
  note: string;
}

export interface ImplPlanReport {
  timestamp?: string;
  commitHash?: string;
  summary: string;
  design: {
    architecture: string;
    files: Array<{ path: string; role: string; approxLines?: number }>;
    tradeoffs?: Array<{ topic: string; decision: string; rationale: string }>;
  };
  selfTest: {
    commands: Array<{ name: string; command: string; result: string; note?: string }>;
    coverageSummary: string;
  };
  deployment: {
    envVars: Array<{ name: string; required?: boolean; example?: string; note?: string }>;
    steps: Array<{ title: string; command?: string; detail: string }>;
    healthCheck: string;
    rollback: string;
  };
}

export interface CrFinding {
  id: string;
  sev: "P0" | "P1" | "P2" | "P3";
  title: string;
  loc?: string;
  text: string;
  fix?: string;
}

export interface CrReport {
  timestamp: string;
  commitHash: string;
  passed: boolean;
  whatChanged: string;
  directionReasonable: string;
  acceptable: string;
  summary: string;
  findings: CrFinding[];
  metrics?: { fileCount?: number; totalLines?: number };
  checks?: Array<{ text: string; status: "done" | "todo" | "bad" }>;
}

export interface CodeMetrics {
  fileCount: number;
  totalLines: number;
  files: Array<{ path: string; lines: number }>;
}

export interface GeneratedReportLinks {
  implPlanUrl?: string;
  crReportUrl?: string;
  qaReportUrl?: string;
  deliveryUrl?: string;
  hubUrl?: string;
}

export interface QaReport {
  timestamp: string;
  commitHash: string;
  round: number;
  passed: boolean;
  acResults: QaAcResult[];
  defects: QaDefect[];
  visualReviewSummary: string;
}

export interface StageCheckpoint {
  status: "pending" | "running" | "done" | "failed" | "skipped";
  attempts: number;
  startedAt?: string;
  finishedAt?: string;
  artifactPaths: string[];
  lastError?: string;
  sessionId?: string;
}

export interface TaskState {
  taskId: string;
  status: TaskStatus;
  currentStage: StageId | null;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  gateFixRound: number;
  crFixRound?: number;
  qaFixRound: number;
  spentBudgetUsd: number;
  lastCommitHash?: string;
  uiApproved?: boolean;
  previewUrl?: string;
  codeMetrics?: CodeMetrics;
  reports?: GeneratedReportLinks;
  abortReason?: string;
  archived?: boolean;
  archivedAt?: string;
  stages: Record<StageId, StageCheckpoint>;
  customRoleStates?: Record<string, CustomRoleRunState>;
  autoDecisions: AutoDecision[];
}

export interface EventRecord {
  ts: string;
  taskId: string;
  type:
    | "task_started"
    | "stage_started"
    | "stage_completed"
    | "stage_failed"
    | "agent_output"
    | "gate_check"
    | "gate_result"
    | "cr_result"
    | "qa_result"
    | "report_generated"
    | "preview_ready"
    | "auto_decision"
    | "ui_review_ready"
    | "circuit_breaker"
    | "task_delivered"
    | "task_aborted";
  stage?: StageId;
  role?: RoleId;
  summary: string;
  data?: Record<string, unknown>;
}

export interface DeliveryBundle {
  taskId: string;
  title: string;
  status: "delivered" | "aborted";
  generatedAt: string;
  commitHash: string;
  workspacePath: string;
  previewStartCommand: string;
  gateReportPath: string;
  qaReportPath?: string;
  acMatrix: QaAcResult[];
  autoDecisions: AutoDecision[];
  screenshots: string[];
  abortReason?: string;
}
