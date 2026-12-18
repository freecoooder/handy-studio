import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { validateImplementationOutput } from "../src/sandbox.ts";

test("implementation validation rejects missing evidence and edited placeholder pages", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "handy-implementation-"));
  const template = path.join(root, "template");
  const workspace = path.join(root, "workspace");
  const artifacts = path.join(root, "artifacts");
  const page = path.join(workspace, "src/app/page.tsx");
  const plan = path.join(artifacts, "impl-plan.json");
  try {
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.mkdirSync(path.join(template, "src/app"), { recursive: true });
    fs.mkdirSync(artifacts);
    fs.writeFileSync(path.join(template, "src/app/page.tsx"), "export default function Page() { return <main>HANDY M0 · Golden Baseline</main>; }");
    assert.equal(validateImplementationOutput(template, workspace, artifacts).length, 2);

    fs.copyFileSync(path.join(template, "src/app/page.tsx"), page);
    fs.writeFileSync(plan, '{"summary":"implemented"}');
    assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /占位页/);

    fs.appendFileSync(page, "\n// claimed complete\n");
    assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /占位页/);
    fs.writeFileSync(page, 'export default function Page() { return <main>HANDY 黄金全栈脚手架就绪</main>; }');
    assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /占位页/);

    fs.writeFileSync(page, 'export default function Page() { return <main>社区团购精选</main>; }');
    fs.rmSync(plan);
    assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /未落盘/);
    fs.writeFileSync(plan, "{broken");
    assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /不是合法 JSON/);
    for (const value of ["null", "[]", "true", '"done"']) {
      fs.writeFileSync(plan, value);
      assert.match(validateImplementationOutput(template, workspace, artifacts)[0], /JSON 对象/);
    }
    fs.writeFileSync(plan, '{"summary":"implemented"}');
    assert.deepEqual(validateImplementationOutput(template, workspace, artifacts), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
