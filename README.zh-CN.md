# HANDY Studio

> **本地优先的自治软件交付工作台 —— 自带你的编程 CLI（Bring Your Own Coding CLI）。**

[项目官网 (handy.xiziyu.tech)](https://handy.xiziyu.tech) · [English](./README.md) · [贡献指南](./CONTRIBUTING.md) · [MIT 协议](./LICENSE)

HANDY 把你本机已有的编程 CLI（**Claude Code** / **Codex CLI** / **OpenCode**）组织成一支可视化、有硬门禁的 5 人专家交付小队：

```text
需求对齐契约 ─▶ 需求规格 (PM) ─▶ 可交互 HTML 原型 (UI)
                                      │
                              [ 人工拍板确认 ]
                                      ▼
最小架构 ─▶ 隔离沙箱编码 ─▶ Gate 1 确定性门禁 ─▶ 只读 CR ─▶ 独立黑盒 QA ─▶ 交付包 & 离线 HTML 报告
```

### 核心特性

- **自带编程 CLI（零厂商绑定）**：原生支持 `opencode`（自动发现本机 Anthropic / OpenAI / Google / DeepSeek / OpenRouter / Ollama 等任意 Provider 模型，并支持限流/超时自动回退）、`claude`（Claude Code CLI）、`codex`（Codex CLI），以及零配置 **`mock`** 演示模式。
- **原型先拍板，再写代码**：先生成单文件可点击 `prototype.html`，支持反复对话修改，满意后再进入编码阶段，避免盲写返工。
- **确定性门禁 + 护额空转看门狗**：自动执行 `db:push` / `typecheck` / `lint` / `unit_test` / `build` / Playwright E2E，绑定真实 Git Commit；内置流式空转看门狗，检测到连续 `Edit failed` 或重复报错立即熔断止损，**严禁自动换模型接棒**以免悄悄跑光额度。
- **零外部依赖的本地运行栈**：Node.js 原生运行 TypeScript，前端零构建直出，SSE 实时推流，内置零依赖离线单文件 HTML 报告生成器（实现方案 PLAN / 代码评审 CR / 独立 QA / 交付总览）。
- **任意本地 Git 仓库（Worktree 隔离）+ 可插拔门禁**：既可基于 `golden-nextjs` 从 0 新建，也可接入本机任意已有仓库，在独立 `git worktree` 分支（`handy/<taskId>`，绝不直接改动 `main`）上完成改造，支持自动识别 `Node/TS`、`Python`、`Go`、`Rust` 门禁或读取仓库根 `.handy-gate.json` 自定义校验命令。
- **可定制的专家团队**：工作台内支持直接查看/编辑角色 Skill 规则（`engine/skills/*.md`），并支持向流程插槽挂载自定义专家角色。

---

### 快速开始

**环境要求**：Node.js `>= 22.6`（推荐 Node 24）、`pnpm`、`git`，以及 `opencode` / `claude` / `codex` 任意一个 CLI（如果暂未配置 API Key，可直接用内置 `mock` 模式体验完整流程）。

```bash
# 1. 安装引擎与黄金脚手架依赖
pnpm run setup

# 2. 检查本机环境与可用编程 CLI
pnpm run doctor

# 3. 启动 HANDY 工作台 (http://127.0.0.1:4310)
pnpm run serve
```

浏览器打开 **http://127.0.0.1:4310**，点击左下角 **「自检」** 可查看本机检测到的 CLI 并一键启动 **内置 Demo（Mock）**。

---

### 可选环境变量

| 环境变量 | 说明 |
|---|---|
| `HANDY_PORT` | 工作台监听端口（默认 `4310`） |
| `HANDY_DEFAULT_MODEL` | 指定 `opencode` 默认模型 ID |
| `HANDY_MODEL_PROVIDERS` | 限制 `opencode models` 展示的 Provider 白名单，逗号分隔（如 `anthropic,openai,ollama`） |

### 常用命令

```bash
pnpm run serve            # 启动本地工作台（http://127.0.0.1:4310）
pnpm run doctor           # 环境自检
pnpm run engine:typecheck # 引擎 TypeScript 类型检查
pnpm run engine:test      # 运行引擎单元测试与接口集成测试
pnpm run template:gate    # 对黄金脚手架运行 Gate 1 门禁校验
```

### 安全边界

- **仅限本机访问**：工作台默认仅监听 `127.0.0.1:4310`，并强制校验 `Host`、`Origin`、`Sec-Fetch-Site` 与 `Content-Type: application/json` 以防范 DNS Rebinding 与 CSRF；请勿将 `4310` 端口直接暴露到公网。
- **原型沙箱隔离**：AI 生成的 `prototype.html` 均通过 `iframe sandbox` 与 `Content-Security-Policy` 沙箱头隔离源（不授予 `allow-same-origin`）。
- **本地执行权限边界**：本机未启动 Docker 时，所选编程 CLI 及目标仓库的 Gate 1 命令（含 `.handy-gate.json`）会以当前用户权限运行；在 `git_worktree` 模式下请仅接入可信仓库。

### 开源协议

[MIT](./LICENSE)
