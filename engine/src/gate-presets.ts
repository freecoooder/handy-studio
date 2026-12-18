import fs from "node:fs";
import path from "node:path";
import type { GateCommandSpec, GatePresetKind } from "./types.ts";

export interface ResolvedGatePlan {
  preset: Exclude<GatePresetKind, "auto">;
  stackLabel: string;
  useGoldenNextjsPipeline: boolean;
  commands: GateCommandSpec[];
  configSource: "custom" | "repo_file" | "auto_detected";
}

interface RepoGateConfigFile {
  preset?: GatePresetKind;
  stackLabel?: string;
  commands?: GateCommandSpec[];
}

function readJsonSafe<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function detectNodePackageManager(workspaceDir: string): "pnpm" | "yarn" | "npm" {
  if (fs.existsSync(path.join(workspaceDir, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(workspaceDir, "yarn.lock"))) return "yarn";
  return "npm";
}

function pmRun(pm: "pnpm" | "yarn" | "npm", script: string): string {
  return pm === "yarn" ? `yarn ${script}` : `${pm} run ${script}`;
}

function isRealTestScript(script: string | undefined): boolean {
  if (!script) return false;
  return !/no test specified/i.test(script);
}

function buildNodeCommands(workspaceDir: string): GateCommandSpec[] {
  const pkg = readJsonSafe<{ scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(
    path.join(workspaceDir, "package.json"),
  );
  const scripts = pkg?.scripts || {};
  const pm = detectNodePackageManager(workspaceDir);
  const cmds: GateCommandSpec[] = [];

  if (scripts.typecheck) {
    cmds.push({ name: "typecheck", command: pmRun(pm, "typecheck") });
  } else if (fs.existsSync(path.join(workspaceDir, "tsconfig.json"))) {
    cmds.push({ name: "typecheck", command: pm === "npm" ? "npx tsc --noEmit" : `${pm} exec tsc --noEmit` });
  }
  if (scripts.lint) {
    cmds.push({ name: "lint", command: pmRun(pm, "lint") });
  }
  if (isRealTestScript(scripts.test)) {
    cmds.push({ name: "unit_test", command: pmRun(pm, "test") });
  }
  if (scripts.build) {
    cmds.push({ name: "build", command: pmRun(pm, "build") });
  }

  return cmds;
}

function isGoldenNextjsWorkspace(workspaceDir: string): boolean {
  const pkg = readJsonSafe<{ scripts?: Record<string, string>; dependencies?: Record<string, string> }>(
    path.join(workspaceDir, "package.json"),
  );
  if (!pkg) return false;
  const scripts = pkg.scripts || {};
  return Boolean(
    fs.existsSync(path.join(workspaceDir, "prisma", "schema.prisma")) &&
      pkg.dependencies?.next &&
      scripts["db:push"] &&
      scripts["test:e2e"],
  );
}

export function normalizeGateCommands(raw: unknown): GateCommandSpec[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<{ name?: unknown; command?: unknown }>)
    .map((c, idx) => ({
      name: String(c?.name || `check_${idx + 1}`).trim().replace(/\s+/g, "_"),
      command: String(c?.command || "").trim(),
    }))
    .filter((c) => c.command.length > 0);
}

/**
 * Resolves deterministic Gate 1 checks for any repository.
 * Precedence:
 *   1) Explicit contract `gateCommands` (when non-empty)
 *   2) Repo-local `.handy-gate.json` declaration
 *   3) Explicit contract `gatePreset` or auto-detection (golden-nextjs / node / python / go / rust)
 */
export function resolveGatePlan(
  workspaceDir: string,
  requestedPreset: GatePresetKind = "auto",
  customCommands?: GateCommandSpec[],
): ResolvedGatePlan {
  const absDir = path.resolve(workspaceDir);
  const sanitizedCustom = normalizeGateCommands(customCommands);

  if (sanitizedCustom.length > 0) {
    return {
      preset: "custom",
      stackLabel: "Custom Gate Commands",
      useGoldenNextjsPipeline: false,
      commands: sanitizedCustom,
      configSource: "custom",
    };
  }

  const repoCfg = readJsonSafe<RepoGateConfigFile>(path.join(absDir, ".handy-gate.json"));
  const fileCmds = normalizeGateCommands(repoCfg?.commands);
  if (fileCmds.length > 0) {
    return {
      preset: "custom",
      stackLabel: repoCfg?.stackLabel || ".handy-gate.json",
      useGoldenNextjsPipeline: false,
      commands: fileCmds,
      configSource: "repo_file",
    };
  }

  const effectivePreset: GatePresetKind =
    requestedPreset !== "auto" ? requestedPreset : repoCfg?.preset || "auto";

  if (effectivePreset === "golden-nextjs" || (effectivePreset === "auto" && isGoldenNextjsWorkspace(absDir))) {
    return {
      preset: "golden-nextjs",
      stackLabel: "Next.js + Prisma SQLite + Playwright",
      useGoldenNextjsPipeline: true,
      commands: [
        { name: "db_sync", command: "pnpm run db:generate && pnpm run db:push" },
        { name: "typecheck", command: "pnpm exec tsc --noEmit" },
        { name: "lint", command: "pnpm run lint" },
        { name: "unit_test", command: "pnpm run test" },
        { name: "build", command: "pnpm exec next build" },
        { name: "preview_health", command: "GET /api/health" },
        { name: "playwright_e2e", command: "pnpm run test:e2e" },
      ],
      configSource: "auto_detected",
    };
  }

  if (effectivePreset === "node" || (effectivePreset === "auto" && fs.existsSync(path.join(absDir, "package.json")))) {
    const cmds = buildNodeCommands(absDir);
    return {
      preset: "node",
      stackLabel: "Node.js / TypeScript",
      useGoldenNextjsPipeline: false,
      commands: cmds.length ? cmds : [{ name: "git_diff_check", command: "git diff --check" }],
      configSource: "auto_detected",
    };
  }

  if (
    effectivePreset === "python" ||
    (effectivePreset === "auto" &&
      (fs.existsSync(path.join(absDir, "pyproject.toml")) ||
        fs.existsSync(path.join(absDir, "pytest.ini")) ||
        fs.existsSync(path.join(absDir, "requirements.txt"))))
  ) {
    return {
      preset: "python",
      stackLabel: "Python",
      useGoldenNextjsPipeline: false,
      commands: [
        { name: "pytest", command: "pytest" },
      ],
      configSource: "auto_detected",
    };
  }

  if (effectivePreset === "go" || (effectivePreset === "auto" && fs.existsSync(path.join(absDir, "go.mod")))) {
    return {
      preset: "go",
      stackLabel: "Go",
      useGoldenNextjsPipeline: false,
      commands: [
        { name: "go_vet", command: "go vet ./..." },
        { name: "go_test", command: "go test ./..." },
      ],
      configSource: "auto_detected",
    };
  }

  if (effectivePreset === "rust" || (effectivePreset === "auto" && fs.existsSync(path.join(absDir, "Cargo.toml")))) {
    return {
      preset: "rust",
      stackLabel: "Rust",
      useGoldenNextjsPipeline: false,
      commands: [
        { name: "cargo_check", command: "cargo check" },
        { name: "cargo_test", command: "cargo test" },
      ],
      configSource: "auto_detected",
    };
  }

  return {
    preset: "custom",
    stackLabel: "Generic Git Repository",
    useGoldenNextjsPipeline: false,
    commands: [{ name: "git_diff_check", command: "git diff --check" }],
    configSource: "auto_detected",
  };
}
