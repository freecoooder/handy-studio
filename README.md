# HANDY Studio

> **Local-First Autonomous Software Delivery Studio — Bring Your Own Coding CLI.**

[Website (handy.xiziyu.tech)](https://handy.xiziyu.tech) · [简体中文](./README.zh-CN.md) · [Contributing](./CONTRIBUTING.md) · [MIT License](./LICENSE)

HANDY turns your local coding CLI (**Claude Code**, **Codex CLI**, or **OpenCode**) into a structured, visual 5-specialist delivery studio:

```text
Requirement Contract ─▶ Spec (PM) ─▶ Interactive HTML Prototype (UI)
                                            │
                                   [ Human Approval ]
                                            ▼
Minimal Arch ─▶ Isolated Sandbox Code ─▶ Deterministic Gate 1 ─▶ Read-Only CR ─▶ Independent QA ─▶ Delivery Bundle & Offline HTML Reports
```

### Why HANDY?

- **Bring Your Own Coding CLI**: Works with `opencode` (any provider: Anthropic, OpenAI, Google, DeepSeek, OpenRouter, Ollama), `claude` (Claude Code CLI), `codex` (OpenAI Codex CLI), plus a built-in zero-config **`mock`** demo mode.
- **Prototype-First Approval Gate**: Inspect and iterate on a clickable, single-file `prototype.html` before any application code is written.
- **Deterministic Engineering Gates & Quota-Safe Loop Watchdog**: Automated `db:push` + `typecheck` + `lint` + `unit_test` + `build` + Playwright E2E checks bound to real git commits, plus a real-time loop watchdog that halts runaway `Edit failed` / repeated-error loops immediately without silently switching models and burning backup quotas.
- **Zero-Dependency Local Stack**: Native Node.js TypeScript execution (`--experimental-strip-types`), zero frontend build step, local JSONL event log with SSE live streaming, and built-in offline single-file HTML reports (PLAN / CR / QA / Delivery).
- **Local Git Worktree Mode & Pluggable Gate 1**: Build greenfield apps from `templates/golden-nextjs` OR attach any existing local Git repository in an isolated `git worktree` branch (`handy/<taskId>`, never mutating `main`), with automatic stack detection (`Node/TS`, `Python`, `Go`, `Rust`) or repo-local `.handy-gate.json` gate commands.
- **Extensible Specialist Team**: Edit built-in role skills (`engine/skills/*.md`) live in the workbench or plug custom specialist roles into pipeline slots.

---

### Quick Start

**Requirements**: Node.js `>= 22.6` (Node 24 recommended), `pnpm`, `git`, and at least one of `opencode`, `claude`, or `codex` CLI (or start right away in `mock` demo mode with no API key).

```bash
# 1. Install engine & starter template dependencies
pnpm run setup

# 2. Check your local environment & detected CLIs
pnpm run doctor

# 3. Start the HANDY Workbench (http://127.0.0.1:4310)
pnpm run serve
```

Open **http://127.0.0.1:4310** in your browser. Click **自检 (Doctor)** in the bottom-left corner to inspect detected CLIs or launch a built-in **Mock Demo** run immediately.

---

### Supported Executors (BYO CLI)

| Executor | How it works | Model configuration |
|---|---|---|
| `opencode` | Runs `opencode run`, discovers all models from `opencode models`, supports automatic failover across providers | Any `provider/model` (e.g. `anthropic/claude-sonnet-4-5`, `openai/gpt-5`, `ollama/qwen2.5-coder:32b`) |
| `claude` | Runs local Anthropic `claude` CLI (`-p`) | Uses CLI default, or optional `--model` override |
| `codex` | Runs local OpenAI `codex exec --full-auto` | Uses CLI default, or optional `--model` override |
| `mock` | Built-in demo executor (no API key required) | Exercises the full prototype approval + Gate 1 + offline report flow |

### Optional Environment Variables

| Variable | Description |
|---|---|
| `HANDY_PORT` | Workbench HTTP port (default: `4310`) |
| `HANDY_DEFAULT_MODEL` | Override default `opencode` model ID |
| `HANDY_MODEL_PROVIDERS` | Comma-separated provider allowlist for `opencode models` (e.g. `anthropic,openai,ollama`) |

---

### Project Structure

```text
engine/
  src/          # Orchestrator, state machine, executors, Gate 1 runner, HTTP/SSE server, built-in HTML report renderer
  skills/       # Editable role playbooks (pm.md, ui.md, arch.md, eng.md, qa.md)
  tests/        # Node built-in test runner suite (pnpm run engine:test)
web/            # Zero-build local workbench UI (index.html, styles.css, app.js)
templates/
  golden-nextjs # Next.js App Router + TypeScript + Tailwind + Prisma SQLite + Playwright starter
```

### Scripts

```bash
pnpm run serve            # Start local workbench server (http://127.0.0.1:4310)
pnpm run doctor           # Check Node, pnpm, git, template, Docker, and installed Coding CLIs
pnpm run engine:typecheck # Type-check engine TypeScript sources
pnpm run engine:test      # Run engine unit & integration tests
pnpm run template:gate    # Run Gate 1 deterministic checks against templates/golden-nextjs
```

### Security Model

- **Localhost-only workbench**: By default HANDY binds to `127.0.0.1:4310` and enforces strict `Host`, `Origin`, `Sec-Fetch-Site`, and `Content-Type: application/json` checks against DNS rebinding and CSRF. Do **not** expose port `4310` directly to the public internet.
- **Sandboxed prototype previews**: AI-generated `prototype.html` artifacts are isolated via `<iframe sandbox="allow-scripts allow-forms allow-modals">` and a matching `Content-Security-Policy` header (no `allow-same-origin`).
- **Execution trust boundary**: When Docker is not running, your selected coding CLI and repository Gate 1 commands (including repo-local `.handy-gate.json`) run under your local user account. Only attach trusted repositories in `git_worktree` mode.

### License

[MIT](./LICENSE)
