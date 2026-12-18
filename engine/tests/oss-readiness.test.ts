import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { exportAllTaskReports } from "../src/report-exporter.ts";
import { insightFixture } from "./fixtures.ts";

test("exportAllTaskReports generates standalone offline HTML reports and hub without external report-hub CLI", () => {
  const f = insightFixture();
  try {
    const docsDir = path.join(f.root, "docs-out");
    fs.writeFileSync(
      path.join(f.sm.paths.artifactsDir, "impl-plan.json"),
      JSON.stringify({
        summary: "Minimal clean Next.js + SQLite implementation",
        design: {
          architecture: "Single-page dashboard backed by Prisma SQLite API",
          files: [{ path: "src/app/page.tsx", role: "Main dashboard UI", approxLines: 140 }],
          tradeoffs: [{ topic: "Styling", decision: "Pure CSS tokens", rationale: "Zero runtime overhead" }],
        },
        selfTest: {
          commands: [{ name: "typecheck", command: "pnpm run typecheck", result: "PASS", note: "0 errors" }],
          coverageSummary: "Unit + Playwright E2E verified",
        },
        deployment: {
          envVars: [{ name: "DATABASE_URL", required: true, example: "file:./prisma/dev.db", note: "SQLite path" }],
          steps: [{ title: "Push DB", command: "pnpm run db:push", detail: "Sync schema" }],
          healthCheck: "GET /api/health -> 200",
          rollback: "Revert commit",
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(f.sm.paths.artifactsDir, "cr-report.json"),
      JSON.stringify({
        passed: true,
        summary: "Clean minimal implementation, zero P0 issues",
        whatChanged: "Implemented dashboard page and API route",
        directionReasonable: "Follows minimal file count guideline",
        acceptable: "Approved for independent QA",
        findings: [],
        checks: [{ text: "Input validation verified", status: "done" }],
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(f.sm.paths.artifactsDir, "qa-report-round-1.json"),
      JSON.stringify({
        round: 1,
        passed: true,
        summary: "All P0 acceptance criteria passed",
        acResults: [{ acId: "AC-01", status: "pass", note: "Create & persist verified", evidence: ["HTTP 201"] }],
        visualReviewSummary: "1280px and 390px clean, 0 console errors",
        defects: [],
      }),
      "utf8",
    );
    f.persist();

    const prevExternal = process.env.HANDY_USE_EXTERNAL_REPORT_HUB;
    const prevCli = process.env.HANDY_REPORT_HUB_CLI;
    delete process.env.HANDY_USE_EXTERNAL_REPORT_HUB;
    delete process.env.HANDY_REPORT_HUB_CLI;
    try {
      const result = exportAllTaskReports(f.sm, docsDir);
      assert.equal(result.built.length, 4);
      assert(fs.existsSync(result.hubPath), "report-hub.html should be generated");
      const hubHtml = fs.readFileSync(result.hubPath, "utf8");
      assert(hubHtml.includes("HANDY Report Hub"));
      for (const item of result.built) {
        assert(fs.existsSync(item.htmlPath), `${item.htmlPath} should exist`);
        const html = fs.readFileSync(item.htmlPath, "utf8");
        assert(html.includes("<!DOCTYPE html>"));
        assert(!html.includes("cdn.jsdelivr.net"), "offline HTML reports must not depend on external CDNs");
      }
      assert(result.links.implPlanUrl?.endsWith("-plan.html"));
      assert(result.links.crReportUrl?.endsWith("-review.html"));
      assert(result.links.qaReportUrl?.endsWith("-plan.html"));
      assert(result.links.deliveryUrl?.endsWith("-plan.html"));
    } finally {
      if (prevExternal !== undefined) process.env.HANDY_USE_EXTERNAL_REPORT_HUB = prevExternal;
      if (prevCli !== undefined) process.env.HANDY_REPORT_HUB_CLI = prevCli;
    }
  } finally {
    f.cleanup();
  }
});
