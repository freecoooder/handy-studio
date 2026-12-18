import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type DiffScope = "auto" | "working" | "commit";

export interface DiffCommitSummary {
  hash: string;
  shortHash: string;
  subject: string;
  committedAt: string;
}

export interface DiffFileEntry {
  path: string;
  status: "A" | "M" | "D" | "R" | "??";
  additions: number;
  deletions: number;
  binary?: boolean;
  omitted?: boolean;
  omitReason?: string;
  patch: string;
}

export interface WorkspaceDiffResult {
  available: boolean;
  reason?: string;
  activeScope: "working" | "commit";
  hasWorkingChanges: boolean;
  hasCommitChanges: boolean;
  headCommit?: DiffCommitSummary;
  selectedCommit?: DiffCommitSummary;
  commits: DiffCommitSummary[];
  stats: { files: number; additions: number; deletions: number };
  files: DiffFileEntry[];
  truncated?: boolean;
}

const MAX_FILE_PATCH_BYTES = 36_000;
const MAX_TOTAL_PATCH_BYTES = 220_000;
const MAX_UNTRACKED_PREVIEW_BYTES = 16_000;

const NOISY_FILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lockb",
]);

function isNoisyPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/");
  const base = path.posix.basename(norm);
  if (NOISY_FILES.has(base)) return true;
  if (
    norm.startsWith("node_modules/") ||
    norm.includes("/node_modules/") ||
    norm.startsWith(".next/") ||
    norm.includes("/.next/") ||
    /\.(tsbuildinfo|db|db-journal|sqlite|sqlite3|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|eot|pdf|zip)$/i.test(norm)
  ) {
    return true;
  }
  return false;
}

function redactPatch(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi, "$1<redacted>")
    .replace(/((?:api[_-]?key|authorization|password|secret|token)\s*[:=]\s*["']?)[^\s,;'"`]+/gi, "$1<redacted>");
}

function runGit(workspaceDir: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: workspaceDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function listRecentCommits(workspaceDir: string, limit = 8): DiffCommitSummary[] {
  const raw = runGit(workspaceDir, [
    "log",
    `-${limit}`,
    "--format=%H%x1f%h%x1f%s%x1f%cI",
  ]);
  if (!raw) return [];
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [hash = "", shortHash = "", subject = "", committedAt = ""] = line.split("\x1f");
      return { hash, shortHash, subject, committedAt };
    })
    .filter((c) => Boolean(c.hash));
}

function parseUnifiedDiff(rawDiff: string, statusHints: Map<string, DiffFileEntry["status"]>): {
  files: DiffFileEntry[];
  truncated: boolean;
} {
  const files: DiffFileEntry[] = [];
  if (!rawDiff.trim()) return { files, truncated: false };

  const chunks = rawDiff.split(/^diff --git /m).filter((c) => c.trim().length > 0);
  let totalBytes = 0;
  let truncated = false;

  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    const header = lines[0] || "";
    const match = header.match(/^a\/(.+?)\s+b\/(.+)$/);
    const filePath = match ? match[2] : header.trim();
    const isBinary = lines.some((l) => l.startsWith("Binary files ") || l.startsWith("GIT binary patch"));
    const isNew = lines.some((l) => l.startsWith("new file mode "));
    const isDel = lines.some((l) => l.startsWith("deleted file mode "));
    const isRen = lines.some((l) => l.startsWith("rename from "));
    const status: DiffFileEntry["status"] =
      statusHints.get(filePath) || (isNew ? "A" : isDel ? "D" : isRen ? "R" : "M");

    let additions = 0;
    let deletions = 0;
    for (const l of lines) {
      if (l.startsWith("+") && !l.startsWith("+++ ")) additions += 1;
      else if (l.startsWith("-") && !l.startsWith("--- ")) deletions += 1;
    }

    if (isBinary || isNoisyPath(filePath)) {
      files.push({
        path: filePath,
        status,
        additions,
        deletions,
        binary: isBinary,
        omitted: true,
        omitReason: isBinary ? "二进制文件，已省略正文" : "锁文件或构建产物，已省略正文",
        patch: "",
      });
      continue;
    }

    const bodyStart = lines.findIndex((l) => l.startsWith("@@"));
    const bodyText = bodyStart >= 0 ? lines.slice(bodyStart).join("\n") : lines.slice(1).join("\n");
    const safePatch = redactPatch(bodyText);
    const bytes = Buffer.byteLength(safePatch, "utf8");

    if (totalBytes >= MAX_TOTAL_PATCH_BYTES) {
      truncated = true;
      files.push({
        path: filePath,
        status,
        additions,
        deletions,
        omitted: true,
        omitReason: "本轮总变更内容较大，已截断剩余正文",
        patch: "",
      });
      continue;
    }

    let finalPatch = safePatch;
    let omitted = false;
    let omitReason: string | undefined;
    if (bytes > MAX_FILE_PATCH_BYTES) {
      finalPatch = safePatch.slice(0, MAX_FILE_PATCH_BYTES) + "\n... (单文件 diff 已截断)";
      omitted = true;
      omitReason = "单文件改动较长，已截断显示";
      truncated = true;
    }
    totalBytes += Buffer.byteLength(finalPatch, "utf8");
    files.push({
      path: filePath,
      status,
      additions,
      deletions,
      ...(omitted ? { omitted, omitReason } : {}),
      patch: finalPatch,
    });
  }

  return { files, truncated };
}

function buildUntrackedEntries(workspaceDir: string, untrackedPaths: string[]): DiffFileEntry[] {
  const entries: DiffFileEntry[] = [];
  for (const rel of untrackedPaths) {
    if (isNoisyPath(rel)) {
      entries.push({
        path: rel,
        status: "??",
        additions: 0,
        deletions: 0,
        omitted: true,
        omitReason: "二进制、锁文件或构建产物，已省略正文",
        patch: "",
      });
      continue;
    }
    const abs = path.join(workspaceDir, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    try {
      const buf = fs.readFileSync(abs);
      if (buf.subarray(0, 1024).includes(0)) {
        entries.push({
          path: rel,
          status: "??",
          additions: 0,
          deletions: 0,
          binary: true,
          omitted: true,
          omitReason: "二进制文件，已省略正文",
          patch: "",
        });
        continue;
      }
      const rawText = buf.toString("utf8");
      const clipped = rawText.length > MAX_UNTRACKED_PREVIEW_BYTES
        ? rawText.slice(0, MAX_UNTRACKED_PREVIEW_BYTES) + "\n... (新文件内容较长，已截断)"
        : rawText;
      const lines = redactPatch(clipped).split("\n");
      const patch = `@@ -0,0 +1,${lines.length} @@ (未提交新文件)\n` + lines.map((l) => `+${l}`).join("\n");
      entries.push({
        path: rel,
        status: "??",
        additions: rawText.split("\n").length,
        deletions: 0,
        patch,
      });
    } catch {
      entries.push({
        path: rel,
        status: "??",
        additions: 0,
        deletions: 0,
        omitted: true,
        omitReason: "无法读取文件内容",
        patch: "",
      });
    }
  }
  return entries;
}

export function getWorkspaceDiff(
  workspaceDir: string,
  options: { scope?: DiffScope; commit?: string } = {},
): WorkspaceDiffResult {
  const empty = (reason: string): WorkspaceDiffResult => ({
    available: false,
    reason,
    activeScope: "commit",
    hasWorkingChanges: false,
    hasCommitChanges: false,
    commits: [],
    stats: { files: 0, additions: 0, deletions: 0 },
    files: [],
  });

  if (!workspaceDir || !fs.existsSync(workspaceDir)) {
    return empty("当前任务尚未初始化代码工作区");
  }
  const inside = runGit(workspaceDir, ["rev-parse", "--is-inside-work-tree"]);
  if (inside?.trim() !== "true") {
    return empty("代码工作区尚未创建 Git 版本记录");
  }

  const commits = listRecentCommits(workspaceDir, 8);
  const headCommit = commits[0];

  const statusOut = runGit(workspaceDir, ["status", "--porcelain"]) || "";
  const statusLines = statusOut.split("\n").filter((l) => l.trim().length > 0);
  const workingStatusHints = new Map<string, DiffFileEntry["status"]>();
  const untrackedPaths: string[] = [];

  for (const line of statusLines) {
    const code = line.slice(0, 2);
    const filePart = line.slice(3).trim();
    const cleanPath = filePart.includes(" -> ") ? filePart.split(" -> ").pop()!.trim() : filePart;
    if (code === "??") {
      untrackedPaths.push(cleanPath);
    } else if (code.includes("A")) {
      workingStatusHints.set(cleanPath, "A");
    } else if (code.includes("D")) {
      workingStatusHints.set(cleanPath, "D");
    } else if (code.includes("R")) {
      workingStatusHints.set(cleanPath, "R");
    } else {
      workingStatusHints.set(cleanPath, "M");
    }
  }

  const hasWorkingChanges = statusLines.length > 0;
  const hasCommitChanges = commits.length > 0;

  const requestedScope = options.scope || "auto";
  const safeCommitArg =
    options.commit && /^[0-9a-f]{4,40}$/i.test(options.commit.trim()) ? options.commit.trim() : "";

  const activeScope: "working" | "commit" =
    safeCommitArg
      ? "commit"
      : requestedScope === "working"
        ? "working"
        : requestedScope === "commit"
          ? "commit"
          : hasWorkingChanges
            ? "working"
            : "commit";

  let files: DiffFileEntry[] = [];
  let truncated = false;
  let selectedCommit: DiffCommitSummary | undefined = headCommit;

  if (activeScope === "working") {
    const diffArgs = headCommit
      ? ["diff", "--no-color", "--unified=3", "HEAD"]
      : ["diff", "--no-color", "--unified=3"];
    const rawDiff = runGit(workspaceDir, diffArgs) || "";
    const parsed = parseUnifiedDiff(rawDiff, workingStatusHints);
    const untracked = buildUntrackedEntries(workspaceDir, untrackedPaths);
    files = [...parsed.files, ...untracked];
    truncated = parsed.truncated;
  } else if (hasCommitChanges) {
    const targetRef = safeCommitArg || headCommit.hash;
    selectedCommit = commits.find((c) => c.hash.startsWith(targetRef)) || headCommit;
    const rawDiff =
      runGit(workspaceDir, ["show", "--no-color", "--unified=3", "--format=", "--root", targetRef]) || "";
    const parsed = parseUnifiedDiff(rawDiff, new Map());
    files = parsed.files;
    truncated = parsed.truncated;
  }

  const stats = files.reduce(
    (acc, f) => ({
      files: acc.files + 1,
      additions: acc.additions + f.additions,
      deletions: acc.deletions + f.deletions,
    }),
    { files: 0, additions: 0, deletions: 0 },
  );

  return {
    available: true,
    activeScope,
    hasWorkingChanges,
    hasCommitChanges,
    headCommit,
    selectedCommit,
    commits,
    stats,
    files,
    ...(truncated ? { truncated: true } : {}),
  };
}
