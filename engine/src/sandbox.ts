import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { WorkspaceMode } from "./types.ts";
import { resolveGatePlan, type ResolvedGatePlan } from "./gate-presets.ts";

const EXCLUDED_NAMES = new Set([
  "node_modules",
  ".next",
  "test-results",
  "playwright-report",
  ".git",
  "dev.db",
  "dev.db-journal",
  ".env",
]);

function gitExec(cwd: string, args: string[], timeout = 15_000) {
  return spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 10 * 1024 * 1024,
  });
}

function gitHeadShort(cwd: string): string {
  const res = gitExec(cwd, ["rev-parse", "--short", "HEAD"]);
  return res.status === 0 && res.stdout.trim() ? res.stdout.trim() : "unknown";
}

export function assertSafeGitRef(ref: string, label = "git ref"): string {
  const clean = String(ref || "").trim();
  if (
    !clean ||
    clean.startsWith("-") ||
    /[\s\\~^:?*\[\x00-\x1f\x7f]/.test(clean) ||
    clean.includes("..") ||
    clean.includes("@{")
  ) {
    throw new Error(`Invalid ${label}: "${clean}"`);
  }
  if (clean !== "HEAD") {
    const chk = spawnSync("git", ["check-ref-format", "--allow-onelevel", clean], {
      encoding: "utf8",
      timeout: 3_000,
    });
    if (chk.status !== 0) {
      throw new Error(`Invalid ${label}: "${clean}"`);
    }
  }
  return clean;
}

function copyTemplateRecursive(src: string, dst: string): void {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDED_NAMES.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyTemplateRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function isDockerDaemonReady(): boolean {
  const res = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
    encoding: "utf8",
    timeout: 5000,
  });
  return res.status === 0;
}

export function ensureIsolatedArtifactsRoot(artifactsDir: string): void {
  const absDir = path.resolve(artifactsDir);
  fs.mkdirSync(absDir, { recursive: true });
  // Prevent coding agents (like OpenCode) from climbing up into the parent HANDY engine .git repo
  if (!fs.existsSync(path.join(absDir, ".git"))) {
    spawnSync("git", ["init", "-q", "-b", "main"], { cwd: absDir, encoding: "utf8" });
  }
}

/**
 * Prepares an isolated task workspace by copying the golden template,
 * installing dependencies via pnpm's fast local store (so Prisma generation
 * stays isolated per task), and initializing a dedicated Git repo.
 */
export function prepareTaskWorkspace(templateDir: string, workspaceDir: string): string {
  const absTemplate = path.resolve(templateDir);
  const absWorkspace = path.resolve(workspaceDir);

  if (!fs.existsSync(path.join(absTemplate, "package.json"))) {
    throw new Error(`Golden template not found at ${absTemplate}`);
  }

  if (!fs.existsSync(path.join(absWorkspace, "package.json"))) {
    copyTemplateRecursive(absTemplate, absWorkspace);
    const envExample = path.join(absWorkspace, ".env.example");
    const envFile = path.join(absWorkspace, ".env");
    if (fs.existsSync(envExample) && !fs.existsSync(envFile)) {
      fs.copyFileSync(envExample, envFile);
    }
  }

  if (!fs.existsSync(path.join(absWorkspace, "node_modules"))) {
    const install = spawnSync("pnpm", ["install", "--prefer-offline", "--no-frozen-lockfile"], {
      cwd: absWorkspace,
      encoding: "utf8",
      timeout: 180_000,
    });
    if (install.status !== 0) {
      throw new Error(
        `Failed to install workspace deps:\n${install.stdout || ""}\n${install.stderr || ""}`,
      );
    }
  }

  if (!fs.existsSync(path.join(absWorkspace, ".git"))) {
    const initSteps: string[][] = [
      ["init", "-b", "main"],
      ["config", "user.name", "HANDY Bot"],
      ["config", "user.email", "handy-bot@local"],
      ["add", "-A"],
      ["commit", "-q", "-m", "chore: bootstrap workspace from golden-nextjs"],
    ];
    for (const args of initSteps) {
      const r = gitExec(absWorkspace, args);
      if (r.status !== 0) {
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
      }
    }
  }

  return gitHeadShort(absWorkspace);
}

export interface LocalGitRepoInfo {
  valid: boolean;
  error?: string;
  inputPath: string;
  topLevel?: string;
  currentBranch?: string;
  branches?: string[];
  headShort?: string;
  clean?: boolean;
  gatePlan?: ResolvedGatePlan;
}

export function inspectLocalGitRepo(repoPath: string): LocalGitRepoInfo {
  const inputPath = String(repoPath || "").trim();
  if (!inputPath) {
    return { valid: false, inputPath, error: "请输入本地 Git 仓库的绝对路径" };
  }
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    return { valid: false, inputPath, error: `目录不存在：${resolved}` };
  }
  const top = gitExec(resolved, ["rev-parse", "--show-toplevel"], 5_000);
  if (top.status !== 0 || !top.stdout.trim()) {
    return { valid: false, inputPath, error: `该目录不是有效的 Git 仓库：${resolved}` };
  }
  const topLevel = top.stdout.trim();
  const curBranchRes = gitExec(topLevel, ["rev-parse", "--abbrev-ref", "HEAD"], 5_000);
  const currentBranch = curBranchRes.status === 0 ? curBranchRes.stdout.trim() : "HEAD";
  const headRes = gitExec(topLevel, ["rev-parse", "--short", "HEAD"], 5_000);
  if (headRes.status !== 0 || !headRes.stdout.trim()) {
    return { valid: false, inputPath, topLevel, error: "该 Git 仓库尚未有任何 Commit，请先提交至少一次基线代码" };
  }
  const branchesRes = gitExec(topLevel, ["for-each-ref", "--format=%(refname:short)", "refs/heads"], 5_000);
  const branches =
    branchesRes.status === 0
      ? branchesRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : currentBranch !== "HEAD"
        ? [currentBranch]
        : [];
  const statusRes = gitExec(topLevel, ["status", "--porcelain"], 5_000);
  const clean = statusRes.status === 0 ? statusRes.stdout.trim().length === 0 : false;
  const gatePlan = resolveGatePlan(topLevel, "auto");

  return {
    valid: true,
    inputPath,
    topLevel,
    currentBranch,
    branches,
    headShort: headRes.stdout.trim(),
    clean,
    gatePlan,
  };
}

/**
 * Prepares an isolated git worktree on a dedicated feature branch (`handy/<taskId>`).
 * Never mutates the source repository's working tree or base branch.
 */
export function prepareGitWorktreeWorkspace(options: {
  sourceRepoPath: string;
  workspaceDir: string;
  baseBranch?: string;
  branchName: string;
}): { commitHash: string; baseBranch: string; branchName: string; topLevel: string } {
  const info = inspectLocalGitRepo(options.sourceRepoPath);
  if (!info.valid || !info.topLevel) {
    throw new Error(info.error || `Invalid git repository: ${options.sourceRepoPath}`);
  }
  const topLevel = info.topLevel;
  const absWorkspace = path.resolve(options.workspaceDir);
  const baseBranch = assertSafeGitRef((options.baseBranch || "").trim() || info.currentBranch || "HEAD", "baseBranch");
  const branchName = assertSafeGitRef(options.branchName.replace(/[^a-zA-Z0-9._/-]/g, "-"), "branchName");

  // Reuse existing valid worktree on resume/retry
  if (fs.existsSync(path.join(absWorkspace, ".git"))) {
    const existingHead = gitHeadShort(absWorkspace);
    const cur = gitExec(absWorkspace, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (existingHead !== "unknown") {
      return {
        commitHash: existingHead,
        baseBranch,
        branchName: cur.status === 0 && cur.stdout.trim() ? cur.stdout.trim() : branchName,
        topLevel,
      };
    }
  }

  fs.mkdirSync(path.dirname(absWorkspace), { recursive: true });
  if (fs.existsSync(absWorkspace)) {
    fs.rmSync(absWorkspace, { recursive: true, force: true });
  }

  // Check if branchName already exists in source repo; if so, suffix cleanly
  let targetBranch = branchName;
  if (gitExec(topLevel, ["show-ref", "--verify", "--quiet", `refs/heads/${targetBranch}`]).status === 0) {
    targetBranch = `${branchName}-${Date.now().toString(36).slice(-4)}`;
  }

  const add = gitExec(topLevel, ["worktree", "add", "-b", targetBranch, absWorkspace, baseBranch], 60_000);
  if (add.status !== 0) {
    throw new Error(`git worktree add failed: ${add.stderr || add.stdout}`);
  }

  // Ensure git author identity exists inside worktree so commits succeed on fresh setups
  if (!gitExec(absWorkspace, ["config", "user.name"]).stdout.trim()) {
    gitExec(absWorkspace, ["config", "user.name", "HANDY Bot"]);
  }
  if (!gitExec(absWorkspace, ["config", "user.email"]).stdout.trim()) {
    gitExec(absWorkspace, ["config", "user.email", "handy-bot@local"]);
  }

  return {
    commitHash: gitHeadShort(absWorkspace),
    baseBranch,
    branchName: targetBranch,
    topLevel,
  };
}

export function removeGitWorktreeIfPresent(sourceRepoPath: string | undefined, workspaceDir: string): void {
  if (!sourceRepoPath) return;
  const absSource = path.resolve(sourceRepoPath);
  const absWorkspace = path.resolve(workspaceDir);
  if (!fs.existsSync(absSource)) return;
  gitExec(absSource, ["worktree", "remove", "--force", absWorkspace]);
  gitExec(absSource, ["worktree", "prune"], 10_000);
}

export function commitWorkspaceChanges(workspaceDir: string, message: string): string {
  const status = gitExec(workspaceDir, ["status", "--porcelain"]);
  if (status.status === 0 && status.stdout.trim().length > 0) {
    gitExec(workspaceDir, ["add", "-A"]);
    gitExec(workspaceDir, ["commit", "-m", message]);
  }
  return gitHeadShort(workspaceDir);
}

/**
 * Deterministically finds core files that are still byte-identical to the golden template.
 * Guards against an executor claiming completion while never writing the page (zero-hallucination check).
 */
export function findUntouchedTemplateFiles(templateDir: string, workspaceDir: string): string[] {
  const coreFiles = ["src/app/page.tsx"];
  const untouched: string[] = [];
  for (const rel of coreFiles) {
    const tplPath = path.join(templateDir, rel);
    const wsPath = path.join(workspaceDir, rel);
    if (!fs.existsSync(tplPath) || !fs.existsSync(wsPath)) continue;
    if (fs.readFileSync(tplPath, "utf8") === fs.readFileSync(wsPath, "utf8")) untouched.push(rel);
  }
  return untouched;
}

/** Checks on-disk implementation evidence before Gate 1 or a manual preview. */
export function validateImplementationOutput(
  templateDir: string,
  workspaceDir: string,
  artifactsDir: string,
  options?: { workspaceMode?: WorkspaceMode; baseBranch?: string },
): string[] {
  const errors: string[] = [];
  if (options?.workspaceMode === "git_worktree") {
    const baseRef = options.baseBranch ? assertSafeGitRef(options.baseBranch, "baseBranch") : "HEAD~1";
    const diff = gitExec(workspaceDir, ["diff", "--name-only", `${baseRef}...HEAD`]);
    const status = gitExec(workspaceDir, ["status", "--porcelain"]);
    const committedChanges = diff.status === 0 ? diff.stdout.split(/\r?\n/).filter(Boolean) : [];
    const workingChanges = status.status === 0 ? status.stdout.split(/\r?\n/).filter(Boolean) : [];
    if (committedChanges.length === 0 && workingChanges.length === 0) {
      errors.push("worktree 中尚未检测到任何相对基线分支的代码改动");
    }
  } else {
    const pagePath = path.join(workspaceDir, "src/app/page.tsx");
    if (!fs.existsSync(pagePath)) {
      errors.push("workspace/src/app/page.tsx 缺失");
    } else {
      const source = fs.readFileSync(pagePath, "utf8");
      if (
        findUntouchedTemplateFiles(templateDir, workspaceDir).length > 0 ||
        source.includes("HANDY M0 · Golden Baseline") ||
        source.includes("HANDY 黄金全栈脚手架就绪")
      ) {
        errors.push("workspace/src/app/page.tsx 仍是黄金脚手架占位页");
      }
    }
  }

  const planPath = path.join(artifactsDir, "impl-plan.json");
  if (!fs.existsSync(planPath)) {
    errors.push("artifacts/impl-plan.json 未落盘");
  } else {
    try {
      const plan: unknown = JSON.parse(fs.readFileSync(planPath, "utf8"));
      if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
        errors.push("artifacts/impl-plan.json 必须是 JSON 对象");
      }
    } catch {
      errors.push("artifacts/impl-plan.json 不是合法 JSON");
    }
  }
  return errors;
}

/**
 * Verifies that QA did NOT modify any application source files under src/ or prisma/.
 */
export function verifyQaDidNotMutateAppCode(workspaceDir: string): string[] {
  const status = gitExec(workspaceDir, ["status", "--porcelain", "--", "src", "prisma", "package.json"]);
  if (status.status !== 0) return [];
  return status.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Deterministically measures actual business source file count and total LOC in workspace
 * (prisma/schema.prisma + src/** excluding pre-installed template UI primitives).
 */
export function measureWorkspaceCodeMetrics(
  workspaceDir: string,
  options?: { workspaceMode?: WorkspaceMode; baseBranch?: string },
): {
  fileCount: number;
  totalLines: number;
  files: Array<{ path: string; lines: number }>;
} {
  const files: Array<{ path: string; lines: number }> = [];
  const countLines = (absPath: string, relPath: string) => {
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) return;
    const text = fs.readFileSync(absPath, "utf8");
    const lines = text ? text.split(/\r?\n/).length : 0;
    files.push({ path: relPath, lines });
  };

  if (options?.workspaceMode === "git_worktree") {
    const baseRef = options.baseBranch ? assertSafeGitRef(options.baseBranch, "baseBranch") : "HEAD~1";
    const diff = gitExec(workspaceDir, ["diff", "--name-only", `${baseRef}...HEAD`]);
    const relList =
      diff.status === 0
        ? Array.from(new Set(diff.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)))
        : [];
    for (const rel of relList) {
      countLines(path.join(workspaceDir, rel), rel);
    }
    files.sort((a, b) => b.lines - a.lines);
    return {
      fileCount: files.length,
      totalLines: files.reduce((sum, f) => sum + f.lines, 0),
      files,
    };
  }

  countLines(path.join(workspaceDir, "prisma", "schema.prisma"), "prisma/schema.prisma");

  const srcRoot = path.join(workspaceDir, "src");
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(workspaceDir, full).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (rel === "src/components/ui") continue;
        walk(full);
      } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
        countLines(full, rel);
      }
    }
  };
  walk(srcRoot);
  files.sort((a, b) => b.lines - a.lines);

  return {
    fileCount: files.length,
    totalLines: files.reduce((sum, f) => sum + f.lines, 0),
    files,
  };
}
