(function () {
  const I18N = {
    zh: {
      "nav.workflow": "工作流",
      "nav.safety": "门禁与护额",
      "nav.worktree": "Worktree 仓库",
      "nav.quickstart": "快速开始",
      "hero.h1a": "自带你的编程 CLI，把想法稳妥交付为",
      "hero.h1b": "可运行成品",
      "hero.sub": "接入本机已有的 Claude Code、Codex CLI 或 OpenCode，以「原型先拍板 → 隔离沙箱编码 → Gate 1 硬门禁 → 只读 CR 与独立黑盒 QA」跑完完整工程闭环，零云厂商绑定。",
      "hero.ctaPri": "3 分钟本地跑起来",
      "hero.ctaSec": "查看 GitHub 源码 ↗",
      "hero.t1": "Node 22.6+ 原生运行",
      "hero.t2": "零前端构建",
      "hero.t3": "内置 Mock 零 Key 体验",
      "hero.vMotion": "动态演示",
      "hero.vShot": "真机实拍",
      "hero.pause": "暂停",
      "hero.play": "播放",
      "ms.pm": "阿规 · PM",
      "ms.ui": "小彩 · UI",
      "ms.arch": "阿构 · Arch",
      "ms.eng": "阿铁 · Eng",
      "ms.qa": "小核 · QA",
      "proof.m1": "职责分离的专家团队（PM / UI / Arch / Eng / QA + Handy 总控）",
      "proof.m2": "绑定真实 Git Commit 的确定性机器门禁，拒绝口头完工",
      "proof.m3": "私有云或企业 IM 绑定，所有产物与离线 HTML 报告 100% 留在本机",
      "proof.m4": "覆盖看门狗、Worktree、离线报告与 CSRF/CSP 安全防护的自动化测试",
      "proof.byo": "Bring Your Own Coding CLI",
      "f1.eye": "01 · PROTOTYPE-FIRST PIPELINE",
      "f1.title": "先拍板可点击原型，再让工程进场",
      "f1.desc": "普通单 Agent 容易拿到一句话就埋头改几十个文件，最后方向跑偏。HANDY 把交付拆成清晰契约：小彩先生成单文件可交互 HTML 原型，你点头确认后，阿构与阿铁再按最小代码量落地实现。",
      "f1.b1": "工作台内嵌沙箱预览原型，支持多轮自然语言修订，满意再开工",
      "f1.b2": "每个角色的 Skill 规则（engine/skills/*.md）支持界面热编辑，也可挂载自定义专家",
      "f1.b3": "成果页内嵌 1280px 桌面 / 390px 手机实时预览，边试玩边提局部返工",
      "f2.eye": "02 · QUOTA-SAFE & ZERO-HALLUCINATION",
      "f2.title": "空转看门狗止损护额，硬门禁验真不轻信口头汇报",
      "f2.desc": "当模型陷入连续 Edit failed 或反复撞上同一编译错误时，流式看门狗会立即中止进程并保留现场——严格只熔断、不自动换模型接棒，杜绝后台悄悄跑光备选额度。",
      "f2.b1": "autoSwitchModel 默认关闭；熔断后清晰展示报错，由你决定「修复重试」或「手动换模型」",
      "f2.b2": "Gate 1 全部由确定性脚本跑出真实退出码，并由只读架构师 CR + 上下文隔离 QA 复核",
      "f2.b3": "内置零依赖离线单文件 HTML 报告生成器（PLAN / CR / QA / Delivery），脱网也能看",
      "f3.eye": "03 · EXISTING REPOS & LOCAL SECURITY",
      "f3.title": "从 0 起步，或直接接入你现有的本地 Git 仓库",
      "f3.desc": "既可以基于内置 Next.js + Prisma + Playwright 脚手架从零做出可预览应用，也可以直接指定本机任意代码库——HANDY 会在独立 git worktree 分支上开发并自动适配技术栈门禁，绝不触碰 main 分支。",
      "f3.b1": "自动识别 Node/TS、Python、Go、Rust，或通过仓库根 .handy-gate.json 自定义校验命令",
      "f3.b2": "交付后直接在工作台审查彩色 Diff 视图，确认满意再手动合并或提 PR",
      "f3.b3": "本地服务内置 Host/Origin/CSRF 校验、原型 CSP 沙箱与符号链接越界拦截",
      "f3.tabWt": "接入本地 Git 仓库（Worktree）",
      "f3.tabTpl": "从 0 新建（Next.js 脚手架）",
      "f3.s1t": "DNS Rebinding & CSRF 防护",
      "f3.s1d": "校验 Host / Origin / Sec-Fetch-Site / JSON",
      "f3.s2t": "原型 CSP 沙箱隔离",
      "f3.s2d": "iframe sandbox + CSP，不授予 allow-same-origin",
      "qs.eye": "QUICK START",
      "qs.title": "4 条命令，在自己电脑上跑起来",
      "qs.desc": "只需要 Node.js 22.6+、pnpm 和 Git；如果暂时没配 API Key，打开界面点左下角「自检」即可一键运行内置 Mock Demo。",
      "qs.copy": "复制命令",
      "qs.copied": "已复制 ✓",
      "qs.st1t": "检测本机编程 CLI",
      "qs.st1d": "自动发现已安装的 opencode / claude / codex；也可零配置跑 mock 模式熟悉闭环。",
      "qs.st2t": "发起任务并拍板交互原型",
      "qs.st2d": "输入需求或指向本地 Git 仓库，确认细节与原型后再进入隔离编码阶段。",
      "qs.st3t": "开启桌面提醒，回来直接验货",
      "qs.st3d": "打开成果页内嵌 1280/390 预览、Diff 视图与离线 HTML 报告，随时发起局部返工。",
    },
    en: {
      "nav.workflow": "Workflow",
      "nav.safety": "Gates & Guard",
      "nav.worktree": "Git Worktree",
      "nav.quickstart": "Quickstart",
      "hero.h1a": "Bring your coding CLI, ship ideas into ",
      "hero.h1b": "verified software",
      "hero.sub": "Plug in your local Claude Code, Codex CLI, or OpenCode. HANDY runs a structured studio loop: clickable HTML prototype approval, sandboxed coding, deterministic Gate 1 checks, read-only CR, and isolated QA — zero cloud lock-in.",
      "hero.ctaPri": "Run locally in 3 minutes",
      "hero.ctaSec": "View on GitHub ↗",
      "hero.t1": "Native Node 22.6+ TS",
      "hero.t2": "Zero frontend build",
      "hero.t3": "Built-in no-key Mock Demo",
      "hero.vMotion": "Motion Demo",
      "hero.vShot": "Live UI",
      "hero.pause": "Pause",
      "hero.play": "Play",
      "ms.pm": "PM · Spec",
      "ms.ui": "UI · Craft",
      "ms.arch": "Arch · CR",
      "ms.eng": "Eng · Code",
      "ms.qa": "QA · Verify",
      "proof.m1": "Separated specialist roles (PM / UI / Arch / Eng / QA + Handy coordinator)",
      "proof.m2": "Deterministic machine checks bound to real Git commits — no fake completions",
      "proof.m3": "Cloud or enterprise IM lock-in; all artifacts and HTML reports stay on disk",
      "proof.m4": "Automated tests covering watchdog, git worktree, offline reports, and CSRF/CSP",
      "proof.byo": "Bring Your Own Coding CLI",
      "f1.eye": "01 · PROTOTYPE-FIRST PIPELINE",
      "f1.title": "Approve a clickable prototype before writing app code",
      "f1.desc": "Single-prompt agents often modify dozens of files in the wrong direction. HANDY locks contracts first: the UI specialist produces a standalone interactive HTML prototype for you to review and iterate before engineering starts.",
      "f1.b1": "Inspect and revise prototype.html in a sandboxed preview before code generation",
      "f1.b2": "Edit role playbooks (engine/skills/*.md) live or mount custom specialist roles",
      "f1.b3": "Test the finished app inside the Delivery tab (Desktop / 390px) and request targeted rework",
      "f2.eye": "02 · QUOTA-SAFE & ZERO-HALLUCINATION",
      "f2.title": "Quota-safe loop watchdog plus deterministic Gate 1",
      "f2.desc": "When an agent gets stuck in repeated Edit failures or identical compiler errors, the streaming watchdog halts immediately and preserves checkpoints — strictly halt-only, never silently switching models to burn backup quotas.",
      "f2.b1": "autoSwitchModel defaults to false; you decide whether to retry or pick another model",
      "f2.b2": "Gate 1 verifies real exit codes, followed by read-only Architect CR and isolated QA",
      "f2.b3": "Built-in zero-dependency single-file offline HTML reports (PLAN / CR / QA / Delivery)",
      "f3.eye": "03 · EXISTING REPOS & LOCAL SECURITY",
      "f3.title": "Build from scratch or attach any existing local Git repo",
      "f3.desc": "Start fresh with the Next.js + Prisma + Playwright starter, or point HANDY at any local Git repository — changes stay isolated on a dedicated git worktree branch (handy/<taskId>) and never touch main.",
      "f3.b1": "Auto-detects Node/TS, Python, Go, Rust, or reads custom checks from .handy-gate.json",
      "f3.b2": "Review full colorized diffs inside the workbench before merging or opening a PR",
      "f3.b3": "Hardened localhost server with Host/Origin/CSRF checks, CSP iframe sandbox, and symlink guards",
      "f3.tabWt": "Attach Local Git Repo (Worktree)",
      "f3.tabTpl": "Greenfield (Next.js Starter)",
      "f3.s1t": "DNS Rebinding & CSRF Guard",
      "f3.s1d": "Enforces Host / Origin / Sec-Fetch-Site / JSON",
      "f3.s2t": "Sandboxed Prototype Preview",
      "f3.s2d": "iframe sandbox + CSP without allow-same-origin",
      "qs.eye": "QUICK START",
      "qs.title": "Four commands to launch on your machine",
      "qs.desc": "Requires Node.js 22.6+, pnpm, and Git. No API key handy? Click Doctor in the bottom-left corner to run the built-in Mock Demo end to end.",
      "qs.copy": "Copy commands",
      "qs.copied": "Copied ✓",
      "qs.st1t": "Detect your local coding CLIs",
      "qs.st1d": "Automatically discovers installed opencode, claude, or codex CLIs — plus built-in mock mode.",
      "qs.st2t": "Create a task & approve the prototype",
      "qs.st2d": "Describe a feature or point at a local repo, align details, and approve the interactive prototype.",
      "qs.st3t": "Review evidence & embedded preview",
      "qs.st3d": "Enable desktop alerts, inspect 1280/390 previews, workspace diffs, and offline HTML reports.",
    },
  };

  const ROLES = [
    {
      id: "pm",
      avatar: "./assets/avatars/avatar-pm.png",
      zh: { name: "阿规", tag: "产品", full: "阿规 · 产品经理", artifact: "spec.md + ac.json", duty: "拆解需求范围、明确不做清单，输出可机检的 Given/When/Then 验收标准（AC）。", guard: "不直接画界面、不写业务代码，确保范围清晰无歧义。" },
      en: { name: "Spec", tag: "PM", full: "PM · Specification", artifact: "spec.md + ac.json", duty: "Scopes requirements, explicit non-goals, and testable Given/When/Then acceptance criteria.", guard: "Never writes UI or app code — locks clear scope first." },
    },
    {
      id: "ui",
      avatar: "./assets/avatars/avatar-design.png",
      zh: { name: "小彩", tag: "设计", full: "小彩 · 交互与审美", artifact: "prototype.html + tokens", duty: "产出三层设计令牌与单文件可点击 HTML 原型，暂停等你拍板后再进入编码。", guard: "不修改工程源码；遵循 90% 中性面、单主色与克制动效约束。" },
      en: { name: "Craft", tag: "UI", full: "UI · Interactive Prototype", artifact: "prototype.html + tokens", duty: "Produces design tokens and a clickable single-file HTML prototype for human approval.", guard: "Never touches app source; enforces restrained motion and visual hierarchy." },
    },
    {
      id: "arch",
      avatar: "./assets/avatars/avatar-researcher.png",
      zh: { name: "阿构", tag: "架构/CR", full: "阿构 · 架构与只读评审", artifact: "arch.md + cr-report.json", duty: "制定最小代价的数据模型与接口契约；Gate 1 通过后对真实代码做只读 CR。", guard: "CR 阶段严禁修改任何业务源码，只给出可定位行号的 P0~P3 建议。" },
      en: { name: "Arch", tag: "Arch / CR", full: "Architect · Contract & CR", artifact: "arch.md + cr-report.json", duty: "Defines minimal schema/API contracts and performs read-only code review after Gate 1.", guard: "Strictly read-only during CR — outputs P0–P3 findings with exact file locations." },
    },
    {
      id: "eng",
      avatar: "./assets/avatars/avatar-eng.png",
      zh: { name: "阿铁", tag: "工程", full: "阿铁 · 全栈实现", artifact: "workspace + impl-plan.json", duty: "在隔离工作区或 git worktree 落实代码、单测与 E2E，并落盘实现方案 JSON。", guard: "禁止口头完工；空转看门狗实时监控，防止陷入 Edit 死循环烧额度。" },
      en: { name: "Eng", tag: "Engineer", full: "Engineer · Full-Stack", artifact: "workspace + impl-plan.json", duty: "Implements code, unit tests, and E2E inside an isolated workspace or git worktree.", guard: "Zero fake completions; guarded by real-time loop watchdog." },
    },
    {
      id: "qa",
      avatar: "./assets/avatars/avatar-qa.png",
      zh: { name: "小核", tag: "独立 QA", full: "小核 · 上下文隔离 QA", artifact: "qa-report + screenshots", duty: "独立上下文逐条黑盒验收 AC，在 1280px 桌面与 390px 移动视口截屏留痕。", guard: "严禁改动 src/ 与 prisma/，引擎会在阶段结束自动执行 git 越界检查。" },
      en: { name: "QA", tag: "Black-box", full: "QA · Isolated Verification", artifact: "qa-report + screenshots", duty: "Verifies every AC in an isolated context and captures 1280px & 390px screenshots.", guard: "Forbidden from mutating app source — verified automatically via git status." },
    },
    {
      id: "handy",
      avatar: "./assets/avatars/avatar-handy.png",
      zh: { name: "Handy", tag: "总控", full: "Handy · 确定性编排与交付", artifact: "DELIVERY.md + HTML Reports", duty: "负责断点状态机、Gate 1 机器硬门禁、工作区 Diff、离线 HTML 报告与在线预览。", guard: "绝不自动合并 main、绝不静默切换备选模型透支额度。" },
      en: { name: "Handy", tag: "Lead", full: "Handy · Orchestrator", artifact: "DELIVERY.md + HTML Reports", duty: "Drives checkpointed state machine, Gate 1 runner, diffs, offline HTML reports, and preview.", guard: "Never pushes to main or silently burns backup quotas." },
    },
  ];

  const MODE_SNIPPETS = {
    worktree: {
      zh: `# 1. 校验并隔离接入本机任意 Git 仓库
POST /api/repos/inspect  ->  自动识别分支 & 技术栈门禁
git worktree add -b handy/task_20261218 ./runs/.../workspace main

# 2. 仓库根可选声明 .handy-gate.json（零配置则自动识别 Node / Python / Go / Rust）
{
  "stackLabel": "Go Service",
  "commands": [
    { "name": "go_vet",  "command": "go vet ./..." },
    { "name": "go_test", "command": "go test ./..." }
  ]
}
# ✓ main 分支全程零污染，验收 Diff 后由你决定合并或提 PR`,
      en: `# 1. Inspect & attach any existing local Git repository safely
POST /api/repos/inspect  ->  detects branches & Gate 1 stack
git worktree add -b handy/task_20261218 ./runs/.../workspace main

# 2. Optional repo-local .handy-gate.json (or auto-detect Node / Python / Go / Rust)
{
  "stackLabel": "Go Service",
  "commands": [
    { "name": "go_vet",  "command": "go vet ./..." },
    { "name": "go_test", "command": "go test ./..." }
  ]
}
# ✓ Base branch stays untouched; inspect diffs before merging or opening a PR`,
    },
    template: {
      zh: `# 从内置 Next.js + Prisma(SQLite) + Playwright 黄金脚手架起步
templates/golden-nextjs/
├── prisma/schema.prisma      # 本地 SQLite 真实持久化
├── src/app/page.tsx          # App Router + Tailwind + shadcn 基础组件
├── tests/unit/               # Vitest 单元与接口测试
└── tests/e2e/                # Playwright 1280px / 390px 端到端截图验证

# ✓ 交付后在成果页直接启动并内嵌试玩预览（桌面 / 390px 一键切换）`,
      en: `# Greenfield full-stack apps built from templates/golden-nextjs
templates/golden-nextjs/
├── prisma/schema.prisma      # Real local SQLite persistence
├── src/app/page.tsx          # App Router + Tailwind + UI primitives
├── tests/unit/               # Vitest unit & API suite
└── tests/e2e/                # Playwright 1280px & 390px visual checks

# ✓ Launch and play with the live preview directly inside the Delivery tab`,
    },
  };

  let lang = "zh";
  let activeRole = "ui";
  let activeMode = "worktree";

  const $ = (id) => document.getElementById(id);

  function renderI18n() {
    const dict = I18N[lang];
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title =
      lang === "zh"
        ? "HANDY Studio — 本地优先的自治软件交付工作台"
        : "HANDY Studio — Local-First Autonomous Software Delivery Studio";
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key]) el.textContent = dict[key];
    });
    const lb = $("langBtn");
    if (lb) lb.textContent = lang === "zh" ? "EN" : "中文";
    renderRoles();
    renderModeSnippet();
    renderMotionBeatText();
    syncMotionPlayBtn();
  }

  function renderRoles() {
    const tabsEl = $("teamTabs");
    const detailEl = $("roleDetail");
    if (!tabsEl || !detailEl) return;

    tabsEl.innerHTML = ROLES.map((r) => {
      const d = r[lang];
      const on = r.id === activeRole;
      return `<button type="button" class="team-tab ${on ? "on" : ""}" role="tab" aria-selected="${on}" data-role="${r.id}">
        <img src="${r.avatar}" alt="${d.name}" width="38" height="38" />
        <b>${d.name}</b>
        <span>${d.tag}</span>
      </button>`;
    }).join("");

    const cur = ROLES.find((r) => r.id === activeRole) || ROLES[0];
    const d = cur[lang];
    const dutyTitle = lang === "zh" ? "核心职责" : "Responsibility";
    const guardTitle = lang === "zh" ? "硬边界保护" : "Hard Boundary";

    detailEl.innerHTML = `
      <div class="rd-head">
        <div class="rd-title">
          <img src="${cur.avatar}" alt="${d.name}" width="42" height="42" />
          <div>
            <b>${d.full}</b>
            <small>${lang === "zh" ? "点击上方头像切换阶段查看边界" : "Click any specialist above to inspect stage contract"}</small>
          </div>
        </div>
        <span class="rd-art">${d.artifact}</span>
      </div>
      <div class="rd-grid">
        <div class="rd-box">
          <h4>${dutyTitle}</h4>
          <p>${d.duty}</p>
        </div>
        <div class="rd-box guard">
          <h4>${guardTitle}</h4>
          <p>${d.guard}</p>
        </div>
      </div>
    `;
  }

  function renderModeSnippet() {
    const el = $("modeCode");
    if (el) el.textContent = MODE_SNIPPETS[activeMode][lang];
    document.querySelectorAll("[data-mode]").forEach((btn) => {
      const on = btn.getAttribute("data-mode") === activeMode;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", String(on));
    });
  }

  $("teamTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-role]");
    if (!btn) return;
    activeRole = btn.getAttribute("data-role") || "ui";
    renderRoles();
  });

  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeMode = btn.getAttribute("data-mode") || "worktree";
      renderModeSnippet();
    });
  });

  $("langBtn")?.addEventListener("click", () => {
    lang = lang === "zh" ? "en" : "zh";
    try { localStorage.setItem("handy-site-lang", lang); } catch {}
    renderI18n();
  });

  $("themeBtn")?.addEventListener("click", () => {
    const root = document.documentElement;
    root.classList.add("theme-switching");
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("handy-site-theme", next); } catch {}
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.remove("theme-switching"));
  });

  const RAW_QUICKSTART = [
    "git clone https://github.com/freecoooder/handy-studio.git && cd handy-studio",
    "pnpm run setup",
    "pnpm run doctor",
    "pnpm run serve",
  ].join("\n");

  let copyTimer = null;
  $("copyCmdBtn")?.addEventListener("click", async () => {
    const label = $("copyCmdText");
    try {
      await navigator.clipboard.writeText(RAW_QUICKSTART);
      if (label) label.textContent = I18N[lang]["qs.copied"];
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (label) label.textContent = I18N[lang]["qs.copy"];
      }, 1800);
    } catch {
      if (label) label.textContent = "Copy manually";
    }
  });

  // ---------- Hero 6-Beat Motion Choreography Stage ----------
  const MOTION_BEATS = [
    {
      wire: "wire-pm",
      reverse: false,
      doneWires: [],
      doneNodes: [],
      actNode: 0,
      gatesPassed: 0,
      zh: { short: "1 需求", pill: "01 / 06 · 需求契约", title: "阿规锁定 Spec 与 AC 验收矩阵", badge: "spec.md", ok: false, sub: "Given/When/Then · 明确范围与不做清单" },
      en: { short: "1 Spec", pill: "01 / 06 · Contract", title: "PM locks spec & testable AC matrix", badge: "spec.md", ok: false, sub: "Given/When/Then · explicit non-goals locked" },
    },
    {
      wire: "wire-ui",
      reverse: false,
      doneWires: ["wire-pm"],
      doneNodes: [0],
      actNode: 1,
      gatesPassed: 0,
      zh: { short: "2 原型", pill: "02 / 06 · 原型拍板", title: "小彩产出可点击原型，人工拍板通过", badge: "APPROVED ✓", ok: true, sub: "prototype.html · CSP 沙箱预览确认后开工" },
      en: { short: "2 Proto", pill: "02 / 06 · Approval", title: "Clickable prototype approved by human", badge: "APPROVED ✓", ok: true, sub: "prototype.html · sandboxed preview confirmed" },
    },
    {
      wire: "wire-arch",
      reverse: false,
      doneWires: ["wire-pm", "wire-ui"],
      doneNodes: [0, 1],
      actNode: 2,
      gatesPassed: 0,
      zh: { short: "3 架构", pill: "03 / 06 · 最小契约", title: "阿构锁定 Schema 与扁平接口契约", badge: "arch.md", ok: false, sub: "最小文件数原则 · 杜绝过度抽象" },
      en: { short: "3 Arch", pill: "03 / 06 · Minimal Arch", title: "Architect locks schema & flat API contract", badge: "arch.md", ok: false, sub: "Minimal file footprint · zero over-engineering" },
    },
    {
      wire: "wire-eng",
      reverse: false,
      doneWires: ["wire-pm", "wire-ui", "wire-arch"],
      doneNodes: [0, 1, 2],
      actNode: 3,
      gatesPassed: 2,
      zh: { short: "4 编码", pill: "04 / 06 · 隔离实现", title: "阿铁在隔离分支提交代码（看门狗守护）", badge: "#d2018cc", ok: false, sub: "git worktree handy/demo · Loop Watchdog: 0 loops" },
      en: { short: "4 Code", pill: "04 / 06 · Isolated Code", title: "Engineer commits in isolated worktree", badge: "#d2018cc", ok: false, sub: "git worktree handy/demo · Loop Watchdog: 0 loops" },
    },
    {
      wire: "wire-eng",
      reverse: true,
      doneWires: ["wire-pm", "wire-ui", "wire-arch", "wire-eng"],
      doneNodes: [0, 1, 2, 3],
      actNode: 4,
      gatesPassed: 6,
      zh: { short: "5 门禁/CR", pill: "05 / 06 · Gate 1 + CR", title: "确定性硬门禁全绿 + 阿构只读 CR 零阻塞", badge: "6/6 PASS", ok: true, sub: "db · tsc · lint · test · build · e2e · CR 0 P0" },
      en: { short: "5 Gate/CR", pill: "05 / 06 · Gate 1 + CR", title: "Deterministic Gate 1 green + read-only CR", badge: "6/6 PASS", ok: true, sub: "db · tsc · lint · test · build · e2e · CR 0 P0" },
    },
    {
      wire: "wire-qa",
      reverse: true,
      doneWires: ["wire-pm", "wire-ui", "wire-arch", "wire-eng", "wire-qa"],
      doneNodes: [0, 1, 2, 3, 4],
      actNode: 5,
      gatesPassed: 6,
      zh: { short: "6 交付", pill: "06 / 06 · QA & 交付", title: "小核独立黑盒验收通过，生成离线报告包", badge: "DELIVERED ✓", ok: true, sub: "1280px/390px 截图 + 4 份离线 HTML 报告就绪" },
      en: { short: "6 Ship", pill: "06 / 06 · QA & Ship", title: "Isolated QA passed · offline bundle ready", badge: "DELIVERED ✓", ok: true, sub: "1280/390 screenshots + 4 offline HTML reports" },
    },
  ];

  const BEAT_DURATION_MS = 2500;
  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let motionBeat = 0;
  let motionElapsed = 0;
  let motionPlaying = !prefersReducedMotion;
  let motionView = "motion";
  let motionInViewport = true;
  let lastRafTs = 0;

  function syncMotionPlayBtn() {
    const btn = $("msPlayBtn");
    const lbl = $("msPlayLabel");
    const stage = $("motionStage");
    if (btn) btn.setAttribute("aria-pressed", String(!motionPlaying));
    if (lbl) lbl.textContent = I18N[lang][motionPlaying ? "hero.pause" : "hero.play"];
    if (stage) stage.classList.toggle("ms-stage-paused", !motionPlaying);
  }

  function renderMotionBeatText() {
    const b = MOTION_BEATS[motionBeat];
    const copy = b[lang];
    if ($("msStepPill")) $("msStepPill").textContent = copy.pill;
    if ($("msCardTitle")) $("msCardTitle").textContent = copy.title;
    const badgeEl = $("msCardBadge");
    if (badgeEl) {
      badgeEl.textContent = copy.badge;
      badgeEl.className = `ms-card-badge${copy.ok ? " ok" : ""}`;
    }
    if ($("msCardSub")) $("msCardSub").textContent = copy.sub;

    const beatsEl = $("msBeats");
    if (beatsEl) {
      if (beatsEl.children.length !== MOTION_BEATS.length) {
        beatsEl.innerHTML = MOTION_BEATS.map(
          (item, i) => `<button type="button" class="ms-beat" role="tab" data-beat-tab="${i}">
            <span class="ms-beat-track"><i class="ms-beat-fill"></i></span>
            <span class="ms-beat-lbl">${item[lang].short}</span>
          </button>`,
        ).join("");
      } else {
        Array.from(beatsEl.children).forEach((el, i) => {
          const lbl = el.querySelector(".ms-beat-lbl");
          if (lbl) lbl.textContent = MOTION_BEATS[i][lang].short;
        });
      }
      Array.from(beatsEl.children).forEach((el, i) => {
        el.classList.toggle("done", i < motionBeat);
        el.classList.toggle("act", i === motionBeat);
        el.setAttribute("aria-selected", String(i === motionBeat));
        const fill = el.querySelector(".ms-beat-fill");
        if (fill && i !== motionBeat) {
          fill.style.transform = i < motionBeat ? "scaleX(1)" : "scaleX(0)";
        }
      });
    }

    document.querySelectorAll(".ms-wire").forEach((w) => {
      w.classList.toggle("done", b.doneWires.includes(w.id));
      w.classList.toggle("act", w.id === b.wire);
    });
    document.querySelectorAll("#msArena .ms-node").forEach((n) => {
      const idx = Number(n.getAttribute("data-beat"));
      n.classList.toggle("done", b.doneNodes.includes(idx));
      n.classList.toggle("act", idx === b.actNode);
    });
    const chips = Array.from(document.querySelectorAll("#msGates .ms-gchip"));
    chips.forEach((chip, i) => {
      chip.style.transitionDelay = i < b.gatesPassed && motionBeat === 4 ? `${i * 55}ms` : "0ms";
      chip.classList.toggle("pass", i < b.gatesPassed);
    });
  }

  function updatePacketPosition(progress) {
    const packet = $("msPacket");
    const arena = $("msArena");
    const b = MOTION_BEATS[motionBeat];
    const pathEl = document.getElementById(b.wire);
    if (!packet || !arena || !pathEl || typeof pathEl.getTotalLength !== "function") return;
    if (prefersReducedMotion || motionView !== "motion") {
      packet.classList.remove("vis");
      return;
    }
    const flight = Math.min(1, progress / 0.72);
    const eased = 1 - Math.pow(1 - flight, 3);
    const t = b.reverse ? 1 - eased : eased;
    const len = pathEl.getTotalLength();
    const pt = pathEl.getPointAtLength(len * t);
    const x = (pt.x / 600) * arena.clientWidth;
    const y = (pt.y / 250) * arena.clientHeight;
    packet.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    packet.classList.toggle("vis", progress < 0.88);
  }

  function setMotionBeat(idx) {
    motionBeat = ((idx % MOTION_BEATS.length) + MOTION_BEATS.length) % MOTION_BEATS.length;
    motionElapsed = 0;
    renderMotionBeatText();
    updatePacketPosition(0.35);
  }

  function tickMotion(ts) {
    if (!lastRafTs) lastRafTs = ts;
    const dt = Math.min(80, ts - lastRafTs);
    lastRafTs = ts;
    if (motionPlaying && !document.hidden && motionInViewport && motionView === "motion" && !prefersReducedMotion) {
      motionElapsed += dt;
      if (motionElapsed >= BEAT_DURATION_MS) {
        motionBeat = (motionBeat + 1) % MOTION_BEATS.length;
        motionElapsed = 0;
        renderMotionBeatText();
      }
      const p = Math.min(1, motionElapsed / BEAT_DURATION_MS);
      const actFill = document.querySelector(`.ms-beat[data-beat-tab="${motionBeat}"] .ms-beat-fill`);
      if (actFill) actFill.style.transform = `scaleX(${p.toFixed(3)})`;
      updatePacketPosition(p);
    }
    requestAnimationFrame(tickMotion);
  }

  $("msPlayBtn")?.addEventListener("click", () => {
    motionPlaying = !motionPlaying;
    syncMotionPlayBtn();
  });

  $("msArena")?.addEventListener("click", (e) => {
    const node = e.target.closest?.("[data-beat]");
    if (!node) return;
    setMotionBeat(Number(node.getAttribute("data-beat")));
  });

  $("msBeats")?.addEventListener("click", (e) => {
    const tab = e.target.closest?.("[data-beat-tab]");
    if (!tab) return;
    setMotionBeat(Number(tab.getAttribute("data-beat-tab")));
  });

  document.querySelectorAll("[data-hview]").forEach((btn) => {
    btn.addEventListener("click", () => {
      motionView = btn.getAttribute("data-hview") === "shot" ? "shot" : "motion";
      document.querySelectorAll("[data-hview]").forEach((b) => {
        const on = b.getAttribute("data-hview") === motionView;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", String(on));
      });
      if ($("motionStage")) $("motionStage").hidden = motionView !== "motion";
      if ($("heroShotWrap")) $("heroShotWrap").hidden = motionView !== "shot";
    });
  });

  // Gentle once-only scroll reveals & offscreen motion pause
  if (typeof IntersectionObserver !== "undefined") {
    const revObs = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            revObs.unobserve(en.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    document.querySelectorAll(".reveal").forEach((el) => {
      if (prefersReducedMotion) el.classList.add("in");
      else revObs.observe(el);
    });

    const stageEl = $("motionStage");
    if (stageEl) {
      new IntersectionObserver((entries) => {
        motionInViewport = Boolean(entries[0]?.isIntersecting);
      }, { threshold: 0.05 }).observe(stageEl);
    }
  } else {
    document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
  }

  try {
    const saved = localStorage.getItem("handy-site-lang");
    if (saved === "en" || saved === "zh") lang = saved;
  } catch {}

  renderI18n();
  updatePacketPosition(0.35);
  requestAnimationFrame(tickMotion);
})();
