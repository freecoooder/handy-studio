export interface LoopWatchdogConfig {
  maxConsecutiveEditFailures?: number;
  maxWindowEditFailures?: number;
  maxRepeatedErrors?: number;
  windowSize?: number;
}

export interface LoopTripResult {
  tripped: boolean;
  reason?: string;
}

const EDIT_FAIL_RE =
  /\b(edit\s+failed|oldstring\s+not\s+found|old_string\s+not\s+found|no\s+match\s+found|multiple\s+matches\s+found|failed\s+to\s+apply|could\s+not\s+find\s+.+\s+to\s+replace)\b/i;

const PROGRESS_RE =
  /\b(wrote\s+\d+|created\s+file|updated\s+file|applied\s+edit|successfully\s+(wrote|edited|updated|built)|PASS\s*\()/i;

const EXPLICIT_LOOP_RE =
  /模型陷入了重复|连续\s*\d+\s*次调用了同一个工具|\bstuck\s+in\s+a\s+loop\b/i;

export function isLoopWatchdogText(text: string): boolean {
  return /\[loop-watchdog\]/i.test(text) || EXPLICIT_LOOP_RE.test(text);
}

const ERROR_SIG_RE =
  /(error\s+TS\d+[:\s].+|(?:SyntaxError|TypeError|ReferenceError|RangeError):.+|ELIFECYCLE.+exit\s+code\s+\d+|Command\s+failed\s+with\s+exit\s+code\s+\d+)/i;

function normalizeErrorSignature(line: string): string | null {
  const m = line.match(ERROR_SIG_RE);
  if (!m) return null;
  return m[1]
    .replace(/\(\d+,\d+\)/g, "(L,C)")
    .replace(/:\d+:\d+/g, ":L:C")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .toLowerCase();
}

/**
 * Real-time streaming watchdog that halts runaway agent loops to protect API quota.
 * Strictly a circuit breaker: it never triggers automatic model handoff.
 */
export class StreamLoopWatchdog {
  private readonly maxConsecutiveEditFailures: number;
  private readonly maxWindowEditFailures: number;
  private readonly maxRepeatedErrors: number;
  private readonly windowSize: number;

  private consecutiveEditFailures = 0;
  private recentEditFlags: boolean[] = [];
  private errorCounts = new Map<string, number>();
  private trippedReason: string | null = null;

  constructor(cfg: LoopWatchdogConfig = {}) {
    this.maxConsecutiveEditFailures = cfg.maxConsecutiveEditFailures ?? 6;
    this.maxWindowEditFailures = cfg.maxWindowEditFailures ?? 10;
    this.maxRepeatedErrors = cfg.maxRepeatedErrors ?? 6;
    this.windowSize = cfg.windowSize ?? 40;
  }

  get tripped(): boolean {
    return this.trippedReason !== null;
  }

  get reason(): string | null {
    return this.trippedReason;
  }

  observe(line: string): LoopTripResult {
    if (this.trippedReason) {
      return { tripped: true, reason: this.trippedReason };
    }
    const clean = String(line || "").trim();
    if (!clean) return { tripped: false };

    if (EXPLICIT_LOOP_RE.test(clean)) {
      return this.trip(`检测到重复工具调用循环（${clean.slice(0, 90)}）`);
    }

    const isEditFail = EDIT_FAIL_RE.test(clean);
    this.recentEditFlags.push(isEditFail);
    if (this.recentEditFlags.length > this.windowSize) {
      this.recentEditFlags.shift();
    }

    if (isEditFail) {
      this.consecutiveEditFailures += 1;
      if (this.consecutiveEditFailures >= this.maxConsecutiveEditFailures) {
        return this.trip(`连续 ${this.consecutiveEditFailures} 次 Edit/匹配失败，已自动熔断止损`);
      }
      const windowCount = this.recentEditFlags.reduce((acc, v) => acc + (v ? 1 : 0), 0);
      if (windowCount >= this.maxWindowEditFailures) {
        return this.trip(`最近 ${this.windowSize} 行内出现 ${windowCount} 次 Edit 失败，已自动熔断止损`);
      }
    } else if (PROGRESS_RE.test(clean)) {
      this.consecutiveEditFailures = 0;
    }

    const sig = normalizeErrorSignature(clean);
    if (sig) {
      const next = (this.errorCounts.get(sig) || 0) + 1;
      this.errorCounts.set(sig, next);
      if (next >= this.maxRepeatedErrors) {
        return this.trip(`相同错误连续重复 ${next} 次（${sig.slice(0, 80)}），已自动熔断止损`);
      }
    }

    return { tripped: false };
  }

  private trip(detail: string): LoopTripResult {
    this.trippedReason = `[loop-watchdog] ${detail}（为保护模型额度已停止运行，不自动换模型接棒，请人工确认后重试或手动切换模型）`;
    return { tripped: true, reason: this.trippedReason };
  }
}
