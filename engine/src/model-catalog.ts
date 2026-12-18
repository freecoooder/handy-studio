import { execFileSync } from "node:child_process";

export type ModelFamily =
  | "grok"
  | "zai"
  | "claude"
  | "openai"
  | "kimi"
  | "deepseek"
  | "qwen"
  | "gemini"
  | "other";

export interface CatalogModelEntry {
  id: string;
  provider: string;
  group: string;
  name: string;
  family: ModelFamily;
}

export interface ModelCatalogSnapshot {
  source: "opencode_cli" | "fallback";
  refreshedAt: string;
  defaultModel: string;
  models: CatalogModelEntry[];
  providers: string[];
  allModels: CatalogModelEntry[];
  groups: Array<{ group: string; models: CatalogModelEntry[] }>;
  defaultFallbackPool: string[];
}

// Generic, provider-agnostic fallback suggestions shown only when `opencode` CLI is absent or offline.
const FALLBACK_MODEL_IDS = [
  "anthropic/claude-sonnet-4-5",
  "openai/gpt-5",
  "google/gemini-2.5-pro",
  "deepseek/deepseek-chat",
  "openrouter/anthropic/claude-sonnet-4.5",
  "ollama/qwen2.5-coder:32b",
];

// Preference order when building a diverse default fallback chain from live models.
// Matches generic model families across any provider (Anthropic, OpenAI, Google, DeepSeek, OpenRouter, Ollama, etc.).
const PREFERRED_FALLBACK_PATTERNS: RegExp[] = [
  /claude[-_ ]?(sonnet|opus)/i,
  /\bgpt[-_ ]?(5|6|4\.1)/i,
  /\bgemini[-_ ]?2\.5[-_ ]?pro/i,
  /\bdeepseek[-_ ]?(chat|reasoner|v\d)/i,
  /\bkimi[-_ ]?k\d/i,
  /\bglm[-_ ]?\d/i,
  /\bgrok[-_ ]?\d/i,
  /\bqwen[\d.]*-?coder/i,
];

const CACHE_TTL_MS = 60_000;
let cachedCatalog: { expiresAt: number; snapshot: ModelCatalogSnapshot } | null = null;

export function inferModelFamily(modelId: string): ModelFamily {
  const s = String(modelId || "").toLowerCase();
  if (s.includes("claude") || s.includes("anthropic")) return "claude";
  if (s.includes("gpt") || s.includes("openai") || s.includes("codex") || /\bo[134]\b/.test(s)) return "openai";
  if (s.includes("gemini") || s.includes("google")) return "gemini";
  if (s.includes("deepseek")) return "deepseek";
  if (s.includes("qwen")) return "qwen";
  if (s.includes("kimi") || s.includes("moonshot")) return "kimi";
  if (s.includes("glm") || s.includes("zcode") || s.includes("zai") || s.includes("zhipu")) return "zai";
  if (s.includes("grok") || s.includes("xai")) return "grok";
  return "other";
}

export function parseModelEntry(rawId: string): CatalogModelEntry | null {
  const id = rawId.trim();
  if (!id || !id.includes("/") || /\s/.test(id)) return null;
  const parts = id.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const provider = parts[0];
  const group = parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0];
  const name = parts[parts.length - 1];
  return {
    id,
    provider,
    group,
    name,
    family: inferModelFamily(id),
  };
}

export function parseOpencodeModelsOutput(stdout: string): CatalogModelEntry[] {
  const seen = new Set<string>();
  const entries: CatalogModelEntry[] = [];
  for (const rawLine of String(stdout || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("ERROR") || line.startsWith("USAGE") || line.startsWith("DESCRIPTION")) continue;
    const parsed = parseModelEntry(line);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    entries.push(parsed);
  }
  return entries;
}

function getAllowedProviders(): Set<string> | null {
  const raw = String(process.env.HANDY_MODEL_PROVIDERS || "").trim();
  if (!raw) return null;
  const items = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return items.length ? new Set(items) : null;
}

export function buildDefaultFallbackPool(
  models: CatalogModelEntry[],
  primaryModel?: string,
): string[] {
  const basePrimary = String(primaryModel || "").replace(/#[^#]+$/, "").trim().toLowerCase();
  const ordered: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (id: string) => {
    const norm = id.toLowerCase();
    if (seen.has(norm) || (basePrimary && norm === basePrimary)) return;
    seen.add(norm);
    ordered.push(id);
  };

  for (const re of PREFERRED_FALLBACK_PATTERNS) {
    const hit = models.find((m) => re.test(m.id));
    if (hit) pushUnique(hit.id);
  }
  for (const m of models) {
    pushUnique(m.id);
  }
  return ordered;
}

export function pickNextFallbackModel(
  currentModel: string | undefined,
  attemptedModels: ReadonlySet<string>,
  pool: readonly string[],
): string | null {
  const curNorm = String(currentModel || "").trim().toLowerCase();
  const curBase = curNorm.replace(/#[^#]+$/, "");
  for (const candidate of pool) {
    const clean = String(candidate || "").trim();
    if (!clean) continue;
    const candNorm = clean.toLowerCase();
    const candBase = candNorm.replace(/#[^#]+$/, "");
    if (candNorm === curNorm || candBase === curBase) continue;
    if (attemptedModels.has(candNorm) || attemptedModels.has(candBase)) continue;
    return clean;
  }
  return null;
}

function buildSnapshot(entries: CatalogModelEntry[], source: "opencode_cli" | "fallback"): ModelCatalogSnapshot {
  const allowedProviders = getAllowedProviders();
  const filtered =
    allowedProviders && entries.length
      ? entries.filter((e) => allowedProviders.has(e.provider.toLowerCase()))
      : entries;

  const effectiveModels = filtered.length
    ? filtered
    : entries.length
      ? entries
      : FALLBACK_MODEL_IDS.map((id) => parseModelEntry(id)!).filter(Boolean);

  const groupMap = new Map<string, CatalogModelEntry[]>();
  const providerSet = new Set<string>();
  for (const m of effectiveModels) {
    providerSet.add(m.provider);
    const list = groupMap.get(m.group) || [];
    list.push(m);
    groupMap.set(m.group, list);
  }
  const groups = Array.from(groupMap.entries()).map(([group, models]) => ({ group, models }));
  const providers = Array.from(providerSet);
  const defaultFallbackPool = buildDefaultFallbackPool(effectiveModels);
  const envDefault = String(process.env.HANDY_DEFAULT_MODEL || "").trim();
  const defaultModel =
    (envDefault && effectiveModels.some((m) => m.id === envDefault) ? envDefault : "") ||
    defaultFallbackPool[0] ||
    effectiveModels[0]?.id ||
    FALLBACK_MODEL_IDS[0];

  return {
    source,
    refreshedAt: new Date().toISOString(),
    defaultModel,
    models: effectiveModels,
    providers,
    allModels: entries.length ? entries : effectiveModels,
    groups,
    defaultFallbackPool,
  };
}

export function getOpencodeModelCatalog(options: { refresh?: boolean } = {}): ModelCatalogSnapshot {
  const now = Date.now();
  if (!options.refresh && cachedCatalog && cachedCatalog.expiresAt > now) {
    return cachedCatalog.snapshot;
  }
  try {
    const stdout = execFileSync("opencode", ["models"], {
      encoding: "utf8",
      timeout: 8_000,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 4 * 1024 * 1024,
    });
    const parsed = parseOpencodeModelsOutput(stdout);
    if (parsed.length > 0) {
      const snapshot = buildSnapshot(parsed, "opencode_cli");
      cachedCatalog = { expiresAt: now + CACHE_TTL_MS, snapshot };
      return snapshot;
    }
  } catch {
    // Fall back gracefully when opencode CLI is absent or offline
  }
  const fallbackEntries = FALLBACK_MODEL_IDS.map((id) => parseModelEntry(id)!).filter(Boolean);
  const snapshot = buildSnapshot(fallbackEntries, "fallback");
  cachedCatalog = { expiresAt: now + 15_000, snapshot };
  return snapshot;
}
