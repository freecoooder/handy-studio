import fs from "node:fs";
import path from "node:path";
import type { DeliveryBundle, GateReport, QaReport } from "./types.ts";
import type { TaskStateMachine } from "./state-machine.ts";

export function writeDeliveryBundle(
  sm: TaskStateMachine,
  status: "delivered" | "aborted",
  gateReport?: GateReport,
  qaReport?: QaReport,
): { bundleJsonPath: string; deliveryMdPath: string; bundle: DeliveryBundle } {
  const { paths, contract, state } = sm;
  const gateReportPath = path.join(paths.artifactsDir, "gate1-report.json");
  const qaReportPath = qaReport
    ? path.join(paths.artifactsDir, `qa-report-round-${qaReport.round}.json`)
    : undefined;

  const bundle: DeliveryBundle = {
    taskId: contract.taskId,
    title: contract.title,
    status,
    generatedAt: new Date().toISOString(),
    commitHash: state.lastCommitHash || gateReport?.commitHash || "unknown",
    workspacePath: paths.workspaceDir,
    previewStartCommand: `cd "${paths.workspaceDir}" && pnpm run db:push && pnpm run dev`,
    gateReportPath,
    qaReportPath,
    acMatrix: qaReport?.acResults ?? [],
    autoDecisions: state.autoDecisions,
    screenshots: gateReport?.screenshots ?? [],
    abortReason: state.abortReason,
  };

  fs.mkdirSync(paths.bundleDir, { recursive: true });
  const bundleJsonPath = path.join(paths.bundleDir, "bundle.json");
  fs.writeFileSync(bundleJsonPath, JSON.stringify(bundle, null, 2) + "\n", "utf8");

  const acRows =
    bundle.acMatrix.length > 0
      ? bundle.acMatrix
          .map(
            (r) =>
              `| ${r.acId} | **${r.status.toUpperCase()}** | ${r.note} | ${r.evidence.length} files |`,
          )
          .join("\n")
      : "| - | NOT_RUN | 尚未到达独立 QA 验收阶段 | 0 |";

  const decisionRows =
    bundle.autoDecisions.length > 0
      ? bundle.autoDecisions
          .map(
            (d) =>
              `- **${d.topic}**（${d.role}）：默认选用 **${d.chosen}**（备选：${d.alternatives.join(" / ") || "无"}）。理由：${d.rationale}`,
          )
          .join("\n")
      : "- 本次运行未发生需代为拍板的可逆分歧。";

  const gateRows =
    gateReport?.checks
      .map((c) => `| ${c.name} | ${c.passed ? "PASS" : "FAIL"} | ${c.summary} |`)
      .join("\n") || "| - | NOT_RUN | 尚未执行 Gate 1 |";

  const md = [
    `# HANDY Delivery Bundle · ${contract.title}`,
    ``,
    `- **任务 ID**：\`${contract.taskId}\``,
    `- **最终状态**：\`${status.toUpperCase()}\`${bundle.abortReason ? `（熔断原因：${bundle.abortReason}）` : ""}`,
    `- **绑定 Commit**：\`${bundle.commitHash}\``,
    `- **隔离工作区**：\`${bundle.workspacePath}\``,
    `- **修复轮次**：Gate 修复 ${state.gateFixRound} 轮 · QA 修复 ${state.qaFixRound} 轮`,
    `- **本地启动 Preview**：\`${bundle.previewStartCommand}\``,
    ``,
    `## 1. Runtime 确定性硬门禁（Gate 1）`,
    `| 检查项 | 结果 | 摘要 |`,
    `| --- | --- | --- |`,
    gateRows,
    ``,
    `## 2. AC 逐条验收证据矩阵`,
    `| AC ID | 状态 | 说明 | 证据 |`,
    `| --- | --- | --- | --- |`,
    acRows,
    ``,
    `## 3. 自动决策透明清单（醒来可局部推翻重跑）`,
    decisionRows,
    ``,
    `## 4. 真实截图资产`,
    bundle.screenshots.length > 0
      ? bundle.screenshots.map((s) => `- \`${s}\``).join("\n")
      : "- 暂无截图产出",
  ].join("\n");

  const deliveryMdPath = path.join(paths.bundleDir, "DELIVERY.md");
  fs.writeFileSync(deliveryMdPath, md + "\n", "utf8");

  return { bundleJsonPath, deliveryMdPath, bundle };
}
