# Contributing to HANDY Studio

Thanks for your interest in contributing to HANDY Studio!

## Local Development

```bash
pnpm run setup
pnpm run engine:typecheck
pnpm run engine:test
pnpm run serve
```

## Architecture Principles

1. **Local-First & Zero Vendor Lock-In**: Core workflows must work offline with local files and any supported coding CLI (`opencode`, `claude`, `codex`, or `mock`). Do not introduce mandatory proprietary cloud services or private internal endpoints.
2. **Zero-Build Frontend**: `web/` uses standard HTML/CSS/ESM-free vanilla JS so contributors can edit and refresh immediately without bundler overhead.
3. **Deterministic Verification**: Every change to `engine/src/` should pass `pnpm run engine:typecheck` and `pnpm run engine:test`.

## High-Impact Areas to Contribute

- **Role Skills (`engine/skills/*.md`)**: Improve engineering quality, UI craft, and verification precision without bloating prompts.
- **Starter Templates (`templates/`)**: Clean, minimal, gate-verified starter stacks beyond Next.js.
- **Executors & Watchdogs (`engine/src/executors.ts`, `orchestrator.ts`)**: Better recovery, loop detection, and CLI integrations.
