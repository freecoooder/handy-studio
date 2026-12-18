import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { startHandyServer } from "../src/server.ts";
import { insightFixture } from "./fixtures.ts";

test("task archive API persists archive flag and workspace diff API returns commit/working diffs with redaction", async () => {
  const f = insightFixture();
  const repoRoot = path.join(f.root, "repository");
  fs.mkdirSync(repoRoot);
  const server = startHandyServer({ repoRoot, runsRoot: f.root, templateDir: f.input.templateDir, port: 0 });
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}`;
    f.persist();

    // 1. Archive & unarchive persistence
    const archRes = await fetch(`${base}/api/tasks/verify/archive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(archRes.status, 200);
    const archData = await archRes.json();
    assert.equal(archData.archived, true);
    assert(archData.archivedAt);

    const list1 = await (await fetch(`${base}/api/tasks`)).json();
    assert.equal(list1.tasks[0].archived, true);

    const unarchRes = await fetch(`${base}/api/tasks/verify/archive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: false }),
    });
    assert.equal(unarchRes.status, 200);
    assert.equal((await unarchRes.json()).archived, false);

    // 2. Commit diff (clean working tree -> auto picks commit scope)
    const commitDiff = await (await fetch(`${base}/api/tasks/verify/diff?scope=auto`)).json();
    assert.equal(commitDiff.available, true);
    assert.equal(commitDiff.activeScope, "commit");
    assert.equal(commitDiff.hasWorkingChanges, false);
    assert.equal(commitDiff.hasCommitChanges, true);
    assert(commitDiff.files.some((entry: { path: string }) => entry.path === "src/app/page.tsx"));

    // 3. Working diff (modified tracked file with secret + untracked file + noisy lockfile)
    fs.appendFileSync(
      path.join(f.sm.paths.workspaceDir, "src/app/page.tsx"),
      "\n// api_key=super-secret-value-123\nexport const feature = true;\n",
    );
    fs.writeFileSync(path.join(f.sm.paths.workspaceDir, "src/app/extra.ts"), "export const hello = 'world';\n");
    fs.writeFileSync(path.join(f.sm.paths.workspaceDir, "pnpm-lock.yaml"), "lockfileVersion: 9\n");

    const workDiff = await (await fetch(`${base}/api/tasks/verify/diff?scope=auto`)).json();
    assert.equal(workDiff.available, true);
    assert.equal(workDiff.activeScope, "working");
    assert.equal(workDiff.hasWorkingChanges, true);
    const pageEntry = workDiff.files.find((entry: { path: string }) => entry.path === "src/app/page.tsx");
    assert(pageEntry);
    assert(pageEntry.patch.includes("<redacted>"));
    assert(!pageEntry.patch.includes("super-secret-value-123"));
    const extraEntry = workDiff.files.find((entry: { path: string }) => entry.path === "src/app/extra.ts");
    assert(extraEntry && extraEntry.status === "??" && extraEntry.patch.includes("+export const hello"));
    const lockEntry = workDiff.files.find((entry: { path: string }) => entry.path === "pnpm-lock.yaml");
    assert(lockEntry && lockEntry.omitted === true && lockEntry.patch === "");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    f.cleanup();
  }
});
