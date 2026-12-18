import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { assertSafeGitRef } from "../src/sandbox.ts";
import { startHandyServer } from "../src/server.ts";
import { insightFixture } from "./fixtures.ts";

function rawHttpRequest(
  port: number,
  options: { method: string; path: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test("server blocks DNS rebinding Host headers, cross-site/cross-origin CSRF, non-JSON payloads, and oversized bodies", async () => {
  const f = insightFixture();
  const repoRoot = path.join(f.root, "repository");
  fs.mkdirSync(repoRoot);
  const server = startHandyServer({ repoRoot, runsRoot: f.root, templateDir: f.input.templateDir, port: 0 });
  try {
    await once(server, "listening");
    const addr = server.address();
    assert(addr && typeof addr === "object");
    const { port } = addr;

    // 1. DNS rebinding Host header blocked
    const rebind = await rawHttpRequest(port, {
      method: "GET",
      path: "/api/health",
      headers: { Host: `evil.attacker.test:${port}` },
    });
    assert.equal(rebind.status, 403);

    // 2. Cross-origin POST blocked
    const crossOrigin = await rawHttpRequest(port, {
      method: "POST",
      path: "/api/clarify",
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: "https://evil.attacker.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "x", goal: "y" }),
    });
    assert.equal(crossOrigin.status, 403);

    // 3. Cross-site Sec-Fetch-Site blocked
    const crossSite = await rawHttpRequest(port, {
      method: "POST",
      path: "/api/clarify",
      headers: {
        Host: `127.0.0.1:${port}`,
        "Sec-Fetch-Site": "cross-site",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "x", goal: "y" }),
    });
    assert.equal(crossSite.status, 403);

    // 4. text/plain no-cors CSRF bypass blocked with 415
    const textPlain = await rawHttpRequest(port, {
      method: "POST",
      path: "/api/clarify",
      headers: {
        Host: `127.0.0.1:${port}`,
        "Content-Type": "text/plain",
      },
      body: JSON.stringify({ title: "x", goal: "y" }),
    });
    assert.equal(textPlain.status, 415);

    // 5. Oversized body (>2MB) rejected with 413
    const huge = await rawHttpRequest(port, {
      method: "POST",
      path: "/api/clarify",
      headers: {
        Host: `127.0.0.1:${port}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "x", goal: "a".repeat(2.2 * 1024 * 1024) }),
    });
    assert.equal(huge.status, 413);

    // 6. Legitimate same-origin JSON request succeeds
    const valid = await rawHttpRequest(port, {
      method: "POST",
      path: "/api/clarify",
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        "Sec-Fetch-Site": "same-origin",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Demo", goal: "Build dashboard" }),
    });
    assert.equal(valid.status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    f.cleanup();
  }
});

test("task file endpoint sandboxes HTML via CSP and rejects symlink escapes outside task root", async () => {
  const f = insightFixture();
  const repoRoot = path.join(f.root, "repository");
  fs.mkdirSync(repoRoot);
  const outsideSecret = path.join(os.tmpdir(), `handy-outside-secret-${Date.now()}.txt`);
  fs.writeFileSync(outsideSecret, "TOP_SECRET_VALUE", "utf8");
  fs.writeFileSync(path.join(f.sm.paths.artifactsDir, "prototype.html"), "<!doctype html><h1>Proto</h1>", "utf8");
  fs.symlinkSync(outsideSecret, path.join(f.sm.paths.artifactsDir, "escape.txt"));
  f.persist();

  const server = startHandyServer({ repoRoot, runsRoot: f.root, templateDir: f.input.templateDir, port: 0 });
  try {
    await once(server, "listening");
    const addr = server.address();
    assert(addr && typeof addr === "object");
    const { port } = addr;

    const protoRes = await rawHttpRequest(port, {
      method: "GET",
      path: "/api/tasks/verify/file?path=artifacts/prototype.html",
      headers: { Host: `127.0.0.1:${port}` },
    });
    assert.equal(protoRes.status, 200);
    const csp = String(protoRes.headers["content-security-policy"] || "");
    assert(csp.includes("sandbox allow-scripts allow-forms allow-modals"));
    assert(!csp.includes("allow-same-origin"));

    const symRes = await rawHttpRequest(port, {
      method: "GET",
      path: "/api/tasks/verify/file?path=artifacts/escape.txt",
      headers: { Host: `127.0.0.1:${port}` },
    });
    assert.equal(symRes.status, 403);
    assert(!symRes.body.includes("TOP_SECRET_VALUE"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    fs.rmSync(outsideSecret, { force: true });
    f.cleanup();
  }
});

test("assertSafeGitRef rejects option injection and invalid refs while allowing normal branch names", () => {
  assert.equal(assertSafeGitRef("main"), "main");
  assert.equal(assertSafeGitRef("HEAD"), "HEAD");
  assert.equal(assertSafeGitRef("feat/oss-phase1"), "feat/oss-phase1");
  assert.equal(assertSafeGitRef("handy/task_20261216"), "handy/task_20261216");

  assert.throws(() => assertSafeGitRef("--detach"));
  assert.throws(() => assertSafeGitRef("-c"));
  assert.throws(() => assertSafeGitRef("main..evil"));
  assert.throws(() => assertSafeGitRef("main@{0}"));
  assert.throws(() => assertSafeGitRef("bad branch"));
  assert.throws(() => assertSafeGitRef(""));
});
