(() => {
  const $ = (id) => document.getElementById(id);

  // Exact HANDY 6-role roster mapped onto our real M0 pipeline stages
  const ROLES = {
    handy: {
      id: "handy",
      n: "你 · Handy",
      du: "总控协调",
      img: "/assets/avatars/avatar-handy.png",
      tool: "sparkles",
      duty: ["生成并锁定任务契约 contract.json", "驱动持久化状态机与断点续跑", "执行 Runtime Gate 1 确定性硬门禁与熔断保护"],
      not: ["不直接写业务代码", "绝不跳过门禁或伪造通过"],
      sk: ["状态机调度", "契约锁定", "硬门禁校验", "交付打包"],
    },
    pm: {
      id: "pm",
      stage: "spec",
      n: "阿规",
      du: "产品",
      img: "/assets/avatars/avatar-pm.png",
      tool: "list-checks",
      duty: ["按 EARS 语法与大厂 PRD 规范收敛 P0/P1 范围、Non-Goals 与边界矩阵", "输出 Given/When/Then 零歧义可机测验收契约 ac.json"],
      not: ["不泄漏表名/API/组件等技术实现", "禁写不可机测的模糊形容词"],
      sk: ["Working Backwards", "EARS语法", "Non-Goals", "边界矩阵", "可机测AC"],
      files: ["artifacts/spec.md", "artifacts/ac.json"],
    },
    ui: {
      id: "ui",
      stage: "ui",
      n: "小彩",
      du: "设计",
      img: "/assets/avatars/avatar-design.png",
      tool: "brush",
      duty: ["输出 3 层设计令牌、全状态规范与可交互 HTML 原型图 prototype.html", "执行 UI Craft + D3 Motion 反 AI 味门禁，支持用户拍板后再开工"],
      not: ["不改业务规则", "不用纯文字空谈布局，必须交可点原型"],
      sk: ["交互原型HTML", "3层Token", "同心圆角", "物理动效", "反AI味门禁"],
      files: ["artifacts/prototype.html", "artifacts/ui-spec.md", "artifacts/design-tokens.json", "artifacts/ui-decisions.json"],
    },
    arch: {
      id: "arch",
      stage: "arch",
      n: "阿构",
      du: "架构",
      img: "/assets/avatars/avatar-researcher.png",
      tool: "book-open",
      duty: ["按 Demo 最小代价原则锁定 1 张 Prisma 模型与 ≤2 个扁平 API 路由", "Gate 1 后对阿铁真实代码执行只读 CR 并用 report-hub 输出评审报告"],
      not: ["严禁过度分层（Service/Repository/碎片路由）", "严禁在 CR 阶段改动任何业务源码"],
      sk: ["最小代价架构", "极简路由", "代码CR报告", "report-hub"],
      files: ["artifacts/arch.md", "artifacts/cr-report.json"],
    },
    eng: {
      id: "eng",
      stage: "implement",
      n: "阿铁",
      du: "工程",
      img: "/assets/avatars/avatar-eng.png",
      tool: "code-xml",
      duty: ["1:1 复用小彩原型，以最小代码行数实现全栈功能与测试", "输出技术实现方案（开发设计/自测验证/上线部署）供 report-hub 编译"],
      not: ["严禁拆 6+ 碎片组件或过度封装", "不能自行宣告验收通过 / 不推 main"],
      sk: ["最小代码行数", "1:1还原原型", "技术实现方案", "精准修复"],
      files: ["artifacts/impl-plan.json", "artifacts/logs/implement-attempt-1.log"],
    },
    qa: {
      id: "qa",
      stage: "qa",
      n: "小核",
      du: "测试",
      img: "/assets/avatars/avatar-qa.png",
      tool: "search-check",
      duty: ["在全新隔离上下文按 ac.json 执行黑盒 Playwright 验收", "核对桌面/移动端真实截图，发现缺陷退回阿铁"],
      not: ["严禁修改 workspace/src/ 或 prisma/ 业务代码", "无证据不得标 pass"],
      sk: ["Playwright E2E", "视觉走查", "qa-report.json"],
      files: ["artifacts/qa-report-round-1.json", "artifacts/gate1-report.json"],
    },
  };

  // Semicircle fan arc order matching the HANDY prototype
  const FAN_ORDER = ["pm", "ui", "arch", "eng", "qa"];
  const STEP_LABELS = [
    { id: "spec", label: "需求" },
    { id: "ui", label: "设计原型" },
    { id: "arch", label: "架构" },
    { id: "implement", label: "开发" },
    { id: "gate1", label: "Gate 1" },
    { id: "cr", label: "代码 CR" },
    { id: "qa", label: "QA 验收" },
    { id: "deliver", label: "交付" },
  ];
  const GATE_NAMES = [
    "db_sync",
    "typecheck",
    "lint",
    "unit_test",
    "build",
    "preview_health",
    "playwright_e2e",
  ];

  let tasks = [];
  let taskListRequest = 0;
  let searchQuery = "";
  let selectedTaskId = null;
  let snapshot = null;
  let selRole = null; // role inspector panel
  let filterRole = null; // chat filter by role
  let rightTab = "chat"; // chat | artifacts | delivery
  let selectedArtifact = null;
  let artifactText = "";
  let sse = null;
  let liveGateChecks = {};
  let prevStatus = null;
  const runCardOpen = new Map();
  const stageCardOpen = new Map();
  const roundCardOpen = new Map();
  const traceCardOpen = new Map();
  const reqCardOpen = new Map();
  const techVerifyOpen = new Map();
  const LAYOUT_FOCUS_KEY = "handy-layout-focus";
  const LAYOUT_RIGHT_W_KEY = "handy-layout-right-w";
  const STATE_TASK_KEY = "handy-selected-task";
  const STATE_TAB_KEY = "handy-right-tab";
  const STATE_FILTER_KEY = "handy-task-filter";
  const STATE_DRAFTS_KEY = "handy-composer-drafts";

  let taskFilter = "all"; // all | active | attention | done | archived
  let artifactsSubMode = "files"; // files | diff
  let diffState = {
    taskId: null,
    scope: "auto",
    commit: "",
    selectedFile: null,
    loading: false,
    error: "",
    data: null,
    requestSeq: 0,
  };
  let draftSaveTimer = null;

  function readDraftMap() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STATE_DRAFTS_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  function currentDraftKey() {
    return composerMode === "new" || !selectedTaskId ? "__new__" : selectedTaskId;
  }
  function persistDraftValue(key, text) {
    if (!key) return;
    try {
      const map = readDraftMap();
      if (text && text.trim()) map[key] = text;
      else delete map[key];
      localStorage.setItem(STATE_DRAFTS_KEY, JSON.stringify(map));
    } catch {}
  }
  function restoreCurrentDraft() {
    const inp = $("inp");
    if (!inp) return;
    const map = readDraftMap();
    const nextVal = map[currentDraftKey()] || "";
    if (inp.value !== nextVal) inp.value = nextVal;
  }
  function clearCurrentDraft() {
    persistDraftValue(currentDraftKey(), "");
  }

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmtTime = (iso) => {
    if (!iso) return "";
    return new Date(iso).toTimeString().slice(0, 5);
  };

  // Official monochrome SVG brand marks sourced from github.com/lobehub/lobe-icons (MIT)
  const MODEL_SVGS = {
    "grok": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815\"></path></svg>",
    "zai": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M12.105 2L9.927 4.953H.653L2.83 2h9.276zM23.254 19.048L21.078 22h-9.242l2.174-2.952h9.244zM24 2L9.264 22H0L14.736 2H24z\"></path></svg>",
    "claude": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z\"></path></svg>",
    "openai": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z\"></path></svg>",
    "kimi": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M21.846 0a1.923 1.923 0 110 3.846H20.15a.226.226 0 01-.227-.226V1.923C19.923.861 20.784 0 21.846 0z\"></path><path d=\"M11.065 11.199l7.257-7.2c.137-.136.06-.41-.116-.41H14.3a.164.164 0 00-.117.051l-7.82 7.756c-.122.12-.302.013-.302-.179V3.82c0-.127-.083-.23-.185-.23H3.186c-.103 0-.186.103-.186.23V19.77c0 .128.083.23.186.23h2.69c.103 0 .186-.102.186-.23v-3.25c0-.069.025-.135.069-.178l2.424-2.406a.158.158 0 01.205-.023l6.484 4.772a7.677 7.677 0 003.453 1.283c.108.012.2-.095.2-.23v-3.06c0-.117-.07-.212-.164-.227a5.028 5.028 0 01-2.027-.807l-5.613-4.064c-.117-.078-.132-.279-.028-.381z\"></path></svg>",
    "deepseek": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z\"></path></svg>",
    "qwen": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M19.713 2.825h-5.907c0-.251-.066-.503-.196-.728L12.819.728A1.46 1.46 0 0 0 11.559 0h-1.58c-.52 0-1 .275-1.26.728l-2.42 4.19a1.45 1.45 0 0 0 0 1.453l.791 1.37c.26.448.74.727 1.26.727h11.36c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-.79-1.37a1.46 1.46 0 0 0-1.26-.728zM.195 9.905l2.951 5.115a1.46 1.46 0 0 0-.531.531l-.791 1.37a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h4.84c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451L5.086 7.083a1.46 1.46 0 0 0-1.26-.728h-1.58c-.52 0-1 .276-1.26.728l-.79 1.37a1.45 1.45 0 0 0 0 1.452m15.888 13.367 2.951-5.115c.217.125.469.196.728.196h1.582c.52 0 1-.275 1.26-.728l.79-1.37a1.45 1.45 0 0 0 0-1.451l-2.42-4.191a1.46 1.46 0 0 0-1.259-.728h-1.582c-.52 0-1 .276-1.259.728l-5.678 9.838a1.45 1.45 0 0 0 0 1.452l.79 1.37c.26.448.74.727 1.26.727h1.582c.52 0 1-.275 1.26-.728z\"></path></svg>",
    "gemini": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z\"></path></svg>"
};

  function modelIconHtml(key, fallbackText) {
    return MODEL_SVGS[key] || esc(fallbackText || "A");
  }

  function modelBadgeInfo(contract, roleId) {
    const ex = contract?.executor || "opencode";
    const m = (roleId && contract?.roleModels?.[roleId]) || contract?.model || ex;
    const low = m.toLowerCase();
    if (low.includes("glm") || low.includes("zhipu") || low.includes("zai")) return { k: "zai", a: "Z", c: "#2563EB", n: m };
    if (low.includes("grok")) return { k: "grok", a: "G", c: "#14161A", n: m };
    if (ex === "claude" || low.includes("claude")) return { k: "claude", a: "C", c: "#D97757", n: m };
    if (ex === "codex" || low.includes("gpt") || low.includes("openai")) return { k: "openai", a: "O", c: "#10A37F", n: m };
    if (low.includes("kimi") || low.includes("moonshot")) return { k: "kimi", a: "K", c: "#1F1F1F", n: m };
    if (low.includes("deepseek")) return { k: "deepseek", a: "D", c: "#4D6BFE", n: m };
    if (low.includes("qwen")) return { k: "qwen", a: "Q", c: "#615CED", n: m };
    if (low.includes("gemini")) return { k: "gemini", a: "G", c: "#1A73E8", n: m };
    if (ex === "mock") return { k: "", a: "M", c: "#6B7080", n: "mock" };
    return { k: "", a: "A", c: "#3B82F6", n: m };
  }

  function miHTML(contract, roleId) {
    const m = modelBadgeInfo(contract, roleId);
    return `<span class="mi" style="background:${m.c}" title="${esc(m.n)}">${modelIconHtml(m.k, m.a)}</span>`;
  }

  const ROLE_SLOT_LABELS = {
    before_spec: "Spec 前 · 调研/数据",
    before_ui: "UI 前 · 文案/内容",
    after_gate1: "Gate 1 后 · 只读审查",
    after_qa: "QA 后 · 运维/交付",
  };
  let customRoleLibrary = [];
  let roleTemplates = [];

  function getRoleMeta(roleId) {
    if (ROLES[roleId]) return ROLES[roleId];
    const fromSnap = (snapshot?.contract?.customRoles || []).find((r) => r.id === roleId);
    const fromLib = customRoleLibrary.find((r) => r.id === roleId);
    const cr = fromSnap || fromLib;
    if (!cr) return ROLES.handy;
    return {
      id: cr.id,
      n: cr.name,
      du: cr.title,
      img: cr.avatar || "/assets/avatars/avatar-researcher.png",
      hue: cr.hue || 0,
      tool: cr.slot === "after_gate1" ? "shield-check" : "sparkles",
      duty: cr.duty || [],
      not: cr.notDuty || [],
      sk: cr.skills || [],
      files: cr.outputFile ? [`artifacts/${cr.outputFile}`] : [],
      isCustom: true,
      slot: cr.slot,
      outputFile: cr.outputFile,
      readOnlyCode: cr.readOnlyCode !== false,
      model: cr.model || "",
    };
  }

  function isStageActive(stageId) {
    const enabled = snapshot?.contract?.enabledStages;
    if (!Array.isArray(enabled) || enabled.length === 0) {
      return snapshot?.state?.stages?.[stageId]?.status !== "skipped";
    }
    return enabled.includes(stageId);
  }

  function getActiveFanOrder() {
    const customs = snapshot?.contract?.customRoles || [];
    const bySlot = (slot) => customs.filter((r) => r.slot === slot).map((r) => r.id);
    const order = [];
    order.push(...bySlot("before_spec"));
    if (isStageActive("spec")) order.push("pm");
    order.push(...bySlot("before_ui"));
    if (isStageActive("ui")) order.push("ui");
    if (isStageActive("arch") || isStageActive("cr")) order.push("arch");
    if (isStageActive("implement")) order.push("eng");
    order.push(...bySlot("after_gate1"));
    if (isStageActive("qa")) order.push("qa");
    order.push(...bySlot("after_qa"));
    return order.length ? order : FAN_ORDER;
  }

  async function refreshRoleLibrary() {
    try {
      const data = await api("/api/roles");
      customRoleLibrary = data.customRoles || [];
      roleTemplates = data.templates || [];
    } catch {
      // ignore
    }
  }

  let modelCatalog = {
    source: "fallback",
    defaultModel: "anthropic/claude-sonnet-4-5",
    models: [
      { id: "anthropic/claude-sonnet-4-5", provider: "anthropic", group: "anthropic", name: "claude-sonnet-4-5", family: "claude" },
      { id: "openai/gpt-5", provider: "openai", group: "openai", name: "gpt-5", family: "openai" },
      { id: "google/gemini-2.5-pro", provider: "google", group: "google", name: "gemini-2.5-pro", family: "gemini" },
      { id: "deepseek/deepseek-chat", provider: "deepseek", group: "deepseek", name: "deepseek-chat", family: "deepseek" },
    ],
    providers: ["anthropic", "openai", "google", "deepseek"],
    groups: [],
    defaultFallbackPool: ["anthropic/claude-sonnet-4-5", "openai/gpt-5", "google/gemini-2.5-pro"],
  };

  let doctorReport = null;

  const FAMILY_STYLE = {
    grok: { k: "grok", a: "G", c: "#14161A", org: "xAI" },
    zai: { k: "zai", a: "Z", c: "#2563EB", org: "Z.ai" },
    claude: { k: "claude", a: "C", c: "#D97757", org: "Anthropic" },
    openai: { k: "openai", a: "O", c: "#10A37F", org: "OpenAI" },
    kimi: { k: "kimi", a: "K", c: "#1F1F1F", org: "Moonshot" },
    deepseek: { k: "deepseek", a: "D", c: "#4D6BFE", org: "DeepSeek" },
    qwen: { k: "qwen", a: "Q", c: "#615CED", org: "Qwen" },
    gemini: { k: "gemini", a: "G", c: "#4285F4", org: "Google" },
    other: { k: "", a: "M", c: "#6B7080", org: "Model" },
  };

  function getCatalogModels() {
    if (Array.isArray(modelCatalog.models) && modelCatalog.models.length) return modelCatalog.models;
    if (Array.isArray(modelCatalog.allModels) && modelCatalog.allModels.length) return modelCatalog.allModels;
    return [];
  }

  function shortModelLabel(id) {
    const s = String(id || "");
    const parts = s.split("/").filter(Boolean);
    return parts.length >= 2 ? parts.slice(-2).join("/") : s;
  }

  function getCatalogGroups() {
    if (Array.isArray(modelCatalog.groups) && modelCatalog.groups.length) return modelCatalog.groups;
    const map = new Map();
    for (const m of getCatalogModels()) {
      const g = m.group || m.provider || "models";
      if (!map.has(g)) map.set(g, []);
      map.get(g).push(m);
    }
    return [...map.entries()].map(([group, models]) => ({ group, models }));
  }

  function buildModelSelectHtml({ prefixExecutor = false, selectedValue = "", excludeValue = "", includeHighVariant = false } = {}) {
    const groups = getCatalogGroups();
    const seen = new Set();
    let html = "";
    for (const grp of groups) {
      const opts = [];
      for (const m of grp.models || []) {
        const val = prefixExecutor ? `opencode|${m.id}` : m.id;
        if (val === excludeValue || seen.has(val)) continue;
        seen.add(val);
        const label = prefixExecutor ? `opencode · ${shortModelLabel(m.id)}` : m.id;
        opts.push(`<option value="${esc(val)}" ${val === selectedValue ? "selected" : ""}>${esc(label)}</option>`);
        if (includeHighVariant && /grok|glm|kimi|gpt|claude/i.test(m.id)) {
          const highVal = prefixExecutor ? `opencode|${m.id}#high` : `${m.id}#high`;
          if (highVal !== excludeValue && !seen.has(highVal)) {
            seen.add(highVal);
            opts.push(`<option value="${esc(highVal)}" ${highVal === selectedValue ? "selected" : ""}>${esc(highVal)}</option>`);
          }
        }
      }
      if (opts.length) {
        html += `<optgroup label="${esc(grp.group)}">${opts.join("")}</optgroup>`;
      }
    }
    if (prefixExecutor) {
      const cliOpts = [
        { val: "claude|", label: "claude CLI" },
        { val: "codex|", label: "codex CLI" },
      ].filter((c) => c.val !== excludeValue);
      if (cliOpts.length) {
        html += `<optgroup label="其他执行器">${cliOpts.map((c) => `<option value="${esc(c.val)}" ${c.val === selectedValue ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</optgroup>`;
      }
    }
    if (selectedValue && selectedValue !== excludeValue && !seen.has(selectedValue)) {
      html = `<option value="${esc(selectedValue)}" selected>${esc(selectedValue)}</option>` + html;
    }
    return html;
  }

  const EXECUTOR_OPTIONS = [
    { value: "opencode", label: "opencode", tag: "多模型", tagTone: "brand", sub: "自动发现本机全部 Provider 模型并支持故障回退" },
    { value: "claude", label: "claude", tag: "CLI", tagTone: "muted", sub: "使用本机 Anthropic Claude Code CLI" },
    { value: "codex", label: "codex", tag: "CLI", tagTone: "muted", sub: "使用本机 OpenAI Codex CLI" },
    { value: "mock", label: "mock", tag: "演示", tagTone: "muted", sub: "无需 API Key，快速体验原型与真实 Gate 1" },
  ];
  let execMenuHi = 0;
  let modelMenuHi = -1;
  let modelMenuFilterActive = false;
  let suppressModelFocusOpen = false;

  function positionFloatingMenu(menuEl, anchorEl) {
    if (!menuEl || !anchorEl) return;
    const ar = anchorEl.getBoundingClientRect();
    const pad = 12;
    const width = Math.min(window.innerWidth - pad * 2, Math.max(ar.width, menuEl.classList.contains("cmenu-models") ? 286 : 244));
    let left = ar.left;
    if (left + width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - width - pad);
    const spaceBelow = window.innerHeight - ar.bottom - pad;
    const spaceAbove = ar.top - pad;
    const maxH = Math.min(272, Math.max(150, Math.max(spaceBelow, spaceAbove) - 8));
    menuEl.style.width = `${Math.round(width)}px`;
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.maxHeight = `${Math.round(maxH)}px`;
    if (spaceBelow < 180 && spaceAbove > spaceBelow) {
      menuEl.dataset.side = "top";
      menuEl.style.top = "auto";
      menuEl.style.bottom = `${Math.round(window.innerHeight - ar.top + 6)}px`;
    } else {
      menuEl.dataset.side = "bottom";
      menuEl.style.bottom = "auto";
      menuEl.style.top = `${Math.round(ar.bottom + 6)}px`;
    }
  }

  function syncNewTaskPickerUi() {
    const execVal = $("executorSelect")?.value || "opencode";
    const modelVal = ($("modelInput")?.value || "").trim();
    const execDef = EXECUTOR_OPTIONS.find((o) => o.value === execVal) || EXECUTOR_OPTIONS[0];
    const valEl = $("execSelectVal");
    if (valEl) {
      valEl.innerHTML = `<span class="csel-name">${esc(execDef.label)}</span>${execDef.tag ? `<span class="csel-tag ${execDef.tagTone === "muted" ? "muted-tag" : ""}">${esc(execDef.tag)}</span>` : ""}`;
    }
    const badgeEl = $("modelComboBadge");
    if (badgeEl) {
      const info = modelBadgeInfo({ executor: execVal, model: modelVal || execVal });
      badgeEl.style.background = info.c;
      badgeEl.innerHTML = modelIconHtml(info.k, info.a);
      badgeEl.title = info.n || execVal;
    }
    const mi = $("modelInput");
    if (mi) {
      mi.placeholder =
        execVal === "mock"
          ? "mock 模式无需指定模型"
          : execVal === "claude" || execVal === "codex"
            ? "留空使用 CLI 默认模型，或填自定义 model ID"
            : "搜索或输入 provider/model";
    }
    $("modelPresetRow")?.querySelectorAll("[data-preset]").forEach((btn) => {
      const [ex, mod] = (btn.dataset.preset || "").split("|");
      const active = ex === execVal && (mod || "") === modelVal;
      btn.classList.toggle("on", active);
    });
  }

  function closeExecMenu(restoreFocus = false) {
    const menu = $("execMenu");
    const btn = $("execSelectBtn");
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    btn?.setAttribute("aria-expanded", "false");
    if (restoreFocus) btn?.focus({ preventScroll: true });
  }

  function closeModelMenu(restoreFocus = false) {
    const menu = $("modelMenu");
    const box = $("modelCombo");
    const inp = $("modelInput");
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    modelMenuFilterActive = false;
    box?.classList.remove("open");
    inp?.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      suppressModelFocusOpen = true;
      inp?.focus({ preventScroll: true });
      requestAnimationFrame(() => { suppressModelFocusOpen = false; });
    }
  }

  function closeNewTaskMenus() {
    closeExecMenu(false);
    closeModelMenu(false);
  }

  function renderExecMenu() {
    const menu = $("execMenu");
    if (!menu) return;
    const cur = $("executorSelect")?.value || "opencode";
    menu.innerHTML = EXECUTOR_OPTIONS.map((opt, idx) => `
      <button type="button" class="cmenu-opt ${opt.value === cur ? "on" : ""} ${idx === execMenuHi ? "hi" : ""}" role="option" aria-selected="${opt.value === cur}" data-exec-val="${esc(opt.value)}">
        <span class="cmenu-opt-body">
          <span class="cmenu-opt-hd"><b>${esc(opt.label)}</b>${opt.tag ? `<span class="csel-tag ${opt.tagTone === "muted" ? "muted-tag" : ""}">${esc(opt.tag)}</span>` : ""}</span>
          <span class="cmenu-opt-sub">${esc(opt.sub)}</span>
        </span>
        <svg class="cmenu-chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
      </button>
    `).join("");
    menu.querySelectorAll("[data-exec-val]").forEach((btn) => {
      btn.onmousedown = (e) => e.preventDefault();
      btn.onclick = () => selectExecutorValue(btn.dataset.execVal);
    });
  }

  function selectExecutorValue(val) {
    const sel = $("executorSelect");
    if (sel) sel.value = val;
    if (val === "mock" || val === "claude" || val === "codex") {
      if ($("modelInput")) $("modelInput").value = "";
    } else if (val === "opencode" && !$("modelInput")?.value?.trim()) {
      if ($("modelInput")) $("modelInput").value = modelCatalog.defaultModel || "";
    }
    syncNewTaskPickerUi();
    closeExecMenu(true);
  }

  function openExecMenu() {
    closeModelMenu(false);
    const menu = $("execMenu");
    const btn = $("execSelectBtn");
    if (!menu || !btn) return;
    const cur = $("executorSelect")?.value || "opencode";
    execMenuHi = Math.max(0, EXECUTOR_OPTIONS.findIndex((o) => o.value === cur));
    renderExecMenu();
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    positionFloatingMenu(menu, btn);
  }

  function getFilteredModelEntries() {
    const all = getCatalogModels();
    const q = modelMenuFilterActive ? ($("modelInput")?.value || "").trim().toLowerCase() : "";
    if (!q) return all;
    return all.filter((m) =>
      m.id.toLowerCase().includes(q) ||
      m.name.toLowerCase().includes(q) ||
      m.group.toLowerCase().includes(q),
    );
  }

  function renderModelMenu() {
    const menu = $("modelMenu");
    if (!menu) return;
    const cur = ($("modelInput")?.value || "").trim();
    const fullList = getFilteredModelEntries();
    if (!fullList.length) {
      menu.innerHTML = cur
        ? `<div class="cmenu-empty">未在目录中匹配到模型，按回车将直接使用 <code>${esc(cur)}</code></div>`
        : `<div class="cmenu-empty">暂无已发现模型，点右上角「同步」或直接输入 provider/model</div>`;
      modelMenuHi = -1;
      return;
    }
    const MAX_VISIBLE = 80;
    let list = fullList.slice(0, MAX_VISIBLE);
    if (cur && !list.some((m) => m.id === cur)) {
      const curMatch = fullList.find((m) => m.id === cur);
      if (curMatch) list = [curMatch, ...list.slice(0, MAX_VISIBLE - 1)];
    }
    if (modelMenuHi >= list.length) modelMenuHi = list.length - 1;
    const groups = new Map();
    for (const m of list) {
      if (!groups.has(m.group)) groups.set(m.group, []);
      groups.get(m.group).push(m);
    }
    let idx = 0;
    let html = "";
    for (const [grp, items] of groups.entries()) {
      html += `<div class="cmenu-grp">${esc(grp)}</div>`;
      for (const m of items) {
        const isSel = m.id === cur;
        const isHi = idx === modelMenuHi;
        const badge = modelBadgeInfo({ executor: "opencode", model: m.id });
        html += `
          <button type="button" class="cmenu-opt ${isSel ? "on" : ""} ${isHi ? "hi" : ""}" role="option" aria-selected="${isSel}" data-model-id="${esc(m.id)}" data-opt-idx="${idx}">
            <span class="combo-badge" style="background:${badge.c}">${modelIconHtml(badge.k, badge.a)}</span>
            <span class="cmenu-opt-body">
              <span class="cmenu-opt-hd"><b class="mono">${esc(m.name)}</b></span>
              <span class="cmenu-opt-sub mono">${esc(m.id)}</span>
            </span>
            <svg class="cmenu-chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
          </button>`;
        idx += 1;
      }
    }
    if (fullList.length > list.length) {
      html += `<div class="cmenu-empty">已展示前 ${list.length} / ${fullList.length} 个模型，输入关键字实时过滤全部</div>`;
    }
    menu.innerHTML = html;
    menu.querySelectorAll("[data-model-id]").forEach((btn) => {
      btn.onmousedown = (e) => e.preventDefault();
      btn.onclick = () => selectModelValue(btn.dataset.modelId);
    });
  }

  function selectModelValue(modelId) {
    if ($("modelInput")) $("modelInput").value = modelId;
    if ($("executorSelect") && $("executorSelect").value === "mock") {
      $("executorSelect").value = "opencode";
    }
    syncNewTaskPickerUi();
    closeModelMenu(true);
  }

  function openModelMenu(filterMode = false) {
    closeExecMenu(false);
    const menu = $("modelMenu");
    const box = $("modelCombo");
    const inp = $("modelInput");
    if (!menu || !box || !inp) return;
    modelMenuFilterActive = Boolean(filterMode);
    const list = getFilteredModelEntries();
    const cur = (inp.value || "").trim();
    const curIdx = list.findIndex((m) => m.id === cur);
    modelMenuHi = curIdx >= 0 ? curIdx : (list.length ? 0 : -1);
    renderModelMenu();
    menu.hidden = false;
    box.classList.add("open");
    inp.setAttribute("aria-expanded", "true");
    positionFloatingMenu(menu, box);
    const activeEl = menu.querySelector(".cmenu-opt.on, .cmenu-opt.hi");
    activeEl?.scrollIntoView({ block: "nearest" });
  }

  function syncModelCatalogUi() {
    const rmSel = $("resumeModel");
    const catalogModels = getCatalogModels();
    if (rmSel) {
      const prev = rmSel.value || `opencode|${modelCatalog.defaultModel}`;
      rmSel.innerHTML = buildModelSelectHtml({ prefixExecutor: true, selectedValue: prev });
    }
    const presetRow = $("modelPresetRow");
    if (presetRow) {
      const picks = (modelCatalog.defaultFallbackPool?.length ? modelCatalog.defaultFallbackPool : catalogModels.map((m) => m.id)).slice(0, 5);
      const count = catalogModels.length;
      const srcLabel = modelCatalog.source === "opencode_cli" ? `已同步 ${count} 个可用模型` : "快捷模型";
      presetRow.innerHTML = `<span class="muted" style="font-size:11.5px">${srcLabel}：</span>` +
        picks.map((id) => `<button type="button" class="pchip" data-preset="opencode|${esc(id)}" title="${esc(id)}">${esc(shortModelLabel(id))}</button>`).join("") +
        `<button type="button" class="pchip" data-preset="claude|">claude</button>` +
        `<button type="button" class="pchip" data-preset="mock|">mock</button>`;
    }
    const mi = $("modelInput");
    if (mi && $("executorSelect")?.value === "opencode") {
      const cur = (mi.value || "").trim();
      const exists = catalogModels.some((m) => m.id === cur);
      if (!cur || !exists) mi.value = modelCatalog.defaultModel || "";
    }
    syncNewTaskPickerUi();
    if (!$("modelMenu")?.hidden) renderModelMenu();
    if (snapshot) {
      $("taskRecovery").dataset.signature = "";
      renderTaskStatus();
      syncComposerUi();
      if (selRole && $("panel")?.classList.contains("open")) openPanel(selRole);
    }
    if ($("roleWiz")?.classList.contains("open")) {
      rwRenderPickers();
      rwSyncPreview();
    }
  }

  async function refreshModelCatalog(force = false) {
    try {
      const data = await api(`/api/models${force ? "?refresh=1" : ""}`);
      const list = Array.isArray(data.models) ? data.models : [];
      if (list.length) {
        modelCatalog = data;
        syncModelCatalogUi();
        if (force) showToast(`已同步 ${list.length} 个可用模型`);
      }
    } catch (err) {
      if (force) showToast(`同步模型失败：${err.message}`);
    }
  }

  function renderDoctorUi() {
    const dot = $("doctorDot");
    const pill = $("doctorSummaryPill");
    const body = $("doctorBody");
    if (!doctorReport) return;
    const tone = !doctorReport.ready ? "bad" : doctorReport.hasRealExecutor ? "ok" : "warn";
    if (dot) dot.className = `doc-dot ${tone}`;
    if (pill) {
      pill.textContent = !doctorReport.ready
        ? "缺少基础依赖"
        : doctorReport.hasRealExecutor
          ? `已就绪 · 推荐 ${doctorReport.recommendedExecutor}`
          : "仅演示模式可用";
    }
    if (!body) return;
    const checksHtml = (doctorReport.checks || [])
      .map((c) => {
        const pCls = c.ok ? "ok" : c.optional ? "muted" : "bad";
        const pTxt = c.ok ? "正常" : c.optional ? "可选" : "需修复";
        return `<div class="doctor-row">
          <div class="doctor-row-main">
            <div class="doctor-row-title">${esc(c.label)}</div>
            <div class="doctor-row-detail">${esc(c.detail)}</div>
            ${c.hint ? `<div class="doctor-row-hint">${esc(c.hint)}</div>` : ""}
          </div>
          <span class="doctor-pill ${pCls}">${pTxt}</span>
        </div>`;
      })
      .join("");
    const execHtml = (doctorReport.executors || [])
      .map((ex) => {
        const isRec = ex.kind === doctorReport.recommendedExecutor;
        const pCls = ex.available ? (isRec ? "ok" : "muted") : "warn";
        const pTxt = ex.available ? (isRec ? "推荐" : "可用") : "未安装";
        return `<div class="doctor-row">
          <div class="doctor-row-main">
            <div class="doctor-row-title mono">${esc(ex.kind)}</div>
            <div class="doctor-row-detail">${esc(ex.path || (ex.kind === "mock" ? "built-in" : "未在 PATH 中找到"))}</div>
            <div class="doctor-row-hint">${esc(ex.hint)}</div>
          </div>
          <span class="doctor-pill ${pCls}">${pTxt}</span>
        </div>`;
      })
      .join("");
    body.innerHTML = `
      <div class="doctor-sec">
        <h4>运行环境依赖</h4>
        <div class="doctor-grid">${checksHtml}</div>
      </div>
      <div class="doctor-sec">
        <h4>编程执行器（Bring Your Own CLI）</h4>
        <div class="doctor-grid">${execHtml}</div>
      </div>`;
  }

  async function refreshDoctor(applyDefaultExecutor = false) {
    try {
      doctorReport = await api("/api/doctor");
      renderDoctorUi();
      if (applyDefaultExecutor && doctorReport?.recommendedExecutor && $("executorSelect")) {
        const rec = doctorReport.recommendedExecutor;
        $("executorSelect").value = rec;
        if ($("modelInput")) {
          $("modelInput").value = rec === "opencode" ? (modelCatalog.defaultModel || "") : "";
        }
        syncNewTaskPickerUi();
        syncComposerUi();
      }
    } catch {
      // ignore doctor fetch errors on offline preview
    }
  }

  const DESKTOP_NOTIFY_KEY = "handy-desktop-notify";
  let deliveryPreviewViewport = "desktop";
  let deliveryPreviewOpen = true;
  let lastNotifiedTransition = "";

  function isDesktopNotifyEnabled() {
    try {
      return localStorage.getItem(DESKTOP_NOTIFY_KEY) === "1" && typeof Notification !== "undefined" && Notification.permission === "granted";
    } catch {
      return false;
    }
  }

  function syncNotifyBtnUi() {
    const btn = $("notifyToggleBtn");
    if (!btn) return;
    const on = isDesktopNotifyEnabled();
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", String(on));
    btn.title = on
      ? "桌面提醒已开启（原型待拍板 / 交付完成 / 空转熔断）"
      : "开启桌面提醒（原型待拍板 / 交付完成 / 空转熔断）";
  }

  async function toggleDesktopNotify() {
    if (typeof Notification === "undefined") {
      showToast("当前浏览器不支持原生桌面通知");
      return;
    }
    if (isDesktopNotifyEnabled()) {
      try { localStorage.setItem(DESKTOP_NOTIFY_KEY, "0"); } catch {}
      syncNotifyBtnUi();
      showToast("已关闭桌面提醒");
      return;
    }
    let perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
    }
    if (perm !== "granted") {
      showToast("浏览器未授予通知权限，可在地址栏权限设置中开启");
      syncNotifyBtnUi();
      return;
    }
    try { localStorage.setItem(DESKTOP_NOTIFY_KEY, "1"); } catch {}
    syncNotifyBtnUi();
    showToast("已开启桌面提醒（切到后台也能收到待拍板/交付/熔断通知）");
  }

  function sendDesktopNotification(title, body, taskId) {
    if (!isDesktopNotifyEnabled() || !document.hidden) return;
    const key = `${taskId || ""}:${title}:${body}`;
    if (lastNotifiedTransition === key) return;
    lastNotifiedTransition = key;
    try {
      const n = new Notification(title, { body, tag: `handy-${taskId || "status"}` });
      n.onclick = () => {
        window.focus();
        if (taskId && taskId !== selectedTaskId) selectTask(taskId);
        n.close();
      };
    } catch {
      // ignore browser notification errors
    }
  }

  const DELIVERY_STAGE_LABELS = {
    spec: "需求规格",
    ui: "交互原型",
    arch: "技术架构",
    implement: "代码实现",
    gate1: "Gate 1 门禁",
    cr: "代码评审",
    qa: "独立 QA",
    deliver: "交付打包",
  };
  const MODAL_DIALOG_IDS = ["glossModal", "doctorModal", "newModal", "roleWiz", "lightbox"];

  function bindModalDismiss(modalId, ...closeIds) {
    const modal = $(modalId);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModalDialog(modalId);
      });
    }
    for (const cid of closeIds) {
      $(cid)?.addEventListener("click", () => closeModalDialog(modalId));
    }
  }

  function formatDurationMs(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return "-";
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const sec = ms / 1000;
    if (sec < 60) return `${sec.toFixed(1)}s`;
    const m = Math.floor(sec / 60);
    const rem = Math.round(sec % 60);
    return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  }

  function openDoctorModal() {
    openModalDialog("doctorModal", $("doctorRefreshBtn"));
    refreshDoctor(false);
  }

  function avaHTML(imgSrc, hue = 0) {
    const style = hue ? ` style="filter:hue-rotate(${hue}deg)"` : "";
    return `<span class="wig"><span class="ava"><img alt="" src="${imgSrc}"${style}></span></span>`;
  }

  function fxHTML(roleId, status) {
    if (status === "think") return `<span class="fx bub"><i></i><i></i><i></i></span>`;
    if (status === "run") return `<span class="fx tool"><i data-lucide="${getRoleMeta(roleId)?.tool || "sparkles"}"></i></span>`;
    if (status === "wait") return `<span class="fx zz">…</span>`;
    return "";
  }

  const modalTriggerMap = new Map();
  let panelTriggerEl = null;

  function openModalDialog(id, focusEl = null) {
    const el = $(id);
    if (!el) return;
    if (!el.classList.contains("open")) {
      const active = document.activeElement;
      if (active && active !== document.body && !el.contains(active)) {
        modalTriggerMap.set(id, active);
      } else {
        modalTriggerMap.delete(id);
      }
    }
    el.classList.add("open");
    if (focusEl && typeof focusEl.focus === "function") {
      requestAnimationFrame(() => focusEl.focus({ preventScroll: true }));
    }
  }

  function closeModalDialog(id, restoreFocus = true) {
    if (id === "newModal") closeNewTaskMenus();
    const el = $(id);
    if (!el || !el.classList.contains("open")) return;
    const focusWasInside = el.contains(document.activeElement) || document.activeElement === document.body;
    el.classList.remove("open");
    const trigger = modalTriggerMap.get(id);
    modalTriggerMap.delete(id);
    if (restoreFocus && focusWasInside && trigger && document.contains(trigger) && typeof trigger.focus === "function") {
      requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
    }
  }

  function showToast(subText) {
    const el = $("toast");
    $("toastSub").textContent = subText;
    el.classList.add("show");
    clearTimeout(el._tm);
    el._tm = setTimeout(() => el.classList.remove("show"), 4500);
  }

  function setSseState(ok, text, dotColor) {
    $("sseDot").style.background = dotColor || (ok ? "var(--page-ok)" : "var(--page-bad)");
    $("sseLabel").textContent = text;
  }

  async function api(url, opts) {
    const res = await fetch(url, opts);
    if (!res.ok) {
      const text = await res.text();
      let message = text;
      try { message = JSON.parse(text).error || text; } catch { /* Plain-text errors stay readable. */ }
      throw new Error(message || `请求未完成（HTTP ${res.status}）`);
    }
    return res.json();
  }

  // ---------- Plain-Language Glossary & Tea-Break Micro Tips ----------
  const GLOSS_CAT_LABEL = {
    design: "设计词汇",
    eng: "工程词汇",
    pm: "产品词汇",
  };

  const GLOSSARY = [
    // Design
    {
      id: "skeleton",
      cat: "design",
      term: "骨架屏",
      aliases: ["骨架屏", "Skeleton", "Shimmer"],
      plain: "数据加载时先按布局占好灰色块，加载完原位顶上，看着比干转圈好很多。",
      why: "小彩规范：超过 200ms 的等待优先用同构骨架占位",
      stages: ["ui", "implement"],
    },
    {
      id: "tabular-nums",
      cat: "design",
      term: "tabular-nums",
      aliases: ["tabular-nums", "等宽数字"],
      plain: "让数字 0~9 占一样宽的位置，倒计时跳动或列表比价格时，整列数字稳稳对齐不左右乱晃。",
      why: "价格、进度、计数场景默认开启",
      stages: ["ui", "implement"],
    },
    {
      id: "empty-states",
      cat: "design",
      term: "双空态",
      aliases: ["双空态", "首用空态", "筛选空态", "空状态", "空态"],
      plain: "区分「第一次来还啥都没有」和「搜完没找到匹配项」两种空白画面，分别给出顺手的下一步引导，不让页面干瞪眼。",
      why: "避免把用户晾在空白屏幕前",
      stages: ["spec", "ui", "qa"],
    },
    {
      id: "container-query",
      cat: "design",
      term: "容器查询",
      aliases: ["容器查询", "container query", "@container"],
      plain: "组件不再死盯整个屏幕多宽，而是看自己所在的卡片或侧栏有多宽来自动换排版，塞到小窗口也不会挤变形。",
      why: "让 390px 预览与真机共用同一套排版规则",
      stages: ["ui", "implement"],
    },
    {
      id: "reduced-motion",
      cat: "design",
      term: "减弱动态效果",
      aliases: ["prefers-reduced-motion", "减弱动态效果"],
      plain: "尊重系统里开启「减弱动态」的设置，自动把滑动和弹跳动效关掉或变轻，防止看久了眩晕。",
      why: "小彩动效必检项，兼顾顺滑与舒适",
      stages: ["ui", "implement"],
    },
    {
      id: "drawer",
      cat: "design",
      term: "详情抽屉",
      aliases: ["详情抽屉", "侧边抽屉", "抽屉"],
      plain: "从屏幕右侧滑出来的详情面板，看完关掉还停在原来的列表位置，不用来回跳页面、也不丢刚才的筛选条件。",
      why: "高频浏览列表时的默认详情承载形态",
      stages: ["spec", "ui"],
    },
    {
      id: "concentric-radius",
      cat: "design",
      term: "同心圆角",
      aliases: ["同心圆角"],
      plain: "外框圆角比里面那层卡片的圆角刚好大出一个边距的厚度，贴在一起时拐角曲线严丝合缝，看着更精致。",
      why: "卡片嵌套不显粗糙的小细节",
      stages: ["ui"],
    },
    {
      id: "above-fold",
      cat: "design",
      term: "首屏",
      aliases: ["首屏"],
      plain: "网页刚打开、还没往下滚时眼睛第一眼看到的区域；核心信息和主要操作得直接摆在这里。",
      why: "一打开就知道这页干嘛用、能点哪儿",
      stages: ["spec", "ui"],
    },
    {
      id: "visual-hierarchy",
      cat: "design",
      term: "视觉层级",
      aliases: ["视觉层级", "信息层级"],
      plain: "用字号大小、颜色深浅和留白拉开主次，让眼睛自然先看重点，再扫辅助信息，不用在一堆同号文字里费劲找。",
      why: "90% 中性面 + 单主色点亮核心动作",
      stages: ["ui"],
    },
    {
      id: "hit-area",
      cat: "design",
      term: "触控热区",
      aliases: ["触控热区", "热区"],
      plain: "按钮实际能点中的有效范围；即使图标画得小巧，背后留足手指好点的范围，才不会老点偏。",
      why: "移动端与小图标按钮体验保障",
      stages: ["ui", "qa"],
    },
    {
      id: "contrast",
      cat: "design",
      term: "色彩对比度",
      aliases: ["色彩对比度", "对比度", "WCAG"],
      plain: "文字和背景颜色的明暗反差够不够大；反差够，强光下或深色模式里字都清清楚楚不费眼。",
      why: "深浅双主题下的基础可读性底线",
      stages: ["ui", "qa"],
    },
    {
      id: "design-tokens",
      cat: "design",
      term: "设计令牌",
      aliases: ["design-tokens", "Design Tokens", "设计令牌"],
      plain: "把主色、字号、圆角、间距统一收进一份字典里；以后想微调整体风格，改这一处，全站自动同步不漏改。",
      why: "小彩先定 design-tokens.json，阿铁直接照用",
      stages: ["ui", "arch", "implement"],
    },
    {
      id: "responsive",
      cat: "design",
      term: "响应式断点",
      aliases: ["响应式断点", "响应式", "390px", "1280px"],
      plain: "给电脑大屏和手机小屏分别设好布局切换点，宽屏左右分栏、窄屏自动单列，不出现横向拖动条。",
      why: "小核 QA 必测 1280px 桌面与 390px 移动双视口",
      stages: ["ui", "qa"],
    },
    // Engineering
    {
      id: "gate1",
      cat: "eng",
      term: "Gate 1 硬门禁",
      aliases: ["Gate 1", "硬门禁", "确定性门禁"],
      plain: "代码写完不能光靠嘴说「好了」，必须由机器真刀真枪跑完类型检查、编译、启动服务和浏览器测试，全绿才放行。",
      why: "HANDY 交付底线：拿机器结果说话",
      stages: ["implement", "gate1"],
    },
    {
      id: "playwright",
      cat: "eng",
      term: "Playwright E2E",
      aliases: ["Playwright E2E", "Playwright", "E2E"],
      plain: "自动打开一个真正的浏览器，像真人一样点按钮、填表单、刷页面并截屏，确认整个链路真能跑通且控制台零报错。",
      why: "醒来验货包里的真实截图就是它拍的",
      stages: ["gate1", "qa"],
    },
    {
      id: "idempotent",
      cat: "eng",
      term: "幂等",
      aliases: ["幂等"],
      plain: "同一个初始化或提交动作不小心执行一次还是十次，结果都一样干净，不会造出一堆重复数据。",
      why: "预置种子数据与表单提交防重复必备",
      stages: ["arch", "implement", "cr"],
    },
    {
      id: "zero-hallucination",
      cat: "eng",
      term: "零幻觉校验",
      aliases: ["零幻觉校验", "零幻觉", "0 幻觉"],
      plain: "不听模型自己拍胸脯保证，一切结论必须拿真实的终端日志、构建结果和浏览器截图作证。",
      why: "杜绝「模型说改好了其实根本起不来」",
      stages: ["gate1", "qa", "deliver"],
    },
    {
      id: "resume",
      cat: "eng",
      term: "断点续跑",
      aliases: ["断点续跑", "增量续写"],
      plain: "哪一步卡住或临时切了模型，重新启动时会跳过已经写好的文件，从断开的那一步接着干，不推倒重来。",
      why: "省时间也保住前面已经确认好的成果",
      stages: ["implement", "ui", "arch"],
    },
    {
      id: "state-machine",
      cat: "eng",
      term: "状态机",
      aliases: ["状态机"],
      plain: "把整个交付拆成明确的步骤和流转规则，谁先干、谁后审、不通过打回给谁全由引擎硬控制，不会聊着聊着跑偏。",
      why: "Handy 编排内核的核心骨架",
      stages: ["arch", "gate1"],
    },
    {
      id: "readonly-boundary",
      cat: "eng",
      term: "只读红线",
      aliases: ["只读红线", "只读保护", "只读边界"],
      plain: "给审查型角色或展示型页面划死的护栏：只能看和写报告，绝不允许偷偷改动业务源码或产生写入操作。",
      why: "审查角色结束后引擎会自动查 git diff 兜底",
      stages: ["spec", "cr", "qa"],
    },
    {
      id: "code-review",
      cat: "eng",
      term: "Code Review",
      aliases: ["Code Review", "CR"],
      plain: "代码写完交给架构师逐行挑刺，专门查逻辑漏洞、边界漏判和多余复杂代码，先把隐患拦在上线前。",
      why: "阿构独立复查，发现严重问题直接打回阿铁修",
      stages: ["cr"],
    },
    {
      id: "sqlite",
      cat: "eng",
      term: "SQLite",
      aliases: ["SQLite"],
      plain: "装在单个本地文件里的轻量数据库，不用折腾安装数据库服务器，刷新页面或重启服务数据依然稳稳存着。",
      why: "0 外部依赖就能实现真实数据持久化",
      stages: ["arch", "implement"],
    },
    {
      id: "typecheck",
      cat: "eng",
      term: "Typecheck",
      aliases: ["Typecheck", "typecheck", "类型检查"],
      plain: "运行前先让编译器把所有数据结构和字段名核对一遍，把拼错字段、传错类型这类低级 Bug 提前扼杀在摇篮里。",
      why: "Gate 1 硬门禁的第一道关卡",
      stages: ["implement", "gate1"],
    },
    {
      id: "sse",
      cat: "eng",
      term: "SSE 实时推流",
      aliases: ["SSE"],
      plain: "后端一有新进展就主动顺着一条长连接推到页面上，不用你狂按刷新，断网重连也能无缝接上现场。",
      why: "工作台所有亮灯、轨迹与交接线均由它驱动",
      stages: ["arch", "implement"],
    },
    {
      id: "worktree",
      cat: "eng",
      term: "隔离工作区",
      aliases: ["Worktree", "worktree", "隔离工作区"],
      plain: "给每个任务单独隔出一间干净的施工间，互不串味，改坏了也绝不会污染你原来的主仓库代码。",
      why: "每个任务拥有独立 runs/<taskId>/workspace",
      stages: ["arch", "implement"],
    },
    // Product & QA
    {
      id: "contract-first",
      cat: "pm",
      term: "契约先行",
      aliases: ["契约先行", "锁定契约"],
      plain: "开工前花 2 分钟把「做什么、不做什么、怎么算验收通过」写成白纸黑字，后面所有角色照单干活，不猜不偏题。",
      why: "新建任务确认步骤的核心思路",
      stages: ["spec"],
    },
    {
      id: "ac",
      cat: "pm",
      term: "验收标准 AC",
      aliases: ["验收标准", "AC"],
      plain: "把一句模糊的需求拆成一条条可勾选的验收清单，最后测试同学逐条打勾并附上截图证据。",
      why: "阿规写入 ac.json，小核逐条黑盒验货",
      stages: ["spec", "qa", "deliver"],
    },
    {
      id: "non-goals",
      cat: "pm",
      term: "Non-Goals",
      aliases: ["Non-Goals", "不做清单"],
      plain: "明确写下来「这版刻意不做哪些功能」，防止干着干着顺手加戏，把简单工具做臃肿。",
      why: "控住范围，才能稳稳一次交付",
      stages: ["spec", "ui"],
    },
    {
      id: "blackbox-qa",
      cat: "pm",
      term: "黑盒 QA",
      aliases: ["黑盒 QA", "黑盒验收", "黑盒"],
      plain: "测试同学不看源码实现，纯站在真实用户视角打开网页乱点、输错内容、刷页面，专找藏得深的体验毛病。",
      why: "小核只通过真实浏览器操作下结论",
      stages: ["qa"],
    },
    {
      id: "ears",
      cat: "pm",
      term: "EARS 需求句式",
      aliases: ["EARS"],
      plain: "用「当……时，系统应当……」这种固定句式写需求，把触发条件和结果讲得清清楚楚，消灭模棱两可。",
      why: "阿规写 spec.md 时的标准句式",
      stages: ["spec"],
    },
  ];

  const GLOSS_BY_ID = new Map(GLOSSARY.map((g) => [g.id, g]));
  const GLOSS_ALIAS_MAP = new Map();
  const GLOSS_PATTERNS = [];
  GLOSSARY.forEach((g) => {
    g.aliases.forEach((alias) => {
      const key = alias.toLowerCase();
      if (!GLOSS_ALIAS_MAP.has(key)) GLOSS_ALIAS_MAP.set(key, g);
      GLOSS_PATTERNS.push(alias);
    });
  });
  GLOSS_PATTERNS.sort((a, b) => b.length - a.length);
  const GLOSS_REGEX = new RegExp(
    GLOSS_PATTERNS.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"),
    "gi",
  );
  const isAsciiWord = (ch) => Boolean(ch && /[A-Za-z0-9_]/.test(ch));

  function matchGlossaryBoundary(text, start, matched) {
    const first = matched[0];
    const last = matched[matched.length - 1];
    if (isAsciiWord(first) && isAsciiWord(text[start - 1])) return false;
    if (isAsciiWord(last) && isAsciiWord(text[start + matched.length])) return false;
    return true;
  }

  function annotateGlossary(rootEl) {
    if (!rootEl) return;
    // 1. Exact-match inline <code> tags (e.g., `tabular-nums`, `prefers-reduced-motion`, `SQLite`)
    rootEl.querySelectorAll("code:not(.gloss-term)").forEach((codeEl) => {
      if (codeEl.closest("pre,a,button,.think .tx")) return;
      const raw = (codeEl.textContent || "").trim();
      const entry = GLOSS_ALIAS_MAP.get(raw.toLowerCase());
      if (!entry) return;
      codeEl.classList.add("gloss-term");
      codeEl.dataset.gloss = entry.id;
      codeEl.dataset.gcat = entry.cat;
      codeEl.setAttribute("tabindex", "0");
    });

    // 2. Plain text nodes (max 1 highlight per term per logical block to keep typography calm)
    const blockSeen = new WeakMap();
    const getSeen = (node) => {
      const blk = node.parentElement?.closest(".m,.dec-item,.kv-card,.proto-card,.md-view > *") || rootEl;
      let set = blockSeen.get(blk);
      if (!set) {
        set = new Set();
        blockSeen.set(blk, set);
      }
      return set;
    };

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || node.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest("code,pre,a,button,script,style,textarea,input,select,.gloss-term,.md-lang,.j-k,.think,.tea-tip,.tm,.dec-meta,.art-chips")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes = [];
    let cur;
    while ((cur = walker.nextNode())) textNodes.push(cur);

    textNodes.forEach((node) => {
      const text = node.nodeValue;
      const seen = getSeen(node);
      GLOSS_REGEX.lastIndex = 0;
      let m;
      let lastIdx = 0;
      let frag = null;

      while ((m = GLOSS_REGEX.exec(text)) !== null) {
        const matched = m[0];
        const idx = m.index;
        if (!matchGlossaryBoundary(text, idx, matched)) continue;
        const entry = GLOSS_ALIAS_MAP.get(matched.toLowerCase());
        if (!entry || seen.has(entry.id)) continue;
        seen.add(entry.id);

        if (!frag) frag = document.createDocumentFragment();
        if (idx > lastIdx) frag.appendChild(document.createTextNode(text.slice(lastIdx, idx)));
        const span = document.createElement("span");
        span.className = "gloss-term";
        span.dataset.gloss = entry.id;
        span.dataset.gcat = entry.cat;
        span.setAttribute("tabindex", "0");
        span.textContent = matched;
        frag.appendChild(span);
        lastIdx = idx + matched.length;
      }

      if (frag) {
        if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        node.parentNode.replaceChild(frag, node);
      }
    });
  }

  // Floating Popover Controller (#glossTip)
  let glossActiveAnchor = null;
  let glossPinned = false;
  let glossHideTimer = null;
  let glossShowTimer = null;

  function positionGlossTip(anchor) {
    const tip = $("glossTip");
    if (!tip || !anchor || !document.body.contains(anchor)) return;
    const ar = anchor.getBoundingClientRect();
    const tw = tip.offsetWidth || tip.getBoundingClientRect().width;
    const th = tip.offsetHeight || tip.getBoundingClientRect().height;
    const pad = 12;
    let left = ar.left + ar.width / 2 - tw / 2;
    left = Math.max(pad, Math.min(window.innerWidth - tw - pad, left));
    let top = ar.top - th - 9;
    let placedBelow = false;
    if (top < pad) {
      top = ar.bottom + 9;
      placedBelow = true;
    }
    if (top + th > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - th - pad);
    }
    tip.dataset.side = placedBelow ? "bottom" : "top";
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function showGlossTip(anchor, pin = false) {
    const entry = GLOSS_BY_ID.get(anchor?.dataset?.gloss);
    const tip = $("glossTip");
    if (!entry || !tip) return;
    clearTimeout(glossHideTimer);
    glossActiveAnchor = anchor;
    if (pin) glossPinned = true;
    tip.dataset.gcat = entry.cat;
    $("glossTipCat").textContent = GLOSS_CAT_LABEL[entry.cat] || "词汇";
    $("glossTipTerm").textContent = entry.term;
    $("glossTipPlain").textContent = entry.plain;
    $("glossTipWhy").textContent = entry.why || "";
    tip.hidden = false;
    positionGlossTip(anchor);
  }

  function hideGlossTip(immediate = false) {
    clearTimeout(glossShowTimer);
    clearTimeout(glossHideTimer);
    const tip = $("glossTip");
    if (!tip) return;
    if (immediate) {
      tip.hidden = true;
      glossActiveAnchor = null;
      glossPinned = false;
      return;
    }
    if (glossPinned) return;
    glossHideTimer = setTimeout(() => {
      if (glossPinned) return;
      tip.hidden = true;
      glossActiveAnchor = null;
    }, 140);
  }

  // Tea-Break Tip state per live trace card
  const teaTipOffsetMap = new Map();
  function pickTeaTip(stage, key) {
    const pool = GLOSSARY.filter((g) => g.stages && g.stages.includes(stage));
    const list = pool.length ? pool : GLOSSARY;
    const offset = teaTipOffsetMap.get(key) || 0;
    let hash = 0;
    const seed = String(key || stage || "tea");
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return list[(hash + offset) % list.length];
  }

  function renderTeaTipHtml(stage, thinkKey) {
    const entry = pickTeaTip(stage, thinkKey);
    if (!entry) return "";
    return `
      <div class="tea-tip" data-gcat="${esc(entry.cat)}" data-tea-key="${esc(thinkKey)}" data-tea-stage="${esc(stage || "")}">
        <div class="tea-tip-hd">
          <span class="tea-k"><i data-lucide="coffee" class="ico"></i>茶歇词条</span>
          <span class="gloss-cat">${esc(GLOSS_CAT_LABEL[entry.cat] || "词汇")}</span>
          <b>${esc(entry.term)}</b>
          <button type="button" class="tea-next" data-tea-next="${esc(thinkKey)}" title="换一条词汇">换一条</button>
        </div>
        <p>${esc(entry.plain)}</p>
      </div>
    `;
  }

  // Glossary Booklet Modal (#glossModal)
  let glossModalCat = "all";
  let glossModalQuery = "";

  function renderGlossModal() {
    const grid = $("glossGrid");
    if (!grid) return;
    const q = glossModalQuery.trim().toLowerCase();
    const list = GLOSSARY.filter((g) => {
      if (glossModalCat !== "all" && g.cat !== glossModalCat) return false;
      if (!q) return true;
      return (
        g.term.toLowerCase().includes(q) ||
        g.plain.toLowerCase().includes(q) ||
        (g.why || "").toLowerCase().includes(q) ||
        g.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
    if ($("glossCountPill")) $("glossCountPill").textContent = `${list.length} / ${GLOSSARY.length} 条`;
    if (!list.length) {
      grid.innerHTML = `<div class="gloss-empty">没有找到匹配的词条，换个关键词试试</div>`;
      return;
    }
    grid.innerHTML = list
      .map(
        (g) => `
          <div class="gloss-card" data-gcat="${esc(g.cat)}">
            <div class="gloss-card-hd">
              <span class="gloss-cat">${esc(GLOSS_CAT_LABEL[g.cat])}</span>
              <b>${esc(g.term)}</b>
            </div>
            <p>${esc(g.plain)}</p>
            ${g.why ? `<div class="gloss-card-why">${esc(g.why)}</div>` : ""}
          </div>
        `,
      )
      .join("");
  }

  function openGlossModal(initialQuery = "") {
    hideGlossTip(true);
    glossModalQuery = initialQuery;
    if ($("glossSearchInput")) $("glossSearchInput").value = initialQuery;
    renderGlossModal();
    openModalDialog("glossModal", $("glossSearchInput"));
    lucide.createIcons();
  }

  // ---------- Left Task List ----------
  function matchesTaskFilter(t, filterName = taskFilter) {
    const isArchived = Boolean(t.archived);
    if (filterName === "archived") return isArchived;
    if (isArchived) return false;
    if (filterName === "active") return Boolean(t.running || t.status === "running" || t.status === "pending");
    if (filterName === "attention") {
      return !t.running && (t.status === "waiting_user" || t.status === "aborted" || t.status === "gate_failed" || t.status === "qa_rejected");
    }
    if (filterName === "done") return t.status === "delivered";
    return true;
  }

  function setTaskFilter(nextFilter, persist = true) {
    const valid = ["all", "active", "attention", "done", "archived"];
    taskFilter = valid.includes(nextFilter) ? nextFilter : "all";
    $("taskFilters")?.querySelectorAll("[data-tfilter]").forEach((btn) => {
      const on = btn.dataset.tfilter === taskFilter;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", String(on));
    });
    if (persist) {
      try { localStorage.setItem(STATE_FILTER_KEY, taskFilter); } catch {}
    }
    renderTasks();
  }

  async function refreshTasks() {
    const request = ++taskListRequest;
    try {
      const data = await api("/api/tasks");
      if (request !== taskListRequest) return;
      tasks = data.tasks || [];
      if (selectedTaskId && !tasks.some((t) => t.taskId === selectedTaskId)) clearSelectedTask();
      if (!tasks.length) clearSelectedTask();
      renderTasks();
      if (!selectedTaskId && tasks.length > 0) {
        let preferredId = "";
        try { preferredId = localStorage.getItem(STATE_TASK_KEY) || ""; } catch {}
        const preferred = preferredId ? tasks.find((t) => t.taskId === preferredId) : null;
        if (preferred) {
          if (preferred.archived && taskFilter !== "archived") {
            const firstActive = tasks.find((t) => !t.archived);
            selectTask((firstActive || preferred).taskId);
          } else {
            selectTask(preferred.taskId);
          }
        } else {
          const visibleFirst = tasks.find((t) => matchesTaskFilter(t)) || tasks.find((t) => !t.archived) || tasks[0];
          if (visibleFirst) selectTask(visibleFirst.taskId);
        }
      }
    } catch (e) {
      if (request !== taskListRequest) return;
      setSseState(false, "后端连接断开", "var(--page-bad)");
      console.error(e);
    }
  }

  function groupOf(t) {
    if (t.archived) return "已归档";
    if (t.running || t.status === "running" || t.status === "pending" || t.status === "waiting_user" || t.status === "gate_failed" || t.status === "qa_rejected") {
      return "进行中";
    }
    if (t.status === "delivered") return "已完成";
    return "已暂停 / 熔断";
  }

  function renderTasks() {
    const focusedTask = document.activeElement?.closest(".ti");
    const focusedTaskId = focusedTask?.dataset.id;
    const focusedDelete = document.activeElement?.matches(".ti-del");
    const focusedArchive = document.activeElement?.matches(".ti-arch");
    const archivedTotal = tasks.filter((t) => t.archived).length;
    if ($("archCount")) {
      $("archCount").textContent = String(archivedTotal);
      $("archCount").hidden = archivedTotal === 0;
    }
    const q = searchQuery.trim().toLowerCase();
    const byFilter = tasks.filter((t) => matchesTaskFilter(t));
    const filtered = q
      ? byFilter.filter((t) => (t.title + " " + t.taskId).toLowerCase().includes(q))
      : byFilter;

    const groups = taskFilter === "archived" ? ["已归档"] : ["进行中", "已完成", "已暂停 / 熔断"];
    let html = "";
    for (const g of groups) {
      const list = filtered.filter((t) => groupOf(t) === g);
      if (!list.length) continue;
      html += `<div class="grp"><span>${g}</span><span>${list.length}</span></div>`;
      for (const t of list) {
        const isOn = t.taskId === selectedTaskId;
        const dotColor = t.running
          ? "var(--page-brand)"
          : t.status === "waiting_user"
            ? "var(--page-decide)"
            : t.status === "delivered"
              ? "var(--page-ok)"
              : t.status === "aborted"
                ? "var(--page-bad)"
                : "var(--page-warn)";
        const chipCls = t.running
          ? "brand"
          : t.status === "waiting_user"
            ? "decide"
            : t.status === "delivered"
              ? "done"
              : t.status === "aborted"
                ? "bad"
                : "wait";
        const chipText = t.running
          ? `执行中 · ${t.currentStage || ""}`
          : t.status === "waiting_user"
            ? "待拍板原型"
            : t.status === "delivered"
              ? "已交付"
              : t.status === "aborted"
                ? "已停止"
                : "可续跑";
        const avs = FAN_ORDER.map((r) => `<img alt="" src="${ROLES[r].img}">`).join("");
        const archBtn = !t.running
          ? `<button type="button" class="ti-arch" data-arch-id="${esc(t.taskId)}" data-arch-next="${t.archived ? "0" : "1"}" data-arch-title="${esc(t.title)}" aria-label="${t.archived ? "取消归档" : "归档任务"}：${esc(t.title)}" title="${t.archived ? "恢复到常规列表" : "归档该任务"}"><i data-lucide="${t.archived ? "archive-restore" : "archive"}" class="ico"></i></button>`
          : "";
        const delBtn = !t.running
          ? `<button type="button" class="ti-del" data-del-id="${esc(t.taskId)}" data-del-title="${esc(t.title)}" aria-label="删除任务：${esc(t.title)}" title="删除该任务及本地记录"><i data-lucide="trash-2" class="ico"></i></button>`
          : "";
        html += `
          <div class="ti ${isOn ? "on" : ""}" role="button" tabindex="0" data-id="${esc(t.taskId)}">
            <div class="t1"><i class="sdot" style="background:${dotColor}"></i><span>${esc(t.title)}</span></div>
            <div class="t2">
              <div class="mini">${avs}</div>
              <div class="pbar"><i style="--pct:${(Math.max(0, Math.min(100, t.progressPct || 0)) / 100).toFixed(4)};${t.status === "delivered" ? "background:var(--page-ok)" : t.running ? "background:var(--page-brand)" : ""}"></i></div>
              <span class="pct">${t.progressPct || 0}%</span>
            </div>
            <div class="t3">
              <span class="chip ${chipCls}">${esc(chipText)}</span>
              ${t.commitHash ? `<span class="mono" title="${esc(t.commitHash)}">#${esc(t.commitHash.slice(0, 7))}</span>` : ""}
              ${archBtn || delBtn ? `<span class="ti-acts">${archBtn}${delBtn}</span>` : ""}
            </div>
          </div>
        `;
      }
    }
    const emptyMsg = tasks.length === 0
      ? "暂无任务，点击上方「新任务」发起需求"
      : q
        ? `未找到包含「${esc(q)}」的任务`
        : taskFilter === "archived"
          ? "暂无已归档任务"
          : "当前筛选条件下暂无任务";
    $("tlist").innerHTML = html || `<div style="padding:20px 12px;color:var(--page-ink-4);font-size:12px">${emptyMsg}</div>`;
    $("tlist").querySelectorAll(".ti").forEach((b) => {
      b.onclick = () => {
        selectTask(b.dataset.id);
        if (window.innerWidth <= 900) setMobView("arena");
      };
      b.onkeydown = (e) => {
        if (e.target === b && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          b.click();
        }
      };
    });
    $("tlist").querySelectorAll("[data-arch-id]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const id = btn.dataset.archId;
        const nextArchived = btn.dataset.archNext === "1";
        const title = btn.dataset.archTitle || id;
        btn.disabled = true;
        try {
          await api(`/api/tasks/${encodeURIComponent(id)}/archive`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ archived: nextArchived }),
          });
          showToast(nextArchived ? `已归档「${title}」（可在「归档」筛选中恢复）` : `已恢复任务「${title}」`);
          await refreshTasks();
          if (nextArchived && selectedTaskId === id && taskFilter !== "archived") {
            const nextVisible = tasks.find((t) => matchesTaskFilter(t));
            if (nextVisible) selectTask(nextVisible.taskId);
          }
        } catch (err) {
          btn.disabled = false;
          showToast(`归档操作未完成：${err.message}`);
        }
      };
    });
    $("tlist").querySelectorAll("[data-del-id]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const id = btn.dataset.delId;
        const title = btn.dataset.delTitle || id;
        if (!confirm(`确定删除任务「${title}」（${id}）及其本地运行目录吗？此操作不可撤销。`)) return;
        btn.disabled = true;
        try {
          await api(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
          persistDraftValue(id, "");
          showToast(`已删除任务「${title}」`);
          if (selectedTaskId === id) {
            clearSelectedTask();
          }
          await refreshTasks();
        } catch (err) {
          btn.disabled = false;
          alert(`删除失败：${err.message}`);
        }
      };
    });

    const mobSel = $("mobTaskSel");
    if (mobSel) {
      const mobTasks = tasks.filter((t) => !t.archived || t.taskId === selectedTaskId);
      mobSel.disabled = mobTasks.length === 0;
      mobSel.innerHTML = mobTasks.length ? mobTasks
        .map((t) => `<option value="${esc(t.taskId)}" ${t.taskId === selectedTaskId ? "selected" : ""}>${esc(t.title)}${t.archived ? " [归档]" : ""} (${t.progressPct || 0}%)</option>`)
        .join("") : '<option value="">暂无任务</option>';
    }
    if (focusedTaskId) {
      const task = [...$("tlist").querySelectorAll(".ti")].find((el) => el.dataset.id === focusedTaskId);
      (focusedDelete ? task?.querySelector(".ti-del") : focusedArchive ? task?.querySelector(".ti-arch") : task)?.focus({ preventScroll: true });
    }
    lucide.createIcons();
  }

  // ---------- SSE Subscription ----------
  function clearSelectedTask() {
    if (sse) sse.close();
    sse = null;
    selectedTaskId = null;
    snapshot = null;
    composerIntent = "task";
    selRole = null;
    filterRole = null;
    selectedArtifact = null;
    artifactText = "";
    prevStatus = null;
    liveGateChecks = {};
    hideGlossTip(true);
    closePanel();
    $("gMeta").textContent = "目标";
    $("gTitle").textContent = "暂无任务";
    $("pSt").className = "pst";
    $("pSt").textContent = "等待新任务";
    $("gRoles").textContent = "0+1";
    $("gTasks").textContent = "0/0";
    $("gSteps").innerHTML = "";
    $("goalCtrl").hidden = true;
    $("goalCtrl").classList.remove("has-preview");
    ["previewBtn"].forEach((id) => { if ($(id)) $(id).style.display = "none"; });
    if ($("railSteps")) $("railSteps").textContent = "0/0";
    if ($("railDot")) $("railDot").className = "rail-dot";
    if ($("railAvatar")) $("railAvatar").innerHTML = "";
    ["nodes", "links", "gatePills", "cMembers", "qk"].forEach((id) => $(id).innerHTML = "");
    $("gateCommit").textContent = "";
    $("cTitle").textContent = "执行记录";
    $("cSub").textContent = "新建任务后，这里会显示实时协作轨迹";
    $("artCount").textContent = "0";
    $("fbar").innerHTML = "";
    $("fbar").classList.remove("on");
    $("taskStatus").hidden = true;
    $("taskRecovery").innerHTML = "";
    $("taskRecovery").dataset.signature = "";
    const empty = '<div class="chat-empty"><b>暂无任务</b><p>点击「新任务」开始一个需求。</p></div>';
    ["msgs", "artView", "delView"].forEach((id) => $(id).innerHTML = empty);
    renderMe();
    syncComposerUi();
    setSseState(true, "等待新任务", "var(--page-ok)");
  }

  function rebuildGateMap(snap) {
    liveGateChecks = {};
    const currentRun = snap?.running && snap.state?.currentStage === "gate1";
    const started = Date.parse(snap?.state?.stages?.gate1?.startedAt || "") || Infinity;
    if (!currentRun && snap?.gateReport?.checks) {
      for (const c of snap.gateReport.checks) {
        liveGateChecks[c.name] = { status: c.passed ? "pass" : "fail", summary: c.summary };
      }
    }
    for (const ev of snap?.events || []) {
      if (currentRun && ev.type === "gate_check" && ev.data?.name && Date.parse(ev.ts) >= started) {
        liveGateChecks[ev.data.name] = { status: ev.data.status, summary: ev.summary };
      }
    }
  }

  function selectTask(taskId) {
    if (!taskId) return;
    selectedTaskId = taskId;
    try { localStorage.setItem(STATE_TASK_KEY, taskId); } catch {}
    composerIntent = "task";
    selRole = null;
    filterRole = null;
    selectedArtifact = null;
    artifactText = "";
    diffState = { taskId: null, scope: "auto", commit: "", selectedFile: null, loading: false, error: "", data: null, requestSeq: diffState.requestSeq + 1 };
    prevStatus = null;
    $("panel").classList.remove("open");
    restoreCurrentDraft();
    renderTasks();

    if (sse) {
      sse.close();
      sse = null;
    }

    const stream = new EventSource(`/api/tasks/${encodeURIComponent(taskId)}/stream`);
    sse = stream;
    setSseState(true, "连接实时流...", "var(--page-ok)");

    const markLiveConnected = () => {
      if (sse !== stream || selectedTaskId !== taskId) return;
      if (!snapshot) {
        setSseState(true, "SSE 已连接", "var(--page-ok)");
        return;
      }
      const { state, running } = snapshot;
      if (running) {
        setSseState(true, currentActivity().label, "var(--page-brand)");
      } else if (state.status === "waiting_user") {
        const pStEl = $("pSt");
        if (pStEl) {
          pStEl.className = "pst decide";
          pStEl.textContent = "等待拍板交互原型";
        }
        setSseState(true, "原型待确认", "var(--page-decide)");
      } else if (state.status === "delivered") {
        setSseState(true, snapshot.insights?.evidence?.deliveryReady ? `已验收 #${state.lastCommitHash || ""}` : "交付结果待验证", "var(--page-ok)");
      } else {
        setSseState(true, "SSE 已连接", "var(--page-ok)");
      }
    };

    stream.onopen = () => {
      markLiveConnected();
    };

    stream.addEventListener("ping", () => {
      markLiveConnected();
    });

    stream.addEventListener("snapshot", (e) => {
      if (sse !== stream || selectedTaskId !== taskId) return;
      const preserveScroll = snapshot?.taskId === taskId;
      snapshot = JSON.parse(e.data);
      prevStatus = snapshot.state?.status;
      rebuildGateMap(snapshot);
      renderAll(preserveScroll);
      markLiveConnected();
    });

    stream.addEventListener("state", (e) => {
      if (sse !== stream || selectedTaskId !== taskId) return;
      const payload = JSON.parse(e.data);
      if (!snapshot) return;
      const was = prevStatus;
      snapshot.state = payload.state;
      snapshot.running = payload.running;
      snapshot.progressPct = payload.progressPct;
      snapshot.insights = payload.insights || snapshot.insights;
      snapshot.preview = payload.preview || snapshot.preview;
      prevStatus = payload.state?.status;
      if (was !== "delivered" && prevStatus === "delivered") {
        showToast(`${snapshot.contract.title} 交付包已生成，请查看验收结果`);
        sendDesktopNotification("HANDY · 任务已交付", `「${snapshot.contract.title}」已完成验收，可以验货了`, taskId);
      }
      if (was !== "waiting_user" && prevStatus === "waiting_user") {
        showToast("小彩交互原型已就绪，请体验拍板后再开工");
        sendDesktopNotification("HANDY · 原型待拍板", `「${snapshot.contract.title}」可交互原型已就绪，等你确认`, taskId);
      }
      if (was && was !== "aborted" && prevStatus === "aborted") {
        const failTitle = snapshot.insights?.failure?.title || "任务已暂停或熔断";
        sendDesktopNotification(`HANDY · ${failTitle}`, `「${snapshot.contract.title}」需要你查看并决定下一步`, taskId);
      }
      renderGoal();
      layoutArena();
      renderChat(true);
      refreshTasks();
      refreshArtifactsQuiet().then(() => {
        if (snapshot?.state?.status === "waiting_user" && rightTab === "chat") renderChat();
      });
      markLiveConnected();
    });

    stream.addEventListener("log", (e) => {
      if (sse !== stream || selectedTaskId !== taskId) return;
      const ev = JSON.parse(e.data);
      if (!snapshot) return;
      markLiveConnected();
      snapshot.events = snapshot.events || [];
      snapshot.events.push(ev);
      if (snapshot.events.length > 500) snapshot.events.shift();
      if (ev.type === "agent_output" && ev.stage === snapshot.state.currentStage && snapshot.insights?.activity) {
        snapshot.insights.activity.lastOutputAt = ev.ts;
        snapshot.insights.activity.retryAttempt = ev.data?.retry;
      }
      renderTaskStatus();

      if (ev.type === "stage_started" && ev.stage === "gate1") {
        liveGateChecks = {}; renderGateDock();
      }

      if (ev.type === "gate_check" && ev.data?.name) {
        liveGateChecks[ev.data.name] = { status: ev.data.status, summary: ev.summary };
        renderGateDock();
      }
      if (ev.type === "preview_ready" && ev.data?.url) {
        snapshot.preview = {
          taskId: snapshot.taskId,
          running: true,
          url: ev.data.url,
          port: ev.data.port,
          commitHash: ev.data.commitHash,
        };
        renderGoal();
        showToast("当前代码预览已就绪，验收结果以交付页为准");
      }
      if (
        ["stage_completed", "ui_review_ready", "preview_ready", "report_generated", "gate_result", "cr_result", "qa_result", "task_delivered", "task_aborted"].includes(ev.type) ||
        (ev.type === "auto_decision" && (/模型已切换/.test(ev.summary || "") || ev.data?.teamUpdated))
      ) {
        refreshArtifactsQuiet().then(() => {
          if ((ev.type === "ui_review_ready" || ev.type === "preview_ready") && rightTab === "chat") renderChat();
        });
      }
      if (rightTab === "chat") renderChat(true);
    });

    stream.onerror = () => {
      if (sse !== stream || selectedTaskId !== taskId) return;
      if (stream.readyState === EventSource.CLOSED) {
        setSseState(false, "SSE 已断开，3s 后重连...", "var(--page-warn)");
      } else {
        setSseState(false, "SSE 重连中...", "var(--page-warn)");
      }
    };
  }

  async function refreshArtifactsQuiet() {
    if (!selectedTaskId) return;
    try {
      const fresh = await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}`);
      if (!snapshot || fresh.taskId !== selectedTaskId) return;
      const prevSig =
        JSON.stringify(snapshot.contract?.roleModels || {}) +
        (snapshot.contract?.model || "") +
        JSON.stringify((snapshot.contract?.customRoles || []).map((r) => r.id));
      snapshot.contract = fresh.contract || snapshot.contract;
      snapshot.artifacts = fresh.artifacts;
      snapshot.gateReport = fresh.gateReport;
      snapshot.qaReport = fresh.qaReport;
      snapshot.crReport = fresh.crReport;
      snapshot.insights = fresh.insights;
      snapshot.state = fresh.state;
      snapshot.bundle = fresh.bundle;
      snapshot.preview = fresh.preview;
      snapshot.running = fresh.running;
      snapshot.progressPct = fresh.progressPct;
      renderGoal();
      rebuildGateMap(snapshot);
      $("artCount").textContent = String((snapshot.artifacts || []).length);
      renderGateDock();
      const nextSig =
        JSON.stringify(snapshot.contract?.roleModels || {}) +
        (snapshot.contract?.model || "") +
        JSON.stringify((snapshot.contract?.customRoles || []).map((r) => r.id));
      if (prevSig !== nextSig) {
        renderGoal();
        renderMe();
        layoutArena();
        if (rightTab === "chat") renderChat(true);
      }
      if (rightTab === "artifacts") renderArtifactsView();
      if (rightTab === "delivery") renderDeliveryView();
    } catch {
      // ignore transient error
    }
  }

  // ---------- Center: Goal Banner & Signature Fan Arena ----------
  function computeRoleStatus(roleId) {
    if (!snapshot) return { s: "off", a: "等待中" };
    const { state, running } = snapshot;
    const meta = getRoleMeta(roleId);
    if (meta.isCustom) {
      const cst = state.customRoleStates?.[roleId];
      if (cst?.status === "running") return { s: "think", a: `产出 ${meta.outputFile}` };
      if (cst?.status === "done") return { s: "done", a: `已产出 ${meta.outputFile}` };
      if (cst?.status === "failed") return { s: "bad", a: "执行失败" };
      return { s: "off", a: ROLE_SLOT_LABELS[meta.slot] || "挂载待命" };
    }
    const st = state.stages || {};
    const stageId = ROLES[roleId]?.stage;
    if (!stageId) return { s: "off", a: "" };
    const cp = st[stageId];
    if (!cp) return { s: "off", a: "排队中" };
    if (cp.status === "skipped") return { s: "off", a: "本任务已裁剪" };

    if (running && roleId === "arch" && state.currentStage === "cr") {
      return { s: "think", a: "代码评审 CR" };
    }
    if (running && state.currentStage === stageId) {
      return {
        s: stageId === "spec" || stageId === "ui" || stageId === "arch" ? "think" : "run",
        a: stageId === "spec" ? "拆解需求与 AC" : stageId === "ui" ? "设计令牌与状态" : stageId === "arch" ? "锁定模型与契约" : stageId === "implement" ? "沙箱编码联调" : "黑盒 E2E 验收",
      };
    }
    if (cp.status === "done") {
      if (roleId === "qa" && snapshot.insights?.evidence?.qa !== "current") return { s: "wait", a: "历史验收 · 当前版本待验证" };
      if (roleId === "eng" && snapshot.insights?.revision?.clean === false) return { s: "wait", a: "代码有未提交改动" };
      return {
        s: "done",
        a: stageId === "spec" ? "Spec/AC 已定稿" : stageId === "ui" ? "UI 规范已定稿" : stageId === "arch" ? "架构契约已锁定" : stageId === "implement" ? `已提交 #${state.lastCommitHash || ""}` : "黑盒验收通过",
      };
    }
    if (cp.status === "failed") {
      return { s: "bad", a: "需修复 / 已中断" };
    }
    if (running && state.currentStage === "gate1" && roleId === "eng") {
      return { s: "wait", a: "等待 Gate 1 结果" };
    }
    return { s: "off", a: "排队等待上游" };
  }

  function buildLiveFlows() {
    if (!snapshot) return [];
    const { state, running } = snapshot;
    const st = state.stages || {};
    const cur = state.currentStage;
    const flows = [];

    const edge = (from, to, label, prevDone, isCur, isBad) => {
      if (isBad) flows.push([from, to, label, "bad"]);
      else if (isCur && running) flows.push([from, to, label, "act"]);
      else if (prevDone) flows.push([from, to, label, "done"]);
      else if (isCur) flows.push([from, to, label, "wait"]);
    };

    const hasUi = isStageActive("ui");
    const hasArch = isStageActive("arch");
    const hasImpl = isStageActive("implement");
    const hasCr = isStageActive("cr");
    const hasQa = isStageActive("qa");

    // Connect custom roles on their slots
    for (const cr of snapshot.contract?.customRoles || []) {
      const cst = state.customRoleStates?.[cr.id];
      const isDone = cst?.status === "done";
      const isCur = cst?.status === "running";
      const isBad = cst?.status === "failed";
      const from =
        cr.slot === "before_spec"
          ? "me"
          : cr.slot === "before_ui"
            ? "pm"
            : cr.slot === "after_gate1"
              ? "eng"
              : hasQa
                ? "qa"
                : "me";
      edge(from, cr.id, cr.outputFile || cr.title, isDone, isCur, isBad);
    }

    if (isStageActive("spec")) {
      edge("me", "pm", "契约目标", st.spec?.status === "done", cur === "spec", st.spec?.status === "failed");
    }
    if (st.spec?.status === "done" && hasUi) {
      edge("pm", "ui", "Spec + AC", st.ui?.status === "done", cur === "ui", st.ui?.status === "failed");
    }
    if (hasArch) {
      if (hasUi && st.ui?.status === "done") {
        edge("ui", "arch", "UI 规范", st.arch?.status === "done", cur === "arch", st.arch?.status === "failed");
      } else if (!hasUi && st.spec?.status === "done") {
        edge("pm", "arch", "Spec → 架构", st.arch?.status === "done", cur === "arch", st.arch?.status === "failed");
      }
    }
    if (hasImpl && (st.arch?.status === "done" || (!hasArch && st.spec?.status === "done"))) {
      edge(hasArch ? "arch" : "pm", "eng", "接口契约", st.implement?.status === "done", cur === "implement", st.implement?.status === "failed");
    }
    if (hasImpl && st.implement?.status === "done") {
      edge("eng", "me", `Gate 1 #${state.lastCommitHash || ""}`, st.gate1?.status === "done", cur === "gate1", st.gate1?.status === "failed");
    }
    if (hasCr && st.gate1?.status === "done") {
      edge("eng", "arch", "阿构 CR 审查", st.cr?.status === "done", cur === "cr", st.cr?.status === "failed");
    }
    if (hasQa && (st.cr?.status === "done" || (!hasCr && st.gate1?.status === "done"))) {
      edge("me", "qa", "CR 通过 → QA", st.qa?.status === "done", cur === "qa", st.qa?.status === "failed");
    }
    if (hasQa && state.qaFixRound > 0 && (cur === "implement" || state.status === "qa_rejected")) {
      flows.push(["qa", "eng", `缺陷退回 (${state.qaFixRound}/3)`, "bad"]);
    }
    if (state.status === "delivered" || (hasQa && st.qa?.status === "done") || (!hasImpl && hasUi && st.ui?.status === "done")) {
      const lastNode = hasQa ? "qa" : hasImpl ? "eng" : hasUi ? "ui" : "pm";
      edge(lastNode, "me", "交付包就绪", state.status === "delivered", cur === "deliver", false);
    }
    return flows;
  }

  function renderGoal() {
    if (!snapshot) return;
    const { contract, state, running } = snapshot;
    const modelLabel = contract.model ? `${contract.executor} · ${contract.model}` : contract.executor;
    $("gMeta").textContent = `目标 · ${contract.taskId} · ${modelLabel} · Commit #${state.lastCommitHash || "-"}`;
    $("gTitle").textContent = contract.title;

    let doneCount = 0;
    let activeStepCount = 0;
    $("gSteps").innerHTML = STEP_LABELS.map((step) => {
      const cp = state.stages?.[step.id];
      const isSkip = cp?.status === "skipped" || !isStageActive(step.id);
      if (!isSkip) activeStepCount++;
      const isDone = !isSkip && cp?.status === "done";
      if (isDone) doneCount++;
      const isCur = !isSkip && state.currentStage === step.id && (running || cp?.status === "running");
      const isFail = !isSkip && !running && cp?.status === "failed";
      const cls = isSkip ? "skip" : isDone ? "done" : isCur ? "cur" : isFail ? "fail" : "";
      const icon = isDone ? `<i data-lucide="check" class="ico" style="width:11px;height:11px"></i>` : "";
      return `<span class="${cls}" title="${isSkip ? "Handy 按本任务需求自动裁剪跳过" : step.label}">${icon}${step.label}</span>`;
    }).join("");

    const activeFan = getActiveFanOrder();
    $("gRoles").textContent = `${activeFan.length}+1`;
    $("gTasks").textContent = `${doneCount}/${activeStepCount || STEP_LABELS.length}`;

    const rmSel = $("resumeModel");
    if (rmSel) {
      const curVal = `${contract.executor}|${contract.model || ""}`;
      if (![...rmSel.options].some((o) => o.value === curVal)) rmSel.add(new Option(`当前模型 · ${contract.model || contract.executor + " 默认"}`, curVal));
      if (rmSel.dataset.taskId !== selectedTaskId || rmSel.dataset.currentValue !== curVal) {
        rmSel.value = curVal; rmSel.dataset.taskId = selectedTaskId; rmSel.dataset.currentValue = curVal;
      }
    }

    const pBtn = $("previewBtn");
    const pv = snapshot.preview;
    const hasLivePreview = Boolean(pv?.running && pv.url && snapshot.insights?.evidence?.preview === "current");
    const hasWorkspace = snapshot.insights?.evidence?.previewReady === true;
    if (hasLivePreview || hasWorkspace) {
      pBtn.style.display = "inline-flex";
      if (hasLivePreview) {
        pBtn.className = "pbtn preview live";
        pBtn.innerHTML = `<i data-lucide="external-link" class="ico"></i>${running ? "提前预览" : "打开预览"} :${pv.port}`;
      } else {
        pBtn.className = "pbtn preview";
        pBtn.innerHTML = `<i data-lucide="rocket" class="ico"></i>一键启动预览`;
      }
    } else {
      pBtn.style.display = "none";
    }
    if ($("goalCtrl")) {
      $("goalCtrl").hidden = false;
      $("goalCtrl").classList.toggle("has-preview", hasLivePreview || hasWorkspace);
    }

    const pst = $("pSt");
    let railTone = "";
    if (running) {
      pst.className = "pst live";
      pst.textContent = currentActivity().label;
      setSseState(true, currentActivity().label, "var(--page-brand)");
      railTone = "live";
    } else if (state.status === "waiting_user") {
      pst.className = "pst decide";
      pst.textContent = "待拍板原型";
      setSseState(true, "原型待确认", "var(--page-decide)");
      railTone = "decide";
    } else if (state.status === "delivered") {
      const verified = snapshot.insights?.evidence?.deliveryReady === true;
      pst.className = `pst ${verified ? "ok" : "warn"}`;
      pst.textContent = verified ? "当前版本已验收" : "交付结果待验证";
      setSseState(true, verified ? `已验收 #${state.lastCommitHash || ""}` : "交付结果待验证", "var(--page-ok)");
      railTone = verified ? "ok" : "warn";
    } else if (state.status === "aborted") {
      pst.className = "pst warn";
      pst.textContent = "已中止 · 可续跑";
      setSseState(true, "已中止 · 待续跑", "var(--page-warn)");
      railTone = snapshot.insights?.failure ? "bad" : "warn";
    } else {
      pst.className = "pst";
      pst.textContent = "检查点待续跑";
      setSseState(true, "SSE 已连接", "var(--page-ok)");
    }
    if ($("railSteps")) $("railSteps").textContent = `${doneCount}/${activeStepCount || STEP_LABELS.length}`;
    if ($("railDot")) $("railDot").className = `rail-dot ${railTone}`.trim();
    syncComposerUi();
    renderTaskStatus();
    lucide.createIcons();
  }

  function renderMe() {
    $("me").style.visibility = snapshot ? "" : "hidden";
    $("addRoleBtn").style.visibility = snapshot ? "" : "hidden";
    $("meRing").innerHTML = avaHTML(ROLES.handy.img);
    $("meNm").innerHTML = `你 · Handy${snapshot ? miHTML(snapshot.contract) : ""}`;
  }

  function currentActivity() {
    const state = snapshot?.state || {};
    const activity = { ...(snapshot?.insights?.activity || { label: "任务待启动", kind: "pending", attempt: 0 }) };
    if (!snapshot?.insights?.activity) {
      const checkpoint = state.stages?.[state.currentStage];
      activity.startedAt = checkpoint?.startedAt;
      activity.attempt = checkpoint?.attempts || 0;
      const latest = [...(snapshot?.events || [])].reverse().find((e) => e.type === "agent_output" && e.stage === state.currentStage && Date.parse(e.ts) >= Date.parse(activity.startedAt || ""));
      activity.lastOutputAt = latest?.ts;
      activity.retryAttempt = latest?.data?.retry;
      if (!snapshot?.running) activity.label = state.status === "delivered" ? "交付结果待验证" : state.status === "waiting_user" ? "等你确认原型" : "任务已暂停";
    }
    if (snapshot?.running) {
      const since = Math.max(Date.parse(activity.lastOutputAt || "") || 0, Date.parse(activity.lastWrite?.ts || "") || 0,
        Date.parse(activity.startedAt || state.stages?.[state.currentStage]?.startedAt || "") || Date.now());
      const quiet = Date.now() - since;
      const agentStage = ["spec", "ui", "arch", "implement", "cr", "qa"].includes(state.currentStage);
      activity.kind = activity.retryAttempt && quiet < 15000 ? "retrying" : agentStage && quiet > 30000 ? "waiting_model" : "working";
      activity.label = activity.kind === "retrying" ? "正在自动重试" : activity.kind === "waiting_model" ? "等待模型响应"
        : `正在${({ spec: "拆解需求", ui: "设计原型", arch: "设计架构", implement: "实现代码", gate1: "运行验证", cr: "审查代码", qa: "验收测试", deliver: "整理交付" })[state.currentStage] || "准备任务"}`;
    }
    return activity;
  }

  function timeAgo(ts) {
    const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 1000));
    return seconds < 60 ? `${seconds} 秒前` : seconds < 3600 ? `${Math.floor(seconds / 60)} 分钟前` : `${Math.floor(seconds / 3600)} 小时前`;
  }

  function renderTaskStatus() {
    if (!snapshot) return;
    $("taskStatus").hidden = false;
    const activity = currentActivity();
    const start = Date.parse(activity.startedAt || "");
    const checkpoint = snapshot.state.stages?.[snapshot.state.currentStage];
    const end = snapshot.running ? Date.now() : Math.max(Date.parse(checkpoint?.finishedAt || "") || 0, Date.parse(snapshot.state.finishedAt || "") || 0);
    const seconds = Number.isFinite(start) && end >= start ? Math.floor((end - start) / 1000) : null;
    const clock = seconds === null ? "" : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
    const stage = snapshot.state.currentStage;
    const outputEvents = (snapshot.events || []).filter((e) => e.type === "agent_output" && e.stage === stage && (!Number.isFinite(start) || Date.parse(e.ts) >= start) && !e.data?.sessionId);
    const actorId = outputEvents.at(-1)?.role || ({ spec: "pm", ui: "ui", arch: "arch", implement: "eng", gate1: "handy", cr: "arch", qa: "qa", deliver: "handy" })[stage] || "handy";
    const actor = getRoleMeta(actorId);
    if ($("railAvatar")) {
      const avSig = `${actor.img}:${actor.hue || 0}`;
      if ($("railAvatar").dataset.sig !== avSig) {
        $("railAvatar").dataset.sig = avSig;
        $("railAvatar").innerHTML = `<img alt="" src="${esc(actor.img)}"${actor.hue ? ` style="filter:hue-rotate(${actor.hue}deg)"` : ""}>`;
        $("railAvatar").title = `${actor.n} · ${actor.du}`;
      }
    }
    const key = `${snapshot.taskId}:${stage || "pending"}:${activity.attempt || 0}`;
    const open = runCardOpen.has(key) ? runCardOpen.get(key) : snapshot.running;
    const steps = STEP_LABELS.filter((s) => isStageActive(s.id));
    const failure = snapshot.insights?.failure;
    const pv = snapshot.preview;
    const hasLivePreview = Boolean(pv?.running && pv.url && snapshot.insights?.evidence?.preview === "current");
    const hasWorkspace = snapshot.insights?.evidence?.previewReady === true;
    const headActionKind = snapshot.running ? "stop"
      : failure ? "none"
      : snapshot.state.status === "waiting_user" ? "proto"
      : snapshot.state.status !== "delivered" ? "resume"
      : (hasLivePreview || hasWorkspace) ? "preview" : "none";
    const runSignature = JSON.stringify([key, open, snapshot.running, headActionKind, hasLivePreview ? pv.port : "", actorId, actor, modelBadgeInfo(snapshot.contract, actorId), steps.map((s) => snapshot.state.stages?.[s.id]?.status)]);
    const info = $("taskRunInfo");
    if (info.dataset.signature !== runSignature) {
      const restoreFocus = document.activeElement === $("runToggle");
      info.dataset.signature = runSignature;
      const headActionHtml = headActionKind === "stop"
        ? '<button type="button" class="pbtn run-stop" id="runStop">停止</button>'
        : headActionKind === "proto"
        ? '<button type="button" class="pbtn main run-act-btn" id="runJumpProto">去拍板原型</button>'
        : headActionKind === "resume"
        ? '<button type="button" class="pbtn main run-act-btn" id="runResume">继续执行</button>'
        : headActionKind === "preview"
        ? `<button type="button" class="pbtn preview ${hasLivePreview ? "live" : ""} run-act-btn" id="runOpenPreview">${hasLivePreview ? `打开预览 :${esc(pv.port)}` : "启动预览"}</button>`
        : "";
      info.innerHTML = `<div class="run-head">
        <span class="run-avatar"><img alt="" src="${esc(actor.img)}"${actor.hue ? ` style="filter:hue-rotate(${actor.hue}deg)"` : ""}><i class="run-state-dot" id="runStateDot"></i></span>
        <div class="run-heading"><div class="run-role">${esc(actor.n)} · ${esc(actor.du)}${miHTML(snapshot.contract, actorId)}</div><b id="runActivity" role="status" aria-live="polite"></b></div>
        <time class="run-clock" id="runClock"></time>
        ${headActionHtml}
        <button type="button" class="run-toggle" id="runToggle" aria-label="${open ? "收起" : "展开"}执行详情" aria-expanded="${open}" aria-controls="runBody"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg></button>
      </div>
      <div class="run-body" id="runBody" ${open ? "" : "hidden"}>
        <ol class="run-rail" aria-label="任务阶段" style="--run-stages:${steps.length || 1}">${steps.map((s) => {
          const cp = snapshot.state.stages?.[s.id];
          const active = snapshot.running && stage === s.id;
          return `<li class="${active ? "current" : cp?.status === "done" ? "done" : cp?.status === "failed" ? "failed" : ""}" ${active ? 'aria-current="step"' : ""} title="${esc(s.label)}"><span class="run-dot">${cp?.status === "done" ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 4 4 10-10"/></svg>' : ""}</span><span class="run-step-label">${esc(s.label)}</span></li>`;
        }).join("")}</ol>
        <div class="run-progress-row"><div class="run-track" role="progressbar" aria-label="阶段完成进度" aria-valuemin="0" aria-valuemax="100" id="runTrack"><i id="runFill"></i></div><span id="runPercent"></span></div>
        <pre class="run-output" id="runOutput"></pre><div class="run-meta" id="runMeta"></div><div class="run-write" id="runWrite" hidden></div>
      </div>`;
      $("runToggle").onclick = () => { runCardOpen.set(key, !open); renderTaskStatus(); $("runToggle")?.focus({ preventScroll: true }); };
      if ($("runStop")) $("runStop").onclick = async () => {
        const button = $("runStop"); button.disabled = true;
        try { await $("cancelBtn").onclick?.call($("cancelBtn")); }
        catch (err) { showToast(`停止请求未完成：${err.message}`); }
        finally { button.disabled = false; }
      };
      if ($("runResume")) $("runResume").onclick = async () => {
        const button = $("runResume"); button.disabled = true;
        try { await $("resumeBtn").onclick?.call($("resumeBtn")); }
        catch (err) { showToast(`续跑未启动：${err.message}`); }
        finally { button.disabled = false; }
      };
      if ($("runJumpProto")) $("runJumpProto").onclick = () => {
        switchRightTab("chat");
        $("protoReviewCard")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        $("approveUiBtn")?.focus({ preventScroll: true });
      };
      if ($("runOpenPreview")) $("runOpenPreview").onclick = triggerPreviewLaunch;
      if (restoreFocus) $("runToggle").focus({ preventScroll: true });
    }
    const details = [`阶段进度 ${snapshot.progressPct || 0}%`];
    if (activity.attempt) details.push(`本阶段第 ${activity.attempt} 次`);
    if (snapshot.running) details.push(activity.lastOutputAt ? `最近输出 ${timeAgo(activity.lastOutputAt)}` : "本阶段尚未收到输出");
    if ($("runActivity").textContent !== activity.label) $("runActivity").textContent = activity.label;
    $("runStateDot").className = `run-state-dot ${activity.kind}`;
    $("runClock").textContent = clock;
    $("runClock").hidden = !clock;
    $("runClock").title = clock ? `阶段用时 ${clock}` : "";
    const percent = Math.max(0, Math.min(100, snapshot.progressPct || 0));
    $("runTrack").setAttribute("aria-valuenow", String(percent));
    $("runFill").style.setProperty("--pct", (percent / 100).toFixed(4));
    $("runPercent").textContent = `${percent}%`;
    $("runMeta").textContent = details.join(" · ");
    const output = outputEvents.slice(-3).map((e) => String(e.summary)).join("\n")
      .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi, "$1<redacted>")
      .replace(/((?:api[_-]?key|authorization|password|secret|token)\s*[:=]\s*)[^\s,;]+/gi, "$1<redacted>");
    const placeholder = snapshot.running ? "本阶段尚未收到输出，执行记录将在下方同步更新。" : snapshot.state.status === "delivered" ? "交付包已生成，预览与验收结果见「成果」。" : snapshot.state.status === "waiting_user" ? "原型已就绪，可在下方体验并确认。" : "已有输出与检查点已保留，可查看下方执行记录。";
    if ($("runOutput").textContent !== (output || placeholder)) $("runOutput").textContent = output || placeholder;
    $("runOutput").classList.toggle("placeholder", !output);
    $("runWrite").hidden = !activity.lastWrite;
    if (activity.lastWrite) $("runWrite").textContent = `代码写入 · ${activity.lastWrite.file} · ${timeAgo(activity.lastWrite.ts)}`;
    if (snapshot.running) $("pSt").textContent = activity.label;
    const card = $("taskRecovery");
    card.hidden = !failure;
    if (!failure) { card.innerHTML = ""; card.dataset.signature = ""; return; }
    const signature = JSON.stringify([failure, snapshot.insights.recovery, snapshot.contract.model, snapshot.contract.executor, snapshot.contract.roleModels, snapshot.contract.autoSwitchModel, modelCatalog.refreshedAt]);
    if (card.dataset.signature === signature) return;
    card.dataset.signature = signature;
    const canRetry = snapshot.insights.recovery.canRetry;
    const restartRole = ({ spec: "pm", ui: "ui", arch: "arch" })[failure.stage] || "eng";
    const actualModel = snapshot.contract.roleModels?.[restartRole] || snapshot.contract.model || "";
    const excludeVal = `${snapshot.contract.executor}|${actualModel}`;
    const modelOptionsHtml = buildModelSelectHtml({ prefixExecutor: true, excludeValue: excludeVal });
    card.innerHTML = `<b>${esc(failure.title)}</b><p>${esc(failure.detail)}</p>
      ${failure.failedItems.length ? `<div class="recovery-checks">未通过：${failure.failedItems.slice(0, 3).map((f) => `<span>${esc(f)}</span>`).join("、")}${failure.failedItems.length > 3 ? ` 等 ${failure.failedItems.length} 项` : ""}</div>` : ""}
      <div class="recovery-actions">${canRetry ? `<button class="pbtn main" id="recoveryRetry">${failure.kind === "cancelled" ? "继续执行" : "修复并重试"}</button><button class="pbtn" id="recoverySwitch">换模型重试</button>` : ""}
      ${snapshot.insights.recovery.canReviseUi ? '<button class="pbtn" id="recoveryRevise">修改原型</button>' : ""}</div>
      <div class="recovery-model-row" id="recoveryModelRow" hidden><select id="recoveryModel" aria-label="选择重试模型"><option value="">选择其他模型或执行器</option>${modelOptionsHtml}</select><button class="pbtn main" id="recoveryModelRetry">用所选模型重试</button></div>
      <p class="recovery-error" id="recoveryError" role="alert" hidden></p><details class="recovery-technical"><summary>查看错误详情</summary><pre>${esc(failure.technical)}</pre></details>`;
    $("recoveryRetry")?.addEventListener("click", () => performTaskRetry(false));
    $("recoverySwitch")?.addEventListener("click", () => { $("recoveryModelRow").hidden = !$("recoveryModelRow").hidden; if (!$("recoveryModelRow").hidden) $("recoveryModel").focus(); });
    $("recoveryModelRetry")?.addEventListener("click", () => performTaskRetry(true));
    $("recoveryRevise")?.addEventListener("click", () => {
      composerMode = "task"; composerIntent = "revise_ui";
      switchRightTab("chat"); setMobView("chat"); syncComposerUi(); $("inp").focus();
    });
  }

  async function performTaskRetry(switchModel) {
    if (!selectedTaskId || snapshot?.running) return;
    const taskId = selectedTaskId;
    const selection = switchModel ? $("recoveryModel")?.value : $("resumeModel")?.value;
    const errorEl = $("recoveryError");
    if (switchModel && !selection) { if (errorEl) { errorEl.textContent = "请先选择重试模型"; errorEl.hidden = false; } return; }
    const options = {};
    if (selection && (switchModel || selection !== `${snapshot.contract.executor}|${snapshot.contract.model || ""}`)) {
      const [executor, model] = selection.split("|"); options.executor = executor; options.model = model || "";
    }
    const buttons = [$("resumeBtn"), ...$("taskRecovery").querySelectorAll("button")].filter(Boolean);
    buttons.forEach((b) => b.disabled = true);
    try {
      const fresh = await api(`/api/tasks/${encodeURIComponent(taskId)}/retry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options) });
      if (taskId === selectedTaskId) { snapshot = fresh; renderAll(); }
      showToast("已开启新一轮处理，已有产出和费用记录已保留");
      await refreshTasks();
    } catch (err) {
      if (errorEl) { errorEl.textContent = `重试未启动：${err.message}`; errorEl.hidden = false; }
      else showToast(`重试未启动：${err.message}`);
    } finally { buttons.forEach((b) => b.disabled = false); }
  }

  function layoutArena() {
    const ar = $("arena");
    if (!ar || !snapshot) return;
    if (!ar.clientWidth || !ar.clientHeight) return;
    const W = ar.clientWidth || 560;
    const H = ar.clientHeight || 560;
    const cx = W / 2;
    const cy = H - 106;
    const Rx = Math.max(155, Math.min(W / 2 - 72, 285));
    const Ry = Math.max(210, Math.min(H - 245, 340));
    const a0 = 162;
    const a1 = 18;
    const POS = { me: { x: cx, y: cy } };

    const activeFan = getActiveFanOrder();
    const n = activeFan.length;
    const compact = window.innerWidth <= 900 && W < 600;
    const columns = Math.min(3, Math.max(1, n));
    ar.style.minHeight = compact ? `${Math.max(460, Math.ceil(n / columns) * 132 + 190)}px` : "";
    activeFan.forEach((k, i) => {
      if (compact) {
        const row = Math.floor(i / columns);
        const rowSize = Math.min(columns, n - row * columns);
        POS[k] = { x: ((i % columns) + (columns - rowSize) / 2 + 0.5) * W / columns, y: 74 + row * 132 };
        return;
      }
      const a = n === 1 ? Math.PI / 2 : ((a0 - ((a0 - a1) * i) / (n - 1)) * Math.PI) / 180;
      POS[k] = {
        x: cx + Rx * Math.cos(a),
        y: cy - 64 - Ry * Math.sin(a),
      };
    });

    const meEl = $("me");
    meEl.style.left = `${cx}px`;
    meEl.style.top = `${cy}px`;
    meEl.classList.toggle("sel", filterRole === "handy");
    meEl.classList.toggle("dim", Boolean(filterRole && filterRole !== "handy"));

    let nodesHtml = "";
    for (const k of activeFan) {
      const p = POS[k];
      const r = getRoleMeta(k);
      const st = computeRoleStatus(k);
      const isSel = selRole === k || filterRole === k;
      const isDim = Boolean(filterRole && filterRole !== k);
      nodesHtml += `
        <button class="node ${st.s} ${isSel ? "sel" : ""} ${isDim ? "dim" : ""}" data-r="${esc(k)}" style="left:${p.x}px;top:${p.y}px">
          <div class="ring live" title="${esc(r.n)}（${esc(r.du)}）">${avaHTML(r.img, r.hue)}${fxHTML(k, st.s)}</div>
          <div class="nm">${esc(r.n)}${miHTML(snapshot.contract, k)}</div>
          <div class="du">${esc(r.du)}</div>
          <div class="doing">${esc(st.a)}</div>
        </button>
      `;
    }

    const flows = buildLiveFlows();
    let pathsSvg = "";
    let labsHtml = "";
    let envsHtml = "";
    flows.forEach(([f, t, label, st], idx) => {
      const A = POS[f];
      const B = POS[t];
      if (!A || !B) return;
      const dim = Boolean(filterRole && f !== filterRole && t !== filterRole && !(filterRole === "handy" && (f === "me" || t === "me")));
      const mx = (A.x + B.x) / 2;
      const my = (A.y + B.y) / 2;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const len = Math.hypot(dx, dy) || 1;
      const isOuterArc = f !== "me" && t !== "me";
      const bend = isOuterArc ? -Math.min(34, len * 0.16) : Math.min(44, len * 0.18);
      const ccx = mx - (dy / len) * bend;
      const ccy = my + (dx / len) * bend;
      const d = `M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${ccx.toFixed(1)},${ccy.toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}`;
      pathsSvg += `<path class="fl ${st}${dim ? " dim" : ""}" d="${d}"/>`;

      const lx = 0.25 * A.x + 0.5 * ccx + 0.25 * B.x;
      const ly = 0.25 * A.y + 0.5 * ccy + 0.25 * B.y;
      const col =
        st === "act"
          ? "var(--page-brand)"
          : st === "bad"
            ? "var(--page-bad)"
            : st === "wait"
              ? "var(--page-warn)"
              : "var(--page-ok)";
      const isActiveEdge = st === "act" || st === "bad" || st === "wait";
      const isFocusedEdge = Boolean(
        filterRole &&
          (f === filterRole || t === filterRole || (filterRole === "handy" && (f === "me" || t === "me"))),
      );
      const quietCls = !isActiveEdge && !isFocusedEdge ? " quiet" : "";
      labsHtml += `<div class="flab${dim ? " dim" : ""}${quietCls}" data-f="${esc(f)}" data-t="${esc(t)}" style="left:${lx}px;top:${ly}px"><i class="d" style="background:${col}"></i>${esc(label)}</div>`;

      if ((st === "act" || st === "bad" || st === "wait") && !dim) {
        const envColor = st === "bad" ? "#E5484D" : st === "act" ? "#FF8A3D" : "#F5A524";
        envsHtml += `<span class="env ${st}" style="offset-path:path('${d}');animation-delay:${(-idx * 0.6).toFixed(2)}s"><svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="3" fill="${envColor}"/><path d="M3.5 7l8.5 6 8.5-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
      }
    });

    $("links").innerHTML = pathsSvg;
    $("nodes").innerHTML = nodesHtml + envsHtml + labsHtml;
    // Keep handoff labels clear of avatars, role text and other labels at each viewport size.
    const arenaRect = ar.getBoundingClientRect();
    const obstacles = [...ar.querySelectorAll(".node,.me,.legend2,.add-role-btn")].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - arenaRect.left, right: r.right - arenaRect.left,
        top: r.top - arenaRect.top, bottom: r.bottom - arenaRect.top };
    });
    const overlaps = (a, b) => a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 4 && a.bottom > b.top - 4;
    const labels = [...$("nodes").querySelectorAll(".flab")].sort((a, b) => Number(a.classList.contains("quiet")) - Number(b.classList.contains("quiet")));
    for (const label of labels) {
      const x = parseFloat(label.style.left);
      const y = parseFloat(label.style.top);
      const w = label.offsetWidth;
      const h = label.offsetHeight;
      const candidates = [[0, 0]];
      for (let d = 16; d <= 128; d += 16) candidates.push([0, -d], [0, d], [-d, 0], [d, 0], [-d, -d], [d, -d], [-d, d], [d, d]);
      for (const [dx, dy] of candidates) {
        const box = { left: x + dx - w / 2, right: x + dx + w / 2, top: y + dy - h / 2, bottom: y + dy + h / 2 };
        if (box.left < 4 || box.right > W - 4 || box.top < 4 || box.bottom > H - 4 || obstacles.some((b) => overlaps(box, b))) continue;
        label.style.left = `${x + dx}px`;
        label.style.top = `${y + dy}px`;
        obstacles.push(box);
        break;
      }
    }
    const setPeekForRole = (roleKey, on) => {
      const k = roleKey === "handy" ? "me" : roleKey;
      $("nodes").querySelectorAll(".flab.quiet").forEach((el) => {
        if (el.dataset.f === k || el.dataset.t === k) el.classList.toggle("peek", on);
      });
    };
    $("nodes").querySelectorAll(".node[data-r]").forEach((b) => {
      b.onclick = () => focusRole(b.dataset.r);
      b.onmouseenter = () => setPeekForRole(b.dataset.r, true);
      b.onmouseleave = () => setPeekForRole(b.dataset.r, false);
    });
    $("me").onmouseenter = () => setPeekForRole("me", true);
    $("me").onmouseleave = () => setPeekForRole("me", false);
    lucide.createIcons();
  }

  function renderGateDock() {
    if (!snapshot) return;
    const current = snapshot.insights?.evidence?.gate === "current" || (snapshot.running && snapshot.state.currentStage === "gate1");
    const historical = snapshot.gateReport && !current;
    const commit = historical ? snapshot.gateReport.commitHash : snapshot.insights?.revision?.commitHash || snapshot.state?.lastCommitHash;
    $("gateCommit").textContent = commit ? `${historical ? "历史 " : ""}#${commit.slice(0, 7)}` : "";
    $("gatePills").innerHTML = GATE_NAMES.map((name) => {
      const info = liveGateChecks[name];
      const cls = info ? current ? info.status : "history" : "";
      const icon = cls === "pass" ? "✓" : cls === "fail" ? "✕" : cls === "running" ? "◌" : "·";
      return `<span class="gpill ${cls}" title="${esc(info?.summary || "等待 Gate 1")}">${icon} ${name}</span>`;
    }).join("");
  }

  // ---------- Floating Role Inspector Panel ----------
  function openPanel(roleId) {
    const panelEl = $("panel");
    if (panelEl && !panelEl.classList.contains("open")) {
      const active = document.activeElement;
      panelTriggerEl = active && active !== document.body && !panelEl.contains(active) ? active : null;
    }
    selRole = roleId;
    const r = getRoleMeta(roleId);
    if (!r) return;
    const st = computeRoleStatus(roleId);
    const ownedFiles = (snapshot?.artifacts || []).filter((f) => (r.files || []).some((h) => f === h || f.startsWith(h.replace("-1.log", ""))));
    const currentOverride = snapshot?.contract?.roleModels?.[roleId] || r.model || "";
    const autoSwitchEnabled = snapshot?.contract?.autoSwitchModel === true;
    const stageSessionId = r.isCustom
      ? snapshot?.state?.customRoleStates?.[roleId]?.sessionId || ""
      : r.stage
        ? snapshot?.state?.stages?.[r.stage]?.sessionId || ""
        : "";
    const roleSelectHtml =
      `<option value="" ${currentOverride === "" ? "selected" : ""}>跟随任务默认模型</option>` +
      buildModelSelectHtml({ prefixExecutor: false, selectedValue: currentOverride, includeHighVariant: true });

    $("panel").innerHTML = `
      <div class="ph">
        <span class="live" style="width:50px;height:50px;display:inline-block">${avaHTML(r.img, r.hue)}</span>
        <div><b>${esc(r.n)}</b><small>${esc(r.du)} · ${esc(st.a)}</small></div>
        <button class="x" id="pc" aria-label="关闭"><i data-lucide="x" class="ico"></i></button>
      </div>
      ${
        r.isCustom
          ? `<div class="ps"><h6><span>挂载插槽与产出</span></h6><div class="skills"><span class="sk">${esc(ROLE_SLOT_LABELS[r.slot] || r.slot)}</span><span class="sk mono">${esc(r.outputFile || "")}</span>${r.readOnlyCode ? `<span class="sk">只读源码保护</span>` : ""}</div></div>`
          : ""
      }
      <div class="ps">
        <h6><span>职责与边界</span></h6>
        <ul class="duty">${(r.duty || []).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
        <ul class="duty no" style="margin-top:6px">${(r.not || []).map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
      </div>
      <div class="ps">
        <h6><span>绑定模型</span><span style="display:inline-flex;align-items:center;gap:6px"><span id="pModelHint" class="skill-status"></span><button type="button" class="model-sync-btn" id="pModelSync" title="重新同步本机可用模型列表"><i data-lucide="refresh-cw" class="ico"></i>同步</button></span></h6>
        <div class="panel-model-row">
          <select id="pModelSel">${roleSelectHtml}</select>
        </div>
        <label class="model-policy-row">
          <input type="checkbox" id="pAutoSwitchChk" ${autoSwitchEnabled ? "checked" : ""} />
          <span>遇限流/超时自动切换备选模型（默认关闭；空转熔断永不自动接棒）</span>
        </label>
      </div>
      <div class="ps">
        <h6><span>Role Skill 规则</span>${r.isCustom ? "" : `<button class="achip" id="pToggleSkill" type="button">查看 / 编辑 ${roleId}.md</button>`}</h6>
        <div class="skills">${(r.sk || []).map((s) => `<span class="sk">${esc(s)}</span>`).join("")}</div>
        ${
          r.isCustom
            ? ""
            : `<div id="pSkillWrap" class="skill-editor" hidden>
                <textarea id="pSkillText" placeholder="加载中..."></textarea>
                <div class="rework-actions">
                  <span id="pSkillStatus" class="skill-status"></span>
                  <button class="btn pri" id="pSaveSkill" type="button">保存 Skill</button>
                </div>
              </div>`
        }
      </div>
      ${
        stageSessionId
          ? `<div class="ps">
              <h6><span>OpenCode Session</span><button class="achip" id="pCopySession" type="button">复制接入命令</button></h6>
              <div class="skills"><span class="sk" style="font-family:var(--page-mono)">${esc(stageSessionId)}</span></div>
            </div>`
          : ""
      }
      ${
        ownedFiles.length
          ? `<div class="ps">
              <h6><span>本任务已落盘产物</span></h6>
              <div class="art-chips">${ownedFiles.map((f) => `<button class="achip" data-open-art="${esc(f)}"><i data-lucide="file-text" class="ico" style="width:12px;height:12px"></i>${esc(f.split("/").pop())}</button>`).join("")}</div>
            </div>`
          : ""
      }
      <div class="pact">
        <button class="btn pri" id="pFilter"><i data-lucide="filter" class="ico"></i>${filterRole === roleId ? "显示全员轨迹" : `只看 ${esc(r.n)}`}</button>
        ${r.isCustom ? `<button class="btn" id="pRemoveRole" style="color:var(--page-bad-ink)">移出本任务</button>` : ""}
      </div>
    `;
    $("panel").classList.add("open");
    lucide.createIcons();
    $("pc").onclick = () => closePanel(true);
    if ($("pCopySession") && stageSessionId) {
      $("pCopySession").onclick = async () => {
        const cmd = `opencode -s ${stageSessionId}`;
        try {
          await navigator.clipboard.writeText(cmd);
          $("pCopySession").textContent = "✓ 已复制";
          setTimeout(() => {
            if ($("pCopySession")) $("pCopySession").textContent = "复制接入命令";
          }, 1800);
        } catch {
          prompt("复制此命令进入该角色 Session：", cmd);
        }
      };
    }
    $("pFilter").onclick = () => {
      filterRole = filterRole === roleId ? null : roleId;
      layoutArena();
      renderChat();
      openPanel(roleId);
    };
    $("pModelSync")?.addEventListener("click", () => refreshModelCatalog(true));
    $("pAutoSwitchChk")?.addEventListener("change", async (e) => {
      if (!selectedTaskId) return;
      const checked = e.target.checked;
      $("pModelHint").textContent = "更新策略...";
      try {
        await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/model-policy`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoSwitchModel: checked }),
        });
        if (snapshot?.contract) snapshot.contract.autoSwitchModel = checked;
        $("pModelHint").textContent = checked ? "已开启自动回退" : "已关闭自动回退";
        setTimeout(() => { if ($("pModelHint")) $("pModelHint").textContent = ""; }, 2000);
      } catch (err) {
        $("pModelHint").textContent = `失败：${err.message}`;
        e.target.checked = !checked;
      }
    });
    $("pModelSel").onchange = async (e) => {
      if (!selectedTaskId) return;
      const newModel = e.target.value;
      $("pModelHint").textContent = "保存中...";
      try {
        const res = await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/role-model`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleId, model: newModel }),
        });
        if (snapshot?.contract) {
          snapshot.contract.roleModels = res.roleModels;
        }
        $("pModelHint").textContent = "✓ 已生效";
        layoutArena();
        renderChat();
      } catch (err) {
        $("pModelHint").textContent = "保存失败";
        alert(err.message);
      }
    };
    if ($("pToggleSkill")) {
      $("pToggleSkill").onclick = async () => {
        const wrap = $("pSkillWrap");
        const opening = wrap.hidden;
        wrap.hidden = !opening;
        if (!opening) return;
        $("pSkillText").value = "加载 Skill...";
        try {
          const data = await api(`/api/skills/${encodeURIComponent(roleId)}`);
          $("pSkillText").value = data.content || "";
        } catch (err) {
          $("pSkillText").value = `加载失败: ${err.message}`;
        }
      };
    }
    if ($("pSaveSkill")) {
      $("pSaveSkill").onclick = async () => {
        $("pSkillStatus").textContent = "保存中...";
        try {
          await api(`/api/skills/${encodeURIComponent(roleId)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: $("pSkillText").value }),
          });
          $("pSkillStatus").textContent = "✓ 已写入 engine/skills/";
        } catch (err) {
          $("pSkillStatus").textContent = "保存失败";
          alert(err.message);
        }
      };
    }
    if ($("pRemoveRole")) {
      $("pRemoveRole").onclick = async () => {
        if (!selectedTaskId) return;
        const res = await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/team`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ removeRoleId: roleId }),
        });
        if (snapshot?.contract) snapshot.contract.customRoles = res.customRoles;
        closePanel();
        renderAll();
        showToast(`已将「${r.n}」移出当前任务`);
      };
    }
    $("panel").querySelectorAll("[data-open-art]").forEach((b) => {
      b.onclick = () => jumpToArtifact(b.dataset.openArt);
    });
    layoutArena();
  }

  function closePanel(restoreFocus = false) {
    const panelEl = $("panel");
    const wasOpen = Boolean(panelEl?.classList.contains("open"));
    const focusWasInside = Boolean(panelEl?.contains(document.activeElement));
    selRole = null;
    panelEl?.classList.remove("open");
    if (restoreFocus && wasOpen && focusWasInside && panelTriggerEl && document.contains(panelTriggerEl)) {
      const target = panelTriggerEl;
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
    panelTriggerEl = null;
    layoutArena();
  }

  function focusRole(roleId) {
    if (selRole === roleId) {
      filterRole = null;
      closePanel();
      renderChat();
      return;
    }
    filterRole = roleId;
    openPanel(roleId);
    renderChat();
  }

  // ---------- Right Panel: Hero Group Chat built from REAL Backend Events ----------
  function groupEventsIntoChat(snap) {
    const items = [];
    const { contract, events, state, running } = snap;
    // Opening user message from locked contract (rendered as compact collapsible requirement card)
    items.push({
      kind: "msg",
      role: "me",
      ts: contract.createdAt,
      isRequirement: true,
      title: contract.title,
      goal: contract.goal,
      body: `<b>${esc(contract.title)}</b><br>${esc(contract.goal)}`,
      mine: true,
    });

    // Group sequential events per stage attempt into clean HANDY chat cards + live thinking box
    let currentCard = null;
    let runId = "earlier";
    for (const ev of events || []) {
      if (ev.type === "task_started") {
        currentCard = null;
        runId = ev.ts;
        const executor = String(ev.summary || "").match(/\bexecutor=([^\s]+)/)?.[1];
        const model = String(ev.summary || "").match(/\bmodel=([^\s]+)/)?.[1];
        const config = [executor, model].filter(Boolean).join(" · ");
        items.push({ kind: "sys", runId, ts: ev.ts, eventType: ev.type, ic: "sparkles", text: `Handy 启动本次执行${config ? `（${config}）` : ""}` });
        continue;
      }
      if (ev.type === "stage_started") {
        const r = getRoleMeta(ev.role || "handy");
        const stepName = ev.data?.customRoleId
          ? `${r.du} · ${ev.data.outputFile || ""}`
          : STEP_LABELS.find((s) => s.id === ev.stage)?.label || ev.stage;
        items.push({ kind: "sys", runId, ts: ev.ts, eventType: ev.type, stage: ev.stage, ic: "arrow-right-left", text: `「${stepName}」交给 ${r.n}` });
        currentCard = {
          kind: "msg",
          runId,
          role: ev.role || "handy",
          stage: ev.stage,
          ts: ev.ts,
          lines: [],
          body: "",
          artifacts: [],
          live: true,
          failed: false,
        };
        items.push(currentCard);
        continue;
      }
      if (ev.type === "agent_output" || ev.type === "gate_check") {
        if (!currentCard || currentCard.stage !== ev.stage) {
          currentCard = {
            kind: "msg",
            runId,
            role: ev.role || "handy",
            stage: ev.stage,
            ts: ev.ts,
            lines: [],
            body: "",
            artifacts: [],
            live: true,
            failed: false,
          };
          items.push(currentCard);
        }
        currentCard.lines.push(ev.summary);
        currentCard.lastTs = ev.ts;
        if (ev.data?.retry) items.push({ kind: "sys", runId, ts: ev.ts, stage: ev.stage, eventType: "retry", tone: "warning", ic: "rotate-cw", text: ev.summary });
        continue;
      }
      if (["gate_result", "cr_result", "qa_result"].includes(ev.type)) {
        const title = ({ gate_result: "运行验证", cr_result: "代码审查", qa_result: "验收测试" })[ev.type];
        items.push({ kind: "sys", runId, ts: ev.ts, stage: ev.stage, eventType: ev.type,
          tone: ev.data?.passed === true ? "success" : ev.data?.passed === false ? "danger" : "neutral",
          ic: ev.data?.passed === true ? "check" : ev.data?.passed === false ? "circle-alert" : "info",
          text: `${title}本轮${ev.data?.passed === true ? "已通过" : ev.data?.passed === false ? "有未通过项" : "结果待验证"}` });
        continue;
      }
      if (ev.type === "auto_decision" && ev.data?.decision) {
        if (currentCard) currentCard.decision = ev.data.decision;
        continue;
      }
      if (ev.type === "stage_completed") {
        if (currentCard && currentCard.stage === ev.stage) {
          currentCard.live = false;
          currentCard.completed = true;
          const STAGE_DONE_ZH = {
            spec: "需求规格与验收标准（AC）已锁定落盘",
            ui: "设计令牌（design-tokens）与可交互原型已定稿",
            arch: "架构设计与接口契约已锁定",
            implement: "全栈功能实现已完成并提交检查点",
            gate1: "Gate 1 确定性硬门禁全部通过",
            cr: "独立 Code Review 复查已完成",
            qa: "独立黑盒 QA 验收已完成",
            deliver: "醒来 5 分钟验货包已整理就绪",
          };
          const rawSummary = String(ev.summary || "").trim();
          const friendly = /^Stage\s+[a-z0-9_-]+\s+completed$/i.test(rawSummary)
            ? STAGE_DONE_ZH[ev.stage] || rawSummary
            : rawSummary;
          currentCard.body = esc(friendly);
          const paths = Array.isArray(ev.data?.artifactPaths) ? ev.data.artifactPaths : [];
          currentCard.artifacts = paths
            .map((p) => {
              const m = String(p).match(/((?:artifacts|bundle)\/.+)$/);
              return m ? m[1] : null;
            })
            .filter(Boolean);
        }
        currentCard = null;
        continue;
      }
      if (ev.type === "stage_failed") {
        if (currentCard && currentCard.stage === ev.stage) {
          currentCard.live = false;
          currentCard.failed = true;
          currentCard.body = `<span style="color:var(--page-bad-ink)">${esc(ev.summary)}</span>`;
        }
        currentCard = null;
        continue;
      }
      if (ev.type === "preview_ready" && ev.data?.url) {
        items.push({
          kind: "preview",
          runId,
          url: String(ev.data.url),
          port: ev.data.port,
          commitHash: ev.data.commitHash || state.lastCommitHash || "",
          gatePassed: Boolean(ev.data.gatePassed),
        });
        continue;
      }
      if (ev.type === "report_generated" && ev.data?.url) {
        items.push({
          kind: "report",
          runId,
          ts: ev.ts,
          text: ev.summary,
          url: String(ev.data.url),
        });
        continue;
      }
      if (ev.type === "task_delivered") {
        items.push({ kind: "sys", runId, ts: ev.ts, eventType: ev.type, tone: "success", ic: "coffee", text: `交付包已生成 · Commit #${state.lastCommitHash || ""}` });
      }
      if (ev.type === "task_aborted") {
        items.push({ kind: "sys", runId, ts: ev.ts, eventType: ev.type, tone: "danger", ic: "circle-alert", text: `本次执行已暂停：${String(ev.summary || "").slice(0, 140)}` });
      }
    }

    // Only keep live cursor on the last card if backend is actually running right now
    const lastStageCard = items.findLast((it) => it.kind === "msg" && it.stage);
    items.forEach((it) => {
      if (it.kind === "msg" && it.live && (!running || it !== lastStageCard)) {
        it.live = false;
        if (!it.body) it.body = running ? "执行中..." : "已暂停在此阶段（可点击上方「继续执行」续跑）";
      }
    });
    return items;
  }

  const thinkScrollState = new Map();

  function organizeChatRounds(cards) {
    const blocks = [];
    const rounds = new Map();
    for (const card of cards) {
      if (!card.runId) { blocks.push(card); continue; }
      if (!rounds.has(card.runId)) {
        const round = { kind: "round", runId: card.runId, items: [] };
        rounds.set(card.runId, round); blocks.push(round);
      }
      rounds.get(card.runId).items.push(card);
    }
    const all = [...rounds.values()];
    all.forEach((round, index) => {
      round.latest = index === all.length - 1;
      round.stageCount = round.items.filter((c) => c.kind === "msg" && c.stage).length;
      round.eventCount = round.items.filter((c) => c.kind === "sys" || c.kind === "report").length;
      const grouped = [];
      for (const item of round.items) {
        if (item.kind === "sys" || item.kind === "report") {
          if (grouped.at(-1)?.kind !== "timeline") grouped.push({ kind: "timeline", events: [] });
          grouped.at(-1).events.push(item);
        } else grouped.push(item);
      }
      round.items = grouped;
    });
    return blocks;
  }

  function buildRoundDigest(round, snap) {
    const stageCards = round.items.filter((c) => c.kind === "msg" && c.stage);
    const labelOf = (stageId) => STEP_LABELS.find((s) => s.id === stageId)?.label || stageId;
    const completedNames = [];
    const seenDone = new Set();
    let artifactCount = 0;
    for (const sc of stageCards) {
      if (sc.completed && !seenDone.has(sc.stage)) {
        seenDone.add(sc.stage);
        completedNames.push(labelOf(sc.stage));
      }
      artifactCount += sc.artifacts?.length || 0;
    }
    const prevDoneCount = STEP_LABELS.filter((s) => isStageActive(s.id) && snap.state.stages?.[s.id]?.status === "done").length;
    let doneText = completedNames.length
      ? `${completedNames.join("、")}${artifactCount ? ` · 产出 ${artifactCount} 份文件` : ""}`
      : round.latest && prevDoneCount > 0
      ? `本轮暂无新完成阶段（累计已完成 ${prevDoneCount} 个前置阶段）`
      : "本轮暂无已完成阶段";

    let statusLabel = "状态";
    let statusText = "";
    let statusTone = "";
    let nextText = "";

    const failedCard = [...stageCards].reverse().find((sc) => sc.failed);
    const liveCard = [...stageCards].reverse().find((sc) => sc.live);
    const failure = snap.insights?.failure;
    const evidence = snap.insights?.evidence || {};

    if (round.latest) {
      if (snap.running) {
        const act = currentActivity();
        const stageId = snap.state.currentStage;
        const actor = getRoleMeta(liveCard?.role || ({ spec: "pm", ui: "ui", arch: "arch", implement: "eng", gate1: "handy", cr: "arch", qa: "qa", deliver: "handy" })[stageId] || "handy");
        statusLabel = "当前";
        statusText = `${act.label}（${actor.n} · ${labelOf(stageId)}）`;
        statusTone = "tone-live";
        nextText = "实时同步中，可随时查看下方阶段详情或点「停止」暂停";
      } else if (failure) {
        statusLabel = "卡点";
        statusText = `${labelOf(failure.stage || snap.state.currentStage)}阶段：${failure.title}`;
        statusTone = "tone-bad";
        nextText = snap.insights?.recovery?.canRetry
          ? "点击上方「修复并重试」或「换模型重试」继续推进"
          : "自动修复次数已达上限，可换模型重试或在下方输入调整意见";
      } else if (snap.state.status === "waiting_user") {
        statusLabel = "待你拍板";
        statusText = "小彩已产出交互原型，确认后才会进入架构与开发";
        statusTone = "tone-decide";
        nextText = "试玩下方原型，满意点击「批准开工」，否则填写修改意见";
      } else if (snap.state.status === "delivered") {
        statusLabel = "结论";
        statusText = evidence.deliveryReady ? "当前版本已完成并通过全部验收" : "交付包已生成，当前代码改动待重新验证";
        statusTone = evidence.deliveryReady ? "tone-ok" : "tone-warn";
        nextText = "切到「成果」查看预览与截图，或在下方提出返工意见";
      } else {
        statusLabel = "当前";
        statusText = `已暂停在「${labelOf(snap.state.currentStage)}」检查点`;
        statusTone = "tone-warn";
        nextText = "点击上方「继续执行」从检查点恢复";
      }
    } else {
      statusLabel = "结果";
      if (failedCard) {
        statusText = `在「${labelOf(failedCard.stage)}」阶段中止，已保留检查点`;
        statusTone = "tone-bad";
      } else if (completedNames.length) {
        statusText = `已完成 ${completedNames.length} 个阶段`;
        statusTone = "tone-ok";
      } else {
        statusText = "历史执行记录（可展开查看明细）";
      }
    }

    const rows = [
      `<span class="round-digest-k">已完成</span><span class="round-digest-v">${esc(doneText)}</span>`,
      `<span class="round-digest-k">${esc(statusLabel)}</span><span class="round-digest-v ${statusTone}">${esc(statusText)}</span>`,
    ];
    if (nextText) {
      rows.push(`<span class="round-digest-k">下一步</span><span class="round-digest-v">${esc(nextText)}</span>`);
    }
    return `<div class="round-digest" aria-label="本轮执行结论">${rows.join("")}</div>`;
  }

  function renderChat(preserveScroll = false) {
    if (!snapshot) return;
    const focused = document.activeElement;
    const restoreReqFocus = focused?.id === "reqToggleBtn";
    const focusedDetail = $("msgs").contains(focused) ? focused?.closest("details[data-stage-key],details[data-round-key],details[data-think-key]") : null;
    const focusAttribute = focusedDetail ? ["data-stage-key", "data-round-key", "data-think-key"].find((a) => focusedDetail.hasAttribute(a)) : null;
    const focusKey = focusAttribute ? focusedDetail.getAttribute(focusAttribute) : null;
    const focusTarget = focused?.matches("summary") ? "summary" : focused?.matches("[data-av-role]") ? "[data-av-role]"
      : focused?.matches("[data-open-art]") ? `[data-open-art="${CSS.escape(focused.dataset.openArt)}"]` : null;
    const activeFan = getActiveFanOrder();
    $("cTitle").textContent = snapshot.contract.title;
    $("cSub").textContent = `${activeFan.length} 位专家 + Handy 总控 · 点头像只看某人`;

    $("cMembers").innerHTML = activeFan
      .map((id) => {
        const m = getRoleMeta(id);
        const sty = m.hue ? ` style="filter:hue-rotate(${m.hue}deg)"` : "";
        return `<button class="mbtn ${filterRole === id ? "on" : ""}" data-r="${esc(id)}" title="只看 ${esc(m.n)}"><img alt="" src="${m.img}"${sty}></button>`;
      })
      .join("");
    $("cMembers").classList.toggle("has-on", Boolean(filterRole));
    $("cMembers").querySelectorAll(".mbtn").forEach((b) => {
      b.onclick = () => {
        filterRole = filterRole === b.dataset.r ? null : b.dataset.r;
        if ($("rightPane")?.dataset.mobRoles === "open") {
          $("rightPane").dataset.mobRoles = "closed";
          $("mobRoleFilterBtn")?.setAttribute("aria-expanded", "false");
        }
        layoutArena();
        renderChat();
      };
    });
    if ($("mobRoleFilterBtn")) {
      const fr = filterRole ? getRoleMeta(filterRole) : null;
      $("mobRoleFilterBtn").classList.toggle("on", Boolean(fr));
      if ($("mobRoleFilterLabel")) $("mobRoleFilterLabel").textContent = fr ? fr.n : "角色";
    }

    // Filter bar
    const fbar = $("fbar");
    if (filterRole) {
      const r = getRoleMeta(filterRole);
      fbar.innerHTML = `<img alt="" src="${r.img}"${r.hue ? ` style="filter:hue-rotate(${r.hue}deg)"` : ""}><div class="ft"><b>只看 ${esc(r.n)}</b><small>${esc(r.du)} · 实时轨迹与产出</small></div><button class="fclr" id="clearFilterBtn" title="显示全员"><i data-lucide="x" class="ico"></i></button>`;
      fbar.classList.add("on");
      $("clearFilterBtn").onclick = () => {
        filterRole = null;
        closePanel();
        renderChat();
      };
    } else {
      fbar.classList.remove("on");
      fbar.innerHTML = "";
    }

    const msgsEl = $("msgs");
    const wasBottom = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 90;
    const prevMsgsScrollTop = msgsEl.scrollTop;
    // Snapshot live trace scroll state before re-render so sticky-bottom or user scroll-up is preserved cleanly
    msgsEl.querySelectorAll(".think[data-think-key] .tx").forEach((el) => {
      const key = el.closest(".think")?.dataset.thinkKey;
      if (!key) return;
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
      thinkScrollState.set(key, { pinned: atBottom, scrollTop: el.scrollTop });
    });

    const cards = groupEventsIntoChat(snapshot).filter((it) => {
      if (!filterRole || it.kind === "preview" || it.kind === "report") return true;
      if (it.kind === "sys") return it.text.includes(getRoleMeta(filterRole).n);
      if (filterRole === "handy") return it.role === "handy" || it.role === "me";
      return it.role === filterRole;
    });

    const hasProto = (snapshot.artifacts || []).includes("artifacts/prototype.html");
    const protoUrl = hasProto
      ? `/api/tasks/${encodeURIComponent(snapshot.taskId)}/file?path=${encodeURIComponent("artifacts/prototype.html")}`
      : "";
    const protoReviewCardHtml =
      hasProto && snapshot.state.status === "waiting_user" && !snapshot.running
        ? `
          <div class="proto-card" id="protoReviewCard">
            <div class="proto-hd">
              <span class="proto-kicker"><i data-lucide="layout-template" class="ico" style="width:14px;height:14px"></i>小彩交互原型待你拍板（确认后再开发）</span>
              <a class="achip" href="${protoUrl}" target="_blank" rel="noopener"><i data-lucide="external-link" class="ico" style="width:12px;height:12px"></i>新窗口全屏体验</a>
            </div>
            <p class="proto-sub">你可以直接在下方试玩表单、筛选、空态与 390px 移动预览；满意后点击「批准开工」，阿构与阿铁将按此原型 1:1 施工，避免开发期反复返工。</p>
            <iframe class="proto-frame" sandbox="allow-scripts allow-forms allow-modals" src="${protoUrl}" title="小彩交互原型预览"></iframe>
            <div class="proto-actions">
              <button type="button" class="btn pri" id="approveUiBtn"><i data-lucide="check-circle-2" class="ico"></i>原型符合要求 · 批准阿构/阿铁开工</button>
            </div>
            <div class="proto-revise">
              <textarea id="reviseUiInput" rows="2" placeholder="如果原型布局、配色或交互不符合预期，直接写下修改意见（只重跑小彩 1~2 分钟改原型，不动开发）..."></textarea>
              <div class="rework-actions">
                <span class="skill-status" id="reviseUiHint"></span>
                <button type="button" class="btn" id="reviseUiBtn"><i data-lucide="brush" class="ico"></i>让小彩修改原型</button>
              </div>
            </div>
          </div>
        `
        : "";

    const emptyRoleHtml =
      cards.length === 0 && !protoReviewCardHtml
        ? (() => {
            const r = filterRole ? getRoleMeta(filterRole) : null;
            const sty = r?.hue ? ` style="filter:hue-rotate(${r.hue}deg)"` : "";
            return `
              <div class="chat-empty">
                ${r ? `<img alt="" src="${r.img}"${sty}>` : ""}
                <b>${r ? `${esc(r.n)} 暂无筛选后的群聊轨迹` : "暂无协作轨迹"}</b>
                <p>${r ? `可以切到「产物文件」直接查看 ${esc(r.n)} 产出的文档，或切回全员查看完整上下游交接。` : "任务启动后，所有角色的实时思考与交付记录都会在这里同步呈现。"}</p>
                ${r ? `<button type="button" class="btn" id="emptyShowAllBtn">显示全员轨迹</button>` : ""}
              </div>
            `;
          })()
        : "";

    const renderCard = (c) => {
        if (c.kind === "round") {
          const key = `${snapshot.taskId}:${c.runId}`;
          const open = roundCardOpen.has(key) ? roundCardOpen.get(key) : c.latest;
          const digestHtml = buildRoundDigest(c, snapshot);
          return `<details class="round-card" data-round-key="${esc(key)}" ${open ? "open" : ""}><summary>
            <span class="round-dot ${c.latest && snapshot.running ? "live" : ""}"></span><b>${c.runId === "earlier" ? "执行记录" : c.latest ? "最近执行" : "较早执行"}</b>
            ${c.runId === "earlier" ? "" : `<time>${fmtTime(c.runId)}</time>`}<span>${c.stageCount} 阶段记录 · ${c.eventCount} 事件</span><i data-lucide="chevron-down" class="ico disclosure-chevron"></i>
          </summary><div class="round-body">${digestHtml}${c.items.map(renderCard).join("")}</div></details>`;
        }
        if (c.kind === "timeline") {
          return `<ol class="event-timeline" aria-label="系统事件">${c.events.map((event) => `<li class="${esc(event.tone || "neutral")}">
            <span class="event-dot"><i data-lucide="${event.ic || (event.kind === "report" ? "file-check-2" : "circle")}" class="ico"></i></span>
            <div class="event-copy"><span>${esc(event.text)}</span>${event.kind === "report" ? `<a href="${esc(event.url)}" target="_blank" rel="noopener">查看报告 ↗</a>` : ""}</div>
            ${event.ts ? `<time>${fmtTime(event.ts)}</time>` : ""}</li>`).join("")}</ol>`;
        }
        if (c.kind === "sys") {
          return `<div class="sys"><span><i data-lucide="${c.ic || "info"}" class="ico" style="width:13px;height:13px"></i>${esc(c.text)}</span></div>`;
        }
        if (c.kind === "preview") {
          const current = !!c.commitHash && !!snapshot.preview?.commitHash && snapshot.insights?.evidence?.preview === "current" && snapshot.preview?.url === c.url
            && (snapshot.preview?.commitHash?.startsWith(c.commitHash) || c.commitHash?.startsWith(snapshot.preview?.commitHash));
          return `
            <div class="early-pv">
              <div>
                <b><i data-lucide="rocket" class="ico" style="width:13px;height:13px"></i>${current ? "当前代码预览已就绪" : "历史预览记录"}（Commit #${esc(c.commitHash)}）</b>
                <small>${current ? "运行验证已通过，CR / QA 完成情况以交付页为准" : "当前版本的预览与验收状态见「交付与截图」"}</small>
              </div>
              ${current ? `<a class="btn pri" href="${esc(snapshot.preview.url)}" target="_blank" rel="noopener">打开预览 :${esc(c.port || "")} ↗</a>` : ""}
            </div>
          `;
        }
        if (c.kind === "report") {
          return `<div class="sys"><span><i data-lucide="file-check-2" class="ico" style="width:13px;height:13px"></i>${esc(c.text)} · <a href="${esc(c.url)}" target="_blank" rel="noopener" style="color:var(--page-brand-ink);font-weight:600">打开报告 ↗</a></span></div>`;
        }
        if (c.isRequirement) {
          const rawGoal = String(c.goal || "").trim();
          const isLong = rawGoal.length > 90 || rawGoal.split("\n").length > 3;
          const expanded = reqCardOpen.get(snapshot.taskId) === true;
          return `
            <section class="req-card" aria-label="原始任务需求">
              <div class="req-head">
                <span class="req-kicker">原始需求</span>
                <span class="req-title">${esc(c.title || snapshot.contract.title)}</span>
                <time>${fmtTime(c.ts)}</time>
              </div>
              <div class="req-body${isLong && !expanded ? " clamped" : ""}">${esc(rawGoal)}</div>
              ${isLong ? `<button type="button" class="req-toggle" id="reqToggleBtn" aria-expanded="${expanded}">${expanded ? "收起需求" : "展开完整需求"}</button>` : ""}
            </section>
          `;
        }

        const isMe = c.role === "me";
        const isHandy = c.role === "handy";
        const r = isMe ? { n: "你", du: "任务契约", img: ROLES.handy.img, hue: 0 } : getRoleMeta(c.role);
        const lines = c.lines || [];
        const thinkKey = `${snapshot.taskId}:${c.role}:${c.stage || "message"}:${c.ts}`;
        const savedScroll = thinkScrollState.get(thinkKey);
        const showJumpBtn = Boolean(c.live && savedScroll && !savedScroll.pinned);
        const thinkBlock =
          lines.length || c.live
            ? `<details class="think ${c.live ? "live" : ""}" data-think-key="${esc(thinkKey)}" ${(traceCardOpen.has(thinkKey) ? traceCardOpen.get(thinkKey) : c.live || lines.length <= 8) ? "open" : ""}>
                 <summary>
                   <i data-lucide="brain" class="ico"></i>
                   <span>${c.live ? `实时执行记录 · ${lines.length} 条` : `执行记录 · ${lines.length} 条`}</span>
                   ${c.live ? `<span class="think-hb" data-since="${esc(c.lastTs || c.ts || "")}"><i class="hb-dot"></i><em class="hb-txt">推理中 00:00</em></span>` : ""}
                   ${showJumpBtn ? `<button type="button" class="think-pin-btn" data-pin-think="${esc(thinkKey)}">↓ 跟踪最新</button>` : ""}
                   <i data-lucide="chevron-down" class="ico chev"></i>
                 </summary>
                 <div class="tx">${esc(lines.slice(-80).join("\n") || "正在调用模型并准备执行工具...")}</div>
                 ${c.live ? renderTeaTipHtml(c.stage || c.role, thinkKey) : ""}
               </details>`
            : "";

        const artHtml = c.artifacts?.length
          ? `<div class="art-chips">${c.artifacts
              .map(
                (a) =>
                  `<button class="achip" data-open-art="${esc(a)}"><i data-lucide="file-text" class="ico" style="width:12px;height:12px"></i>${esc(a.split("/").pop())}</button>`,
              )
              .join("")}</div>`
          : "";

        const decHtml = c.decision
          ? `<div class="dc"><div class="k">自动决策已透明推进（醒后可切换）</div><div class="q">${esc(c.decision.topic)} → ${esc(c.decision.chosen)}</div><div class="r">${esc(c.decision.rationale)}</div></div>`
          : "";

        if (c.stage) {
          const open = stageCardOpen.has(thinkKey) ? stageCardOpen.get(thinkKey) : c.live;
          const label = STEP_LABELS.find((s) => s.id === c.stage)?.label || c.stage;
          const status = c.failed ? "需处理" : c.live ? "进行中" : c.completed ? "已完成" : "已暂停";
          const tone = c.failed ? "failed" : c.live ? "live" : c.completed ? "done" : "paused";
          return `<details class="stage-card ${tone}" data-stage-key="${esc(thinkKey)}" ${open ? "open" : ""}>
            <summary>${c.role === "handy" ? `<span class="avw stage-avatar">${avaHTML(r.img)}</span>` : `<button type="button" class="avw stage-avatar" data-av-role="${esc(c.role)}" aria-label="只看 ${esc(r.n)}">${avaHTML(r.img)}</button>`}
              <div class="stage-heading"><b>${esc(r.n)} · ${esc(label)}${c.live ? miHTML(snapshot.contract, c.role) : ""}</b><small>${lines.length} 条记录${c.artifacts?.length ? ` · ${c.artifacts.length} 份产物` : ""}</small></div>
              <span class="stage-status">${status}</span><time>${fmtTime(c.ts)}</time><i data-lucide="chevron-down" class="ico disclosure-chevron"></i>
            </summary><div class="stage-content">${c.body ? `<div class="bd">${c.body}</div>` : ""}${artHtml}${thinkBlock}${decHtml}</div></details>`;
        }

        return `
          <div class="m ${isMe || isHandy ? "mine" : ""} ${isHandy ? "auto" : ""} ${c.live ? "livem" : ""}">
            <span class="avw live" data-av-role="${isMe ? "handy" : c.role}">${avaHTML(r.img)}</span>
            <div style="min-width:0">
              <div class="hd">
                <b>${esc(r.n)}</b>
                <span style="font-size:11px;color:var(--page-ink-4)">${esc(r.du)}</span>
                ${!isMe ? miHTML(snapshot.contract, c.role) : ""}
                <span class="tm">${c.live ? "LIVE" : fmtTime(c.ts)}</span>
              </div>
              ${thinkBlock}
              ${c.body ? `<div class="bd">${c.body}</div>` : ""}
              ${artHtml}
              ${decHtml}
            </div>
          </div>
        `;
      };
    msgsEl.innerHTML = emptyRoleHtml || organizeChatRounds(cards).map(renderCard).join("") + protoReviewCardHtml;
    for (const [attribute, selector, memory] of [["stageKey", "details[data-stage-key]", stageCardOpen], ["roundKey", "details[data-round-key]", roundCardOpen], ["thinkKey", "details[data-think-key]", traceCardOpen]]) {
      msgsEl.querySelectorAll(selector).forEach((detail) => {
        detail.querySelector("summary").addEventListener("click", (event) => {
          if (event.target.closest("details") === detail && !event.target.closest("button,a")) detail.dataset.userToggle = "true";
        });
        detail.addEventListener("toggle", () => {
          if (detail.isConnected && detail.dataset.userToggle === "true") memory.set(detail.dataset[attribute], detail.open);
          delete detail.dataset.userToggle;
        });
      });
    }

    if ($("reqToggleBtn")) {
      $("reqToggleBtn").onclick = () => {
        const cur = reqCardOpen.get(snapshot.taskId) === true;
        reqCardOpen.set(snapshot.taskId, !cur);
        renderChat(true);
        $("reqToggleBtn")?.focus({ preventScroll: true });
      };
    }

    if ($("emptyShowAllBtn")) {
      $("emptyShowAllBtn").onclick = () => {
        filterRole = null;
        closePanel();
        renderChat();
      };
    }
    if ($("approveUiBtn")) {
      $("approveUiBtn").onclick = async () => {
        if (!selectedTaskId) return;
        $("approveUiBtn").disabled = true;
        $("approveUiBtn").textContent = "正在启动阿构与阿铁...";
        try {
          await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/approve-ui`, { method: "POST" });
          await refreshTasks();
          await refreshArtifactsQuiet();
          renderAll();
        } catch (err) {
          alert(`启动失败：${err.message}`);
          $("approveUiBtn").disabled = false;
        }
      };
    }
    if ($("reviseUiBtn")) {
      $("reviseUiBtn").onclick = async () => {
        if (!selectedTaskId) return;
        const feedback = ($("reviseUiInput")?.value || "").trim();
        if (!feedback) {
          if ($("reviseUiHint")) $("reviseUiHint").textContent = "请先填写原型修改意见";
          return;
        }
        $("reviseUiBtn").disabled = true;
        if ($("reviseUiHint")) $("reviseUiHint").textContent = "已发给小彩重画原型...";
        try {
          await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/revise-ui`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ feedback }),
          });
          await refreshTasks();
          await refreshArtifactsQuiet();
          renderAll();
        } catch (err) {
          alert(`提交修改失败：${err.message}`);
          $("reviseUiBtn").disabled = false;
        }
      };
    }

    msgsEl.querySelectorAll("[data-open-art]").forEach((b) => {
      b.onclick = () => jumpToArtifact(b.dataset.openArt);
    });
    msgsEl.querySelectorAll("[data-av-role]").forEach((el) => {
      el.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const rid = el.dataset.avRole;
        if (rid && rid !== "handy") focusRole(rid);
      };
    });

    // Quick action chips above composer
    $("qk").innerHTML = [
      { id: "art", text: "产物文件" },
      { id: "del", text: "成果与截图" },
      { id: "new", text: "配置新任务" },
    ]
      .map((q) => `<button data-qk="${q.id}">${q.text}</button>`)
      .join("");
    $("qk").querySelectorAll("button").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.qk === "art") switchRightTab("artifacts");
        else if (b.dataset.qk === "del") switchRightTab("delivery");
        else if (b.dataset.qk === "new") openNewTaskModal();
      };
    });

    lucide.createIcons();

    // Auto-pin every live/default trace box to the bottom so latest logs are always visible;
    // respect manual scroll-up and let users re-pin via "↓ 跟踪最新".
    msgsEl.querySelectorAll(".think[data-think-key]").forEach((det) => {
      const key = det.dataset.thinkKey;
      const tx = det.querySelector(".tx");
      if (!key || !tx) return;
      const saved = thinkScrollState.get(key);
      const shouldPin = !saved || saved.pinned;
      if (shouldPin) {
        tx.scrollTop = tx.scrollHeight;
        thinkScrollState.set(key, { pinned: true, scrollTop: tx.scrollTop });
      } else {
        tx.scrollTop = Math.min(saved.scrollTop, tx.scrollHeight);
      }
      tx.onscroll = () => {
        const atBottom = tx.scrollHeight - tx.scrollTop - tx.clientHeight < 28;
        const prev = thinkScrollState.get(key);
        thinkScrollState.set(key, { pinned: atBottom, scrollTop: tx.scrollTop });
        if (det.classList.contains("live") && (!prev || prev.pinned !== atBottom)) {
          const summary = det.querySelector("summary");
          const existingBtn = summary?.querySelector(".think-pin-btn");
          if (!atBottom && !existingBtn && summary) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "think-pin-btn";
            btn.textContent = "↓ 跟踪最新";
            btn.onclick = (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              tx.scrollTop = tx.scrollHeight;
              thinkScrollState.set(key, { pinned: true, scrollTop: tx.scrollTop });
              btn.remove();
            };
            const chev = summary.querySelector(".chev");
            summary.insertBefore(btn, chev || null);
          } else if (atBottom && existingBtn) {
            existingBtn.remove();
          }
        }
      };
      det.querySelector(".think-pin-btn")?.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        tx.scrollTop = tx.scrollHeight;
        thinkScrollState.set(key, { pinned: true, scrollTop: tx.scrollTop });
        ev.currentTarget.remove();
      });
    });

    msgsEl.querySelectorAll("[data-tea-next]").forEach((btn) => {
      btn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const key = btn.dataset.teaNext;
        const box = btn.closest(".tea-tip");
        const stage = box?.dataset.teaStage || "";
        teaTipOffsetMap.set(key, (teaTipOffsetMap.get(key) || 0) + 1);
        if (box) {
          const temp = document.createElement("div");
          temp.innerHTML = renderTeaTipHtml(stage, key);
          const nextBox = temp.firstElementChild;
          if (nextBox) {
            box.replaceWith(nextBox);
            nextBox.querySelector("[data-tea-next]").onclick = btn.onclick;
            lucide.createIcons();
          }
        }
      };
    });

    annotateGlossary(msgsEl);
    if (restoreReqFocus) {
      $("reqToggleBtn")?.focus({ preventScroll: true });
    } else if (focusAttribute && focusTarget) {
      const detail = [...msgsEl.querySelectorAll(`details[${focusAttribute}]`)].find((el) => el.getAttribute(focusAttribute) === focusKey);
      detail?.querySelector(focusTarget)?.focus({ preventScroll: true });
    }

    if (!preserveScroll || wasBottom) {
      msgsEl.scrollTop = msgsEl.scrollHeight;
    } else {
      msgsEl.scrollTop = prevMsgsScrollTop;
    }
    updateLiveHeartbeats();
  }

  function updateLiveHeartbeats() {
    document.querySelectorAll(".think-hb[data-since]").forEach((el) => {
      const since = Date.parse(el.dataset.since || "");
      const sec = Number.isFinite(since) ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0;
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      const txt = el.querySelector(".hb-txt");
      if (txt) {
        txt.textContent = sec >= 8 ? `深度推理中 ${mm}:${ss}` : `实时推流 ${mm}:${ss}`;
      }
    });
  }
  setInterval(updateLiveHeartbeats, 1000);

  // ---------- Artifacts & Delivery Right Tabs ----------
  async function jumpToArtifact(relPath) {
    if (relPath.endsWith(".png")) {
      openLightbox(`/api/tasks/${encodeURIComponent(selectedTaskId)}/file?path=${encodeURIComponent(relPath)}`, relPath);
      return;
    }
    artifactsSubMode = "files";
    switchRightTab("artifacts");
    await loadArtifact(relPath);
  }

  async function loadTaskDiff(opts = {}) {
    if (!selectedTaskId) return;
    const taskId = selectedTaskId;
    const scope = opts.scope ?? (diffState.taskId === taskId ? diffState.scope : "auto");
    const commit = opts.commit !== undefined ? opts.commit : (diffState.taskId === taskId ? diffState.commit : "");
    const seq = ++diffState.requestSeq;
    diffState = {
      ...diffState,
      taskId,
      scope,
      commit,
      loading: true,
      error: "",
      ...(opts.resetFile ? { selectedFile: null } : {}),
    };
    if (rightTab === "artifacts" && artifactsSubMode === "diff") renderArtifactsView();
    try {
      const params = new URLSearchParams();
      if (scope) params.set("scope", scope);
      if (commit && scope === "commit") params.set("commit", commit);
      const data = await api(`/api/tasks/${encodeURIComponent(taskId)}/diff?${params.toString()}`);
      if (selectedTaskId !== taskId || diffState.requestSeq !== seq) return;
      const keepSelected = diffState.selectedFile && data.files?.some((f) => f.path === diffState.selectedFile)
        ? diffState.selectedFile
        : null;
      diffState = {
        ...diffState,
        taskId,
        scope: data.activeScope || scope,
        commit: data.selectedCommit?.hash || commit,
        selectedFile: keepSelected,
        loading: false,
        error: "",
        data,
      };
    } catch (err) {
      if (selectedTaskId !== taskId || diffState.requestSeq !== seq) return;
      diffState = { ...diffState, taskId, loading: false, error: err.message || "加载变更失败", data: null };
    }
    if (rightTab === "artifacts") renderArtifactsView();
  }

  function renderDiffPatchHtml(patch) {
    if (!patch) return "";
    return `<pre class="diff-code">${patch
      .split("\n")
      .map((line) => {
        const cls = line.startsWith("@@")
          ? "dl-hunk"
          : line.startsWith("+") && !line.startsWith("+++")
            ? "dl-add"
            : line.startsWith("-") && !line.startsWith("---")
              ? "dl-del"
              : "dl-ctx";
        return `<span class="diff-line ${cls}">${esc(line || " ")}</span>`;
      })
      .join("")}</pre>`;
  }

  function buildArtSubtabsHtml(fileCount) {
    const diffCount = diffState.taskId === selectedTaskId && diffState.data?.available
      ? diffState.data.stats?.files ?? 0
      : null;
    return `
      <div class="art-subtabs" role="tablist" aria-label="产物子视图">
        <button type="button" class="art-subtab ${artifactsSubMode === "files" ? "on" : ""}" data-artsub="files" role="tab" aria-selected="${artifactsSubMode === "files"}">
          <i data-lucide="file-text" class="ico"></i>产物文件<em>${fileCount}</em>
        </button>
        <button type="button" class="art-subtab ${artifactsSubMode === "diff" ? "on" : ""}" data-artsub="diff" role="tab" aria-selected="${artifactsSubMode === "diff"}">
          <i data-lucide="git-compare-arrows" class="ico"></i>代码变更 Diff${diffCount !== null ? `<em>${diffCount}</em>` : ""}
        </button>
      </div>
    `;
  }

  function bindArtSubtabs(el) {
    el.querySelectorAll("[data-artsub]").forEach((btn) => {
      btn.onclick = () => {
        const mode = btn.dataset.artsub;
        if (mode === artifactsSubMode) return;
        artifactsSubMode = mode;
        if (mode === "diff" && (diffState.taskId !== selectedTaskId || (!diffState.data && !diffState.loading))) {
          loadTaskDiff({ scope: "auto", commit: "", resetFile: true });
        } else {
          renderArtifactsView();
        }
      };
    });
  }

  function renderDiffView(el, fileCount) {
    const head = buildArtSubtabsHtml(fileCount);
    if (diffState.taskId !== selectedTaskId && !diffState.loading) {
      el.innerHTML = `${head}<div class="diff-empty">正在读取本轮代码变更...</div>`;
      bindArtSubtabs(el);
      lucide.createIcons();
      loadTaskDiff({ scope: "auto", commit: "", resetFile: true });
      return;
    }
    if (diffState.loading && !diffState.data) {
      el.innerHTML = `${head}<div class="diff-empty">正在读取 Git 变更记录...</div>`;
      bindArtSubtabs(el);
      lucide.createIcons();
      return;
    }
    if (diffState.error) {
      el.innerHTML = `${head}<div class="diff-empty">读取变更失败：${esc(diffState.error)} <button type="button" class="btn" id="diffRetryBtn" style="margin-left:8px">重试</button></div>`;
      bindArtSubtabs(el);
      if ($("diffRetryBtn")) $("diffRetryBtn").onclick = () => loadTaskDiff({ scope: diffState.scope, commit: diffState.commit });
      lucide.createIcons();
      return;
    }
    const d = diffState.data;
    if (!d || !d.available) {
      el.innerHTML = `${head}<div class="diff-empty">${esc(d?.reason || "尚未产生代码变更，等待开发阶段写入代码后展示")}</div>`;
      bindArtSubtabs(el);
      lucide.createIcons();
      return;
    }

    const commits = d.commits || [];
    const selectedCommit = d.selectedCommit || d.headCommit;
    const files = d.files || [];
    const shownFiles = diffState.selectedFile ? files.filter((f) => f.path === diffState.selectedFile) : files;
    const badgeKey = (st) => (st === "??" ? "Q" : st);
    const badgeLabel = (st) => (st === "??" ? "NEW" : st);

    const commitSelectHtml = d.activeScope === "commit" && commits.length > 1
      ? `<select class="diff-commit-sel" id="diffCommitSel" aria-label="选择对比的 Commit">${commits
          .map(
            (c) =>
              `<option value="${esc(c.hash)}" ${selectedCommit?.hash === c.hash ? "selected" : ""}>#${esc(c.shortHash)} · ${esc(c.subject.slice(0, 32))}</option>`,
          )
          .join("")}</select>`
      : "";

    const toolbarHtml = `
      <div class="diff-toolbar">
        <div class="diff-scope-grp" role="group" aria-label="变更范围">
          <button type="button" class="diff-scope-btn ${d.activeScope === "working" ? "on" : ""}" data-dscope="working" ${!d.hasWorkingChanges ? 'title="当前工作区干净，无未提交改动"' : ""}>未提交改动${d.hasWorkingChanges ? " ●" : ""}</button>
          <button type="button" class="diff-scope-btn ${d.activeScope === "commit" ? "on" : ""}" data-dscope="commit" ${!d.hasCommitChanges ? "disabled" : ""}>最近 Commit</button>
        </div>
        ${commitSelectHtml}
        <button type="button" class="achip" id="diffRefreshBtn" title="刷新最新 Diff"><i data-lucide="refresh-cw" class="ico" style="width:12px;height:12px"></i>刷新</button>
        <div class="diff-stats">
          <span>${d.stats.files} 文件</span>
          <span class="diff-add">+${d.stats.additions}</span>
          <span class="diff-del">-${d.stats.deletions}</span>
        </div>
      </div>
      ${
        d.activeScope === "commit" && selectedCommit
          ? `<div class="diff-commit-meta"><code>#${esc(selectedCommit.shortHash)}</code><span>${esc(selectedCommit.subject)}</span></div>`
          : d.activeScope === "working"
            ? `<div class="diff-commit-meta"><span>对比基准：${d.headCommit ? `<code>HEAD #${esc(d.headCommit.shortHash)}</code>` : "初始工作区"} · 包含未提交修改与新增文件</span></div>`
            : ""
      }
    `;

    const filesBarHtml = files.length
      ? `<div class="diff-files">
          <button type="button" class="diff-fbtn ${!diffState.selectedFile ? "on" : ""}" data-dfile="">全部文件 (${files.length})</button>
          ${files
            .map(
              (f) => `<button type="button" class="diff-fbtn ${diffState.selectedFile === f.path ? "on" : ""}" data-dfile="${esc(f.path)}" title="${esc(f.path)}">
                <span class="diff-badge st-${badgeKey(f.status)}">${badgeLabel(f.status)}</span>
                <span>${esc(f.path.split("/").pop())}</span>
              </button>`,
            )
            .join("")}
        </div>`
      : "";

    const bodyHtml = !shownFiles.length
      ? `<div class="diff-empty">${d.activeScope === "working" ? "当前工作区干净，没有未提交的代码改动；可切到「最近 Commit」查看最近一次提交变更。" : "该 Commit 暂无可展示的代码变更。"}</div>`
      : `<div class="diff-list">${shownFiles
          .map(
            (f) => `<details class="diff-card" open>
              <summary>
                <span class="diff-badge st-${badgeKey(f.status)}">${badgeLabel(f.status)}</span>
                <span class="diff-path" title="${esc(f.path)}">${esc(f.path)}</span>
                <span class="diff-card-stat">${f.additions ? `<span class="diff-add">+${f.additions}</span>` : ""}${f.deletions ? `<span class="diff-del">-${f.deletions}</span>` : ""}</span>
                <i data-lucide="chevron-down" class="ico disclosure-chevron"></i>
              </summary>
              ${f.patch ? renderDiffPatchHtml(f.patch) : `<div class="diff-omit">${esc(f.omitReason || "无文本变更内容")}</div>`}
            </details>`,
          )
          .join("")}</div>`;

    el.innerHTML = head + toolbarHtml + filesBarHtml + bodyHtml;
    bindArtSubtabs(el);
    el.querySelectorAll("[data-dscope]").forEach((btn) => {
      btn.onclick = () => loadTaskDiff({ scope: btn.dataset.dscope, commit: btn.dataset.dscope === "commit" ? (d.headCommit?.hash || "") : "", resetFile: true });
    });
    if ($("diffCommitSel")) {
      $("diffCommitSel").onchange = (e) => loadTaskDiff({ scope: "commit", commit: e.target.value, resetFile: true });
    }
    if ($("diffRefreshBtn")) {
      $("diffRefreshBtn").onclick = () => loadTaskDiff({ scope: d.activeScope, commit: d.activeScope === "commit" ? (selectedCommit?.hash || "") : "" });
    }
    el.querySelectorAll("[data-dfile]").forEach((btn) => {
      btn.onclick = () => {
        diffState.selectedFile = btn.dataset.dfile || null;
        renderArtifactsView();
      };
    });
    lucide.createIcons();
  }

  async function loadArtifact(relPath) {
    const taskId = selectedTaskId;
    selectedArtifact = relPath;
    artifactText = "加载中...";
    renderArtifactsView();
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/file?path=${encodeURIComponent(relPath)}`);
      const text = await res.text();
      if (selectedTaskId !== taskId || selectedArtifact !== relPath) return;
      artifactText = text;
    } catch (e) {
      if (selectedTaskId !== taskId || selectedArtifact !== relPath) return;
      artifactText = `读取失败: ${e.message}`;
    }
    renderArtifactsView();
  }

  let artifactViewMode = "preview";

  function mdInline(raw) {
    const codeSlots = [];
    let s = esc(raw).replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeSlots.push(`<code>${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      if (/^(https?:\/\/|\/|#)/i.test(href)) {
        const ext = /^https?:\/\//i.test(href) ? ` target="_blank" rel="noopener"` : "";
        return `<a href="${href}"${ext}>${label}</a>`;
      }
      return `${label} (${href})`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/(^|[\s(（【])\*([^*\n]+)\*(?=[\s.,;:!?）】]|$)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSlots[Number(i)] || "");
    return s;
  }

  function renderMarkdown(md) {
    const src = String(md || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const masked = src.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, body) => {
      const tag = lang ? `<div class="md-lang">${esc(lang)}</div>` : "";
      const idx = codeBlocks.push(`<div class="md-pre-wrap">${tag}<pre class="md-pre"><code>${esc(body.replace(/\n$/, ""))}</code></pre></div>`) - 1;
      return `\n\u0000BLOCK${idx}\u0000\n`;
    });

    const lines = masked.split("\n");
    const out = [];
    let i = 0;

    const isTableSep = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
    const splitRow = (line) =>
      line
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim());

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }
      const blkMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
      if (blkMatch) {
        out.push(codeBlocks[Number(blkMatch[1])] || "");
        i += 1;
        continue;
      }
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const lvl = hMatch[1].length;
        out.push(`<h${lvl}>${mdInline(hMatch[2])}</h${lvl}>`);
        i += 1;
        continue;
      }
      if (/^([-*_]){3,}$/.test(trimmed)) {
        out.push("<hr>");
        i += 1;
        continue;
      }
      // GFM Table
      if (trimmed.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          rows.push(splitRow(lines[i]));
          i += 1;
        }
        out.push(
          `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers
            .map((h) => `<th>${mdInline(h)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${headers.map((_, ci) => `<td>${mdInline(r[ci] ?? "")}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`,
        );
        continue;
      }
      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        const qLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        out.push(`<blockquote>${qLines.map((l) => mdInline(l)).join("<br>")}</blockquote>`);
        continue;
      }
      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const indent = (lines[i].match(/^(\s*)/)?.[1].length || 0) >= 2 ? " sub" : "";
          const text = lines[i].replace(/^\s*[-*+]\s+/, "");
          items.push(`<li class="${indent.trim()}">${mdInline(text)}</li>`);
          i += 1;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }
      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const text = lines[i].replace(/^\s*\d+\.\s+/, "");
          items.push(`<li>${mdInline(text)}</li>`);
          i += 1;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }
      // Paragraph
      const pLines = [trimmed];
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s+|>\s?|[-*_]{3,}$|\u0000BLOCK\d+\u0000$)/.test(lines[i].trim()) &&
        !/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) &&
        !(lines[i].includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]))
      ) {
        pLines.push(lines[i].trim());
        i += 1;
      }
      out.push(`<p>${pLines.map((l) => mdInline(l)).join("<br>")}</p>`);
    }
    return `<div class="md-view">${out.join("")}</div>`;
  }

  function jsonObjectHint(obj) {
    const label = obj.acId || obj.id || obj.name || obj.topic || obj.title || obj.key || "";
    const parts = [];
    if (typeof label === "string" && label.trim()) {
      parts.push(`<span class="j-hint-lbl">${esc(label.slice(0, 48))}</span>`);
    }
    if (typeof obj.passed === "boolean") {
      parts.push(`<span class="j-pill ${obj.passed ? "ok" : "bad"}">${obj.passed ? "PASS" : "FAIL"}</span>`);
    } else if (typeof obj.status === "string" && obj.status.length <= 16) {
      const low = obj.status.toLowerCase();
      const cls = low === "pass" || low === "done" || low === "delivered" ? "ok" : low === "fail" || low === "failed" || low === "aborted" ? "bad" : "info";
      parts.push(`<span class="j-pill ${cls}">${esc(obj.status.toUpperCase())}</span>`);
    }
    if (typeof obj.sev === "string" && /^P[0-3]$/i.test(obj.sev)) {
      const cls = obj.sev.toUpperCase() === "P0" ? "bad" : obj.sev.toUpperCase() === "P1" ? "warn" : "info";
      parts.push(`<span class="j-pill ${cls}">${esc(obj.sev.toUpperCase())}</span>`);
    }
    return parts.join("");
  }

  function renderJsonVal(val, depth) {
    if (val === null) return `<span class="j-null">null</span>`;
    if (typeof val === "boolean") {
      return `<span class="j-bool ${val ? "t" : "f"}">${val ? "true" : "false"}</span>`;
    }
    if (typeof val === "number") {
      return `<span class="j-num">${String(val)}</span>`;
    }
    if (typeof val === "string") {
      const hexMatch = val.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
      const swatch = hexMatch ? `<span class="j-swatch" style="background:${hexMatch[0]}" title="${esc(hexMatch[0])}"></span>` : "";
      return `<span class="j-str">${swatch}${esc(val)}</span>`;
    }
    if (Array.isArray(val)) {
      if (val.length === 0) return `<span class="j-empty">[]</span>`;
      const openAttr = depth < 2 ? "open" : "";
      return `
        <details class="j-node" ${openAttr}>
          <summary><span class="j-brace">[ ${val.length} 项 ]</span></summary>
          <div class="j-children">
            ${val
              .map((item, idx) => {
                const isComplex = item && typeof item === "object";
                if (isComplex && !Array.isArray(item)) {
                  const keys = Object.keys(item);
                  const hint = jsonObjectHint(item);
                  const itemOpen = depth < 2 && val.length <= 12 ? "open" : "";
                  return `
                    <details class="j-node j-card" ${itemOpen}>
                      <summary><span class="j-idx">#${idx + 1}</span>${hint}<span class="j-brace">{${keys.length}}</span></summary>
                      <div class="j-children">
                        ${keys.map((k) => `<div class="j-row"><span class="j-k">${esc(k)}</span><div class="j-v">${renderJsonVal(item[k], depth + 2)}</div></div>`).join("")}
                      </div>
                    </details>
                  `;
                }
                return `<div class="j-row"><span class="j-idx">#${idx + 1}</span><div class="j-v">${renderJsonVal(item, depth + 1)}</div></div>`;
              })
              .join("")}
          </div>
        </details>
      `;
    }
    if (typeof val === "object") {
      const keys = Object.keys(val);
      if (keys.length === 0) return `<span class="j-empty">{}</span>`;
      const openAttr = depth < 2 ? "open" : "";
      const hint = depth > 0 ? jsonObjectHint(val) : "";
      return `
        <details class="j-node" ${openAttr}>
          <summary>${hint}<span class="j-brace">{ ${keys.length} 字段 }</span></summary>
          <div class="j-children">
            ${keys
              .map((k) => `<div class="j-row"><span class="j-k">${esc(k)}</span><div class="j-v">${renderJsonVal(val[k], depth + 1)}</div></div>`)
              .join("")}
          </div>
        </details>
      `;
    }
    return `<span>${esc(String(val))}</span>`;
  }

  function renderJsonView(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const keys = Object.keys(parsed);
        return `
          <div class="json-view">
            ${keys
              .map((k) => `<div class="j-row top"><span class="j-k">${esc(k)}</span><div class="j-v">${renderJsonVal(parsed[k], 1)}</div></div>`)
              .join("")}
          </div>
        `;
      }
      return `<div class="json-view">${renderJsonVal(parsed, 0)}</div>`;
    } catch (err) {
      return `
        <div class="json-err">JSON 解析失败（${esc(err.message)}），已降级显示原文：</div>
        <div class="code-box">${esc(rawText)}</div>
      `;
    }
  }

  function renderArtifactsView() {
    const el = $("artView");
    if (!snapshot) return;
    const files = (snapshot.artifacts || []).filter((f) => !f.endsWith(".png"));
    if (artifactsSubMode === "diff") {
      renderDiffView(el, files.length);
      return;
    }
    const subtabsHtml = buildArtSubtabsHtml(files.length);
    if (!files.length) {
      el.innerHTML = `${subtabsHtml}<div style="color:var(--page-ink-4);font-size:12.5px">等待上游角色落盘第一个产物文件...</div>`;
      bindArtSubtabs(el);
      lucide.createIcons();
      return;
    }
    if (!selectedArtifact || !files.includes(selectedArtifact)) {
      const pref =
        files.find((f) => f === "artifacts/prototype.html") ||
        files.find((f) => f === "bundle/DELIVERY.md") ||
        files.find((f) => f === "artifacts/spec.md") ||
        files[0];
      loadArtifact(pref);
      return;
    }
    const isHtml = selectedArtifact.endsWith(".html");
    const isMd = selectedArtifact.endsWith(".md");
    const isJson = selectedArtifact.endsWith(".json");
    const canRender = isHtml || isMd || isJson;
    const fileUrl = `/api/tasks/${encodeURIComponent(selectedTaskId)}/file?path=${encodeURIComponent(selectedArtifact)}`;

    const previewLabel = isHtml ? "实时交互预览" : isMd ? "排版阅读" : "结构化视图";
    const toolbar = canRender
      ? `<div class="art-html-bar">
           <button type="button" class="achip ${artifactViewMode === "preview" ? "on" : ""}" id="artModePreviewBtn">${previewLabel}</button>
           <button type="button" class="achip ${artifactViewMode === "source" ? "on" : ""}" id="artModeSourceBtn">查看源码</button>
           ${isJson && artifactViewMode === "preview" ? `<button type="button" class="achip" id="artJsonExpandBtn">全部展开</button><button type="button" class="achip" id="artJsonCollapseBtn">收起子项</button>` : ""}
           ${isHtml ? `<a class="achip" href="${fileUrl}" target="_blank" rel="noopener">↗ 新窗口全屏打开</a>` : `<button type="button" class="achip" id="artCopyBtn">复制原文</button>`}
         </div>`
      : "";

    let bodyHtml = `<div class="code-box">${esc(artifactText)}</div>`;
    if (artifactViewMode === "preview") {
      if (isHtml) {
        bodyHtml = `<iframe class="proto-frame tall" sandbox="allow-scripts allow-forms allow-modals" src="${fileUrl}" title="${esc(selectedArtifact)}"></iframe>`;
      } else if (isMd) {
        bodyHtml = artifactText === "加载中..." ? `<div class="code-box">加载中...</div>` : renderMarkdown(artifactText);
      } else if (isJson) {
        bodyHtml = artifactText === "加载中..." ? `<div class="code-box">加载中...</div>` : renderJsonView(artifactText);
      }
    }

    const mainFiles = files.filter((f) => !f.includes("/logs/"));
    const logFiles = files.filter((f) => f.includes("/logs/"));
    const logOpen = logFiles.includes(selectedArtifact) ? "open" : "";
    const shortName = (f) => f.replace(/^artifacts\/logs\//, "").replace(/^artifacts\//, "").replace(/^bundle\//, "bundle/");

    el.innerHTML = `
      ${subtabsHtml}
      <div class="file-list">
        ${mainFiles.map((f) => `<button class="fbtn ${f === selectedArtifact ? "on" : ""}" data-f="${esc(f)}" title="${esc(f)}">${esc(shortName(f))}</button>`).join("")}
      </div>
      ${
        logFiles.length
          ? `<details class="log-group" ${logOpen}>
              <summary>阶段运行日志（${logFiles.length} 个）</summary>
              <div class="file-list">
                ${logFiles.map((f) => `<button class="fbtn ${f === selectedArtifact ? "on" : ""}" data-f="${esc(f)}" title="${esc(f)}">${esc(shortName(f))}</button>`).join("")}
              </div>
            </details>`
          : ""
      }
      ${toolbar}
      ${bodyHtml}
    `;
    bindArtSubtabs(el);
    lucide.createIcons();
    el.querySelectorAll(".fbtn").forEach((b) => {
      b.onclick = () => loadArtifact(b.dataset.f);
    });
    if ($("artModePreviewBtn")) {
      $("artModePreviewBtn").onclick = () => {
        artifactViewMode = "preview";
        renderArtifactsView();
      };
    }
    if ($("artModeSourceBtn")) {
      $("artModeSourceBtn").onclick = () => {
        artifactViewMode = "source";
        renderArtifactsView();
      };
    }
    if ($("artJsonExpandBtn")) {
      $("artJsonExpandBtn").onclick = () => {
        el.querySelectorAll(".json-view details").forEach((d) => {
          d.open = true;
        });
      };
    }
    if ($("artJsonCollapseBtn")) {
      $("artJsonCollapseBtn").onclick = () => {
        el.querySelectorAll(".json-view details").forEach((d) => {
          d.open = false;
        });
      };
    }
    if ($("artCopyBtn")) {
      $("artCopyBtn").onclick = async () => {
        try {
          let toCopy = artifactText;
          if (isJson) {
            try {
              toCopy = JSON.stringify(JSON.parse(artifactText), null, 2);
            } catch {
              // keep raw text
            }
          }
          await navigator.clipboard.writeText(toCopy);
          showToast(`已复制 ${selectedArtifact}`);
        } catch {
          showToast("复制失败，请手动选中复制");
        }
      };
    }
    const mdViewEl = el.querySelector(".md-view");
    if (mdViewEl) annotateGlossary(mdViewEl);
  }

  async function triggerPreviewLaunch() {
    if (!selectedTaskId) return;
    const taskId = selectedTaskId;
    if (snapshot?.preview?.running && snapshot.preview.url && snapshot.insights?.evidence?.preview === "current") {
      window.open(snapshot.preview.url, "_blank", "noopener");
      return;
    }
    const pBtn = $("previewBtn");
    if (pBtn) {
      pBtn.disabled = true;
      pBtn.textContent = "正在启动预览...";
    }
    try {
      const info = await api(`/api/tasks/${encodeURIComponent(taskId)}/preview/start`, {
        method: "POST",
      });
      if (selectedTaskId === taskId) {
        const fresh = await api(`/api/tasks/${encodeURIComponent(taskId)}`);
        if (selectedTaskId === taskId) { snapshot = fresh; renderAll(); }
      }
      if (info.url) window.open(info.url, "_blank", "noopener");
    } catch (err) {
      alert(`启动预览失败：${err.message}`);
    } finally {
      if (pBtn) pBtn.disabled = false;
      renderGoal();
    }
  }

  async function triggerPreviewStop() {
    if (!selectedTaskId) return;
    const taskId = selectedTaskId;
    const info = await api(`/api/tasks/${encodeURIComponent(taskId)}/preview/stop`, {
      method: "POST",
    });
    if (selectedTaskId !== taskId) return;
    if (snapshot) snapshot.preview = info;
    renderGoal();
    if (rightTab === "delivery") renderDeliveryView();
  }

  function renderDeliveryView() {
    const el = $("delView");
    if (!snapshot) return;
    const previousFeedback = el.dataset.taskId === selectedTaskId ? el.querySelector("#reworkInput")?.value : undefined;
    const { gateReport, qaReport, bundle, state, preview, running } = snapshot;
    const evidence = snapshot.insights?.evidence || {};
    const livePreviewUrl = preview?.running && preview.url && evidence.preview === "current" ? preview.url : "";
    const delivSig = JSON.stringify([
      selectedTaskId,
      state?.status,
      state?.lastCommitHash,
      running,
      livePreviewUrl,
      deliveryPreviewViewport,
      deliveryPreviewOpen,
      evidence.deliveryReady,
      evidence.gate,
      evidence.cr,
      evidence.qa,
      evidence.bundle,
      evidence.preview,
      (snapshot.artifacts || []).filter((f) => f.endsWith(".png")).length,
      state?.reports,
      Object.values(state?.stages || {}).map((s) => [s.status, s.durationMs, s.attempts]),
    ]);
    if (el.dataset.taskId === selectedTaskId && el.dataset.delivSig === delivSig) return;
    const existingIframe =
      el.dataset.taskId === selectedTaskId && livePreviewUrl
        ? el.querySelector(`iframe#delPreviewFrame[data-url="${CSS.escape(livePreviewUrl)}"]`)
        : null;
    el.dataset.taskId = selectedTaskId;
    el.dataset.delivSig = delivSig;
    const evidenceLabel = (status) => ({ current: "当前版本", historical: "历史版本", pending: "待验证", skipped: "本任务未启用" })[status] || "待验证";
    const evidenceSummary = `<div class="evidence-summary"><b>${evidence.deliveryReady ? "当前版本已通过验收" : "当前版本待验证"}</b><span class="mono">#${esc(snapshot.insights?.revision?.commitHash?.slice(0, 7) || state.lastCommitHash || "尚未提交")}</span>
      <p>Gate 1：${evidenceLabel(evidence.gate)} · CR：${evidenceLabel(evidence.cr)} · QA：${evidenceLabel(evidence.qa)}</p>
      ${snapshot.insights?.revision?.clean === false ? "<p>代码有未提交改动，需要重新验证。</p>" : ""}</div>`;
    const shots = (snapshot.artifacts || []).filter((f) => f.endsWith(".png"));
    const canPreview =
      evidence.previewReady === true;

    const previewCardHtml = canPreview
      ? `<div class="kv-card">
          <h4>当前代码预览${livePreviewUrl ? `<span class="evidence-label">运行中</span>` : ""}</h4>
          ${
            livePreviewUrl
              ? `<div class="kv-row kv-pair"><span>预览地址</span><a href="${esc(livePreviewUrl)}" target="_blank" rel="noopener" class="mono" style="color:var(--page-brand-ink);font-weight:600">${esc(livePreviewUrl)} ↗</a></div>
                 <div class="deliv-embed">
                   <div class="deliv-embed-bar">
                     <div class="deliv-vp-group" role="group" aria-label="预览视口切换">
                       <button type="button" class="deliv-vp-btn ${deliveryPreviewViewport === "desktop" ? "on" : ""}" data-vp="desktop">桌面</button>
                       <button type="button" class="deliv-vp-btn ${deliveryPreviewViewport === "mobile" ? "on" : ""}" data-vp="mobile">手机 390px</button>
                     </div>
                     <div class="deliv-embed-actions">
                       <button type="button" class="btn" id="delReloadPreview" style="padding:3px 8px;font-size:11.5px">刷新</button>
                       <button type="button" class="btn" id="delToggleEmbed" style="padding:3px 8px;font-size:11.5px">${deliveryPreviewOpen ? "收起" : "展开内嵌"}</button>
                       <button type="button" class="btn pri" id="delOpenPreview" style="padding:3px 8px;font-size:11.5px">新窗口 ↗</button>
                       <button type="button" class="btn" id="delStopPreview" style="padding:3px 8px;font-size:11.5px">停止</button>
                     </div>
                   </div>
                   ${
                     deliveryPreviewOpen
                       ? `<div class="deliv-embed-stage ${deliveryPreviewViewport === "mobile" ? "mobile" : ""}" id="delEmbedStage">
                            <iframe class="deliv-iframe" id="delPreviewFrame" data-url="${esc(livePreviewUrl)}" src="${esc(livePreviewUrl)}" title="成品实时内嵌预览"></iframe>
                          </div>`
                       : ""
                   }
                 </div>`
              : `<div style="font-size:12px;color:var(--page-ink-3);margin-bottom:8px">当前代码已通过运行验证，启动后可直接在此内嵌试玩（支持桌面 / 390px 手机切换）。</div>
                 <button class="btn pri" id="delStartPreview">启动当前代码预览</button>`
          }
        </div>`
      : `<div class="kv-card"><h4>代码预览待就绪</h4><p>${esc(snapshot.insights?.evidence?.previewReason || "等待当前版本的实现与运行验证结果")}</p></div>`;

    const stageEntries = Object.entries(state?.stages || {})
      .filter(([, cp]) => cp && (cp.durationMs > 0 || cp.attempts > 0))
      .map(([id, cp]) => ({
        id,
        label: DELIVERY_STAGE_LABELS[id] || id,
        durationMs: Number(cp.durationMs) || 0,
        attempts: Number(cp.attempts) || 0,
        status: cp.status,
      }));
    const totalStageMs = stageEntries.reduce((acc, s) => acc + s.durationMs, 0);
    const maxStageMs = Math.max(1, ...stageEntries.map((s) => s.durationMs));
    const totalRetries = stageEntries.reduce((acc, s) => acc + Math.max(0, s.attempts - 1), 0);
    const stageMetricsHtml = stageEntries.length
      ? `<div class="kv-card">
          <h4>各阶段真实耗时与执行统计</h4>
          <div class="sm-summary">
            <span>累计耗时 <b>${esc(formatDurationMs(totalStageMs))}</b></span>
            <span>已完成阶段 <b>${stageEntries.filter((s) => s.status === "done").length}/${stageEntries.length}</b></span>
            <span>额外重试 <b>${totalRetries} 次</b></span>
          </div>
          <div class="stage-metrics">
            ${stageEntries
              .map((s) => {
                const ratio = Math.max(0.04, Math.min(1, s.durationMs / maxStageMs));
                return `<div class="sm-row">
                  <span class="sm-name">${esc(s.label)}</span>
                  <span class="sm-bar ${s.status === "failed" ? "bad" : ""}"><i style="--sm-ratio:${ratio.toFixed(3)}"></i></span>
                  <span class="sm-dur">${esc(formatDurationMs(s.durationMs))}</span>
                  <span class="sm-att">${s.attempts} 次</span>
                </div>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

    const reworkHtml = !running && state?.stages?.arch?.status === "done"
      ? `<div class="kv-card">
          <h4>局部批注返工（不推倒重来）</h4>
          <div class="rework-box">
            <textarea class="inp" id="reworkInput" rows="3" placeholder="体验完成品后哪里要改？直接写修改意见，仅重跑 阿铁 → Gate 1 → 小核..."></textarea>
            <div class="rework-actions">
              <span style="font-size:11.5px;color:var(--page-ink-4)">保留已定稿 Spec / UI / Arch</span>
              <button class="btn pri" id="reworkSubmit">提交局部返工</button>
            </div>
          </div>
        </div>`
      : "";

    const gateHtml = gateReport
      ? `<div class="kv-card">
          <h4>Gate 1 确定性硬门禁（Commit #${esc(gateReport.commitHash)}）<span class="evidence-label">${evidenceLabel(evidence.gate)}</span></h4>
          ${gateReport.checks
            .map(
              (c) =>
                `<div class="kv-row"><span class="mono">${esc(c.name)}</span><span class="chip ${evidence.gate !== "current" ? "wait" : c.passed ? "done" : "bad"}">${esc(c.summary)}</span></div>`,
            )
            .join("")}
        </div>`
      : `<div class="kv-card"><h4>Gate 1 确定性硬门禁</h4><div style="font-size:12px;color:var(--page-ink-4)">待阿铁提交代码后自动运行（0 幻觉机器校验）</div></div>`;

    const qaHtml = qaReport
      ? `<div class="kv-card">
          <h4>独立黑盒 QA 验收（Round ${qaReport.round}）<span class="evidence-label">${evidenceLabel(evidence.qa)} · #${esc(qaReport.commitHash)}</span></h4>
          ${(qaReport.acResults || [])
            .map(
              (r) =>
                `<div class="kv-row"><span><b>${esc(r.acId)}</b> ${esc(r.note)}</span><span class="chip ${evidence.qa !== "current" ? "wait" : r.status === "pass" ? "done" : r.status === "fail" ? "bad" : "wait"}">${esc(r.status.toUpperCase())}</span></div>`,
            )
            .join("")}
        </div>`
      : "";

    const reps = state?.reports || {};
    const reportLinksHtml = `
      <div class="kv-card">
        <h4>Report Hub 工程报告（统一离线 HTML）</h4>
        <div class="art-chips" style="margin-top:4px;margin-bottom:8px">
          ${reps.implPlanUrl ? `<a class="achip" href="${esc(reps.implPlanUrl)}" target="_blank" rel="noopener">阿铁 · 技术实现方案 · ${evidenceLabel(evidence.implementation)} ↗</a>` : ""}
          ${reps.crReportUrl ? `<a class="achip" href="${esc(reps.crReportUrl)}" target="_blank" rel="noopener">阿构 · 代码 CR · ${evidenceLabel(evidence.cr)} ↗</a>` : ""}
          ${reps.qaReportUrl ? `<a class="achip" href="${esc(reps.qaReportUrl)}" target="_blank" rel="noopener">小核 · QA · ${evidenceLabel(evidence.qa)} ↗</a>` : ""}
          ${reps.deliveryUrl ? `<a class="achip" href="${esc(reps.deliveryUrl)}" target="_blank" rel="noopener">交付总览 · ${evidenceLabel(evidence.bundle)} ↗</a>` : ""}
          <a class="achip" href="${esc(reps.hubUrl || "/docs/report-hub.html")}" target="_blank" rel="noopener">🗂️ Report Hub 总索引 ↗</a>
        </div>
        <div class="rework-actions">
          <span style="font-size:11.5px;color:var(--page-ink-4)">由 HANDY 内置离线报告引擎自动生成，零外部依赖</span>
          <button class="btn" id="exportReportBtn">一键生成 / 刷新全套报告</button>
        </div>
      </div>
    `;

    const bundleHtml = bundle
      ? `<div class="kv-card">
          <h4>交付包<span class="evidence-label">${evidenceLabel(evidence.bundle)}</span></h4>
          <div class="kv-row kv-pair"><span>绑定 Commit</span><span class="mono">#${esc(bundle.commitHash)}</span></div>
          ${bundle.abortReason ? `<div class="kv-row kv-pair"><span>中止原因</span><span style="color:var(--page-bad-ink)">${esc(bundle.abortReason)}</span></div>` : ""}
        </div>`
      : "";

    const allDecs = state?.autoDecisions || [];
    // Split latest UI revision batch from superseded rounds (detected when UI ID resets to #1 or topic repeats)
    const uiDecs = allDecs.filter((d) => d.stage === "ui");
    let uiSplitIdx = 0;
    const seenTopics = new Set();
    for (let i = uiDecs.length - 1; i >= 0; i--) {
      const d = uiDecs[i];
      if (seenTopics.has(d.topic)) {
        uiSplitIdx = i + 1;
        break;
      }
      seenTopics.add(d.topic);
      const m = String(d.id || "").match(/(\d+)$/);
      if (m && Number(m[1]) === 1 && i > 0) {
        uiSplitIdx = i;
        break;
      }
    }
    const oldUiSet = new Set(uiDecs.slice(0, uiSplitIdx));
    const activeDecs = allDecs.filter((d) => !oldUiSet.has(d));
    const oldDecs = uiDecs.slice(0, uiSplitIdx);

    const renderDecItem = (d) => {
      const roleInfo = getRoleMeta(d.role || "ui");
      const meta = [roleInfo ? `${roleInfo.n} · ${roleInfo.du}` : d.stage, d.id].filter(Boolean).join(" · ");
      const alts = Array.isArray(d.alternatives) && d.alternatives.length
        ? `<div class="dec-alt">备选：${esc(d.alternatives.join(" / "))}</div>`
        : "";
      return `
        <div class="dec-item">
          <div class="dec-head">
            <span class="dec-topic">${esc(d.topic)}</span>
            <span class="dec-meta">${esc(meta)}</span>
          </div>
          <div class="dec-choice">${esc(d.chosen)}</div>
          ${d.rationale ? `<div class="dec-why">${esc(d.rationale)}</div>` : ""}
          ${alts}
        </div>
      `;
    };

    const decHtml = activeDecs.length
      ? `<div class="kv-card">
          <h4>自动决策透明清单（${activeDecs.length} 项）</h4>
          <div class="dec-list">
            ${activeDecs.map(renderDecItem).join("")}
          </div>
          ${
            oldDecs.length
              ? `<details class="dec-hist">
                  <summary>查看修订前历史决策（${oldDecs.length} 项）</summary>
                  <div class="dec-list" style="margin-top:8px">
                    ${oldDecs.map(renderDecItem).join("")}
                  </div>
                </details>`
              : ""
          }
        </div>`
      : "";

    const shotsHtml = shots.length
      ? `<div class="kv-card"><h4>关键截图（点击放大）</h4><div class="shots-grid">${shots
          .map((s) => {
            const src = `/api/tasks/${encodeURIComponent(selectedTaskId)}/file?path=${encodeURIComponent(s)}`;
            const shot = evidence.screenshots?.find((entry) => entry.file === s);
            const label = evidenceLabel(shot?.status);
            return `<div class="shot-card" data-src="${src}" data-cap="${esc(s)} · ${label}"><img src="${src}" alt="${esc(s)}" loading="lazy"><div class="cap">${esc(s.split("/").pop())} · ${label}</div></div>`;
          })
          .join("")}</div></div>`
      : `<div class="kv-card"><h4>关键截图</h4><div style="font-size:12px;color:var(--page-ink-4)">通过运行验证后，这里会展示桌面 1280×800 与移动 390×844 真实页面截图</div></div>`;

    const hasTechFail = Boolean(gateReport && !gateReport.passed) || Boolean(qaReport && (qaReport.acResults || []).some((r) => r.status === "fail"));
    const techOpen = techVerifyOpen.has(selectedTaskId) ? techVerifyOpen.get(selectedTaskId) : hasTechFail;
    const techSummaryParts = [`Gate 1：${evidenceLabel(evidence.gate)}`, `CR：${evidenceLabel(evidence.cr)}`, `QA：${evidenceLabel(evidence.qa)}`];
    const techVerifyHtml = `
      <details class="tech-verify-box" id="techVerifyBox" ${techOpen ? "open" : ""}>
        <summary>
          <i data-lucide="shield-check" class="ico" style="width:14px;height:14px"></i>
          <span>技术验收与详细报告</span>
          <span class="tech-verify-sub">${esc(techSummaryParts.join(" · "))}</span>
          <i data-lucide="chevron-down" class="ico disclosure-chevron"></i>
        </summary>
        <div class="tech-verify-body">
          ${stageMetricsHtml}${gateHtml}${qaHtml}${reportLinksHtml}${bundleHtml}${decHtml}
        </div>
      </details>
    `;

    el.innerHTML = evidenceSummary + previewCardHtml + reworkHtml + shotsHtml + techVerifyHtml;
    if (existingIframe && deliveryPreviewOpen) {
      const placeholder = el.querySelector("#delPreviewFrame");
      if (placeholder && placeholder.parentNode) {
        placeholder.parentNode.replaceChild(existingIframe, placeholder);
      }
    }
    const tvBox = $("techVerifyBox");
    if (tvBox) {
      tvBox.addEventListener("toggle", () => {
        techVerifyOpen.set(selectedTaskId, tvBox.open);
      });
    }
    lucide.createIcons();
    if (previousFeedback !== undefined && $("reworkInput")) $("reworkInput").value = previousFeedback;
    el.querySelectorAll(".shot-card").forEach((c) => {
      c.onclick = () => openLightbox(c.dataset.src, c.dataset.cap);
    });
    el.querySelectorAll("[data-vp]").forEach((btn) => {
      btn.onclick = () => {
        deliveryPreviewViewport = btn.dataset.vp === "mobile" ? "mobile" : "desktop";
        el.dataset.delivSig = "";
        renderDeliveryView();
      };
    });
    const reloadBtn = $("delReloadPreview");
    if (reloadBtn) {
      reloadBtn.onclick = () => {
        const frame = $("delPreviewFrame");
        if (frame && livePreviewUrl) frame.src = livePreviewUrl;
      };
    }
    const toggleEmbedBtn = $("delToggleEmbed");
    if (toggleEmbedBtn) {
      toggleEmbedBtn.onclick = () => {
        deliveryPreviewOpen = !deliveryPreviewOpen;
        el.dataset.delivSig = "";
        renderDeliveryView();
      };
    }
    const startBtn = $("delStartPreview");
    if (startBtn) startBtn.onclick = triggerPreviewLaunch;
    const openBtn = $("delOpenPreview");
    if (openBtn) openBtn.onclick = () => livePreviewUrl && window.open(livePreviewUrl, "_blank", "noopener");
    const stopBtn = $("delStopPreview");
    if (stopBtn) stopBtn.onclick = triggerPreviewStop;
    const expBtn = $("exportReportBtn");
    if (expBtn) {
      expBtn.onclick = async () => {
        expBtn.disabled = true;
        expBtn.textContent = "正在生成离线报告...";
        try {
          const r = await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/export-report`, {
            method: "POST",
          });
          if (r.reportUrl) window.open(r.reportUrl, "_blank", "noopener");
        } catch (err) {
          alert(`导出失败：${err.message}`);
        } finally {
          expBtn.disabled = false;
          expBtn.textContent = "导出离线 HTML 交付报告";
        }
      };
    }
    const rwBtn = $("reworkSubmit");
    if (rwBtn) {
      rwBtn.onclick = async () => {
        const fb = ($("reworkInput")?.value || "").trim();
        if (!fb) return;
        rwBtn.disabled = true;
        try {
          await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/rework`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ feedback: fb }),
          });
          switchRightTab("chat");
          await refreshTasks();
        } catch (err) {
          alert(`提交局部返工失败：${err.message}`);
        } finally {
          rwBtn.disabled = false;
        }
      };
    }
    annotateGlossary(el);
  }

  function switchRightTab(tab, persist = true) {
    const valid = ["chat", "artifacts", "delivery"];
    const nextTab = valid.includes(tab) ? tab : "chat";
    rightTab = nextTab;
    if (persist) {
      try { localStorage.setItem(STATE_TAB_KEY, nextTab); } catch {}
    }
    document.querySelectorAll(".rtab").forEach((b) => b.classList.toggle("on", b.dataset.rtab === nextTab));
    $("msgs").hidden = nextTab !== "chat";
    $("composer").style.display = nextTab === "chat" ? "block" : "none";
    $("artView").hidden = nextTab !== "artifacts";
    $("delView").hidden = nextTab !== "delivery";
    if (nextTab === "artifacts") renderArtifactsView();
    if (nextTab === "delivery") renderDeliveryView();
  }

  function openLightbox(src, cap) {
    $("lightboxImg").src = src;
    $("lightboxCap").textContent = cap;
    openModalDialog("lightbox", $("closeLightbox"));
  }

  function renderAll(preserveChatScroll = false) {
    $("artCount").textContent = String((snapshot?.artifacts || []).length);
    renderMe();
    renderGoal();
    layoutArena();
    renderGateDock();
    renderChat(preserveChatScroll);
    if (rightTab === "artifacts") renderArtifactsView();
    if (rightTab === "delivery") renderDeliveryView();
  }

  // ---------- Interactions ----------
  document.querySelectorAll(".rtab").forEach((b) => {
    b.onclick = () => switchRightTab(b.dataset.rtab);
  });

  $("themeBtn").onclick = () => {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.classList.add("theme-switching");
    root.dataset.theme = next;
    void root.offsetWidth;
    requestAnimationFrame(() => root.classList.remove("theme-switching"));
    try { localStorage.setItem("handy-theme", next); } catch {}
  };

  $("taskSearch").addEventListener("input", (e) => {
    searchQuery = e.target.value;
    renderTasks();
  });

  $("me").onclick = () => {
    filterRole = filterRole === "handy" ? null : "handy";
    closePanel();
    renderChat();
    layoutArena();
  };

  let clarifyQuestions = [];
  let pendingTeamPlan = {
    teamProfile: "fullstack",
    enabledStages: ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"],
    rationale: "",
    customRoleIds: [],
  };

  const STAGE_TOGGLE_DEFS = [
    { id: "spec", label: "阿规 · 需求" },
    { id: "ui", label: "小彩 · 原型" },
    { id: "arch", label: "阿构 · 架构" },
    { id: "implement", label: "阿铁 · 全栈开发" },
    { id: "cr", label: "阿构 · 代码 CR" },
    { id: "qa", label: "小核 · QA 验收" },
  ];

  function applyTeamPreset(profile) {
    pendingTeamPlan.teamProfile = profile;
    if (profile === "prototype_only") {
      pendingTeamPlan.enabledStages = ["spec", "ui", "deliver"];
      pendingTeamPlan.rationale = "仅方案与交互原型：跳过工程编码、Gate 1 与 QA 沙箱，最快产出可点 prototype.html。";
    } else if (profile === "no_ui") {
      pendingTeamPlan.enabledStages = ["spec", "arch", "implement", "gate1", "cr", "qa", "deliver"];
      pendingTeamPlan.rationale = "跳过小彩（UI 原型）：直接由阿规 → 阿构 → 阿铁全栈 → Gate 1 → CR → 小核闭环。";
    } else {
      pendingTeamPlan.enabledStages = ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"];
      pendingTeamPlan.rationale = "完整全栈交付编制：阿铁保持全栈一体（不拆前后端），配齐小彩原型拍板与独立 QA。";
    }
    renderTeamPlanBox();
  }

  function renderTeamPlanBox() {
    const box = $("teamPlanBox");
    if (!box) return;
    const enabled = new Set(pendingTeamPlan.enabledStages || []);
    const selectedCustom = new Set(pendingTeamPlan.customRoleIds || []);

    const stageChips = STAGE_TOGGLE_DEFS.map((st) => {
      const on = enabled.has(st.id);
      return `<label class="tp-chip ${on ? "on" : ""}"><input type="checkbox" data-stage-toggle="${st.id}" ${on ? "checked" : ""}/><span>${on ? "✓" : "+"} ${st.label}</span></label>`;
    }).join("");

    const customChips = customRoleLibrary.length
      ? customRoleLibrary
          .map((cr) => {
            const on = selectedCustom.has(cr.id);
            return `<label class="tp-chip ${on ? "on" : ""}" title="${esc(ROLE_SLOT_LABELS[cr.slot] || cr.slot)} · ${esc(cr.outputFile)}"><input type="checkbox" data-custom-toggle="${esc(cr.id)}" ${on ? "checked" : ""}/><span>${on ? "✓" : "+"} ${esc(cr.name)}（${esc(cr.title)}）</span></label>`;
          })
          .join("")
      : `<span style="font-size:11px;color:var(--page-ink-4)">尚未保存专家角色，可按需添加（如调研/文案/安全/运维）</span>`;

    box.innerHTML = `
      <div class="tp-head">
        <b><i data-lucide="sparkles" class="ico" style="width:13px;height:13px"></i>Handy 推理编制（按需裁剪角色）</b>
        <button type="button" class="achip" id="tpAddCustomBtn">+ 新建专家角色</button>
      </div>
      <div class="tp-rationale">${esc(pendingTeamPlan.rationale || "Handy 已根据你的需求自动推理推荐编制，可一键增减角色。")}</div>
      <div class="tp-presets">
        <button type="button" class="tp-preset ${pendingTeamPlan.teamProfile === "fullstack" ? "on" : ""}" data-tp-preset="fullstack">全栈完整交付</button>
        <button type="button" class="tp-preset ${pendingTeamPlan.teamProfile === "no_ui" ? "on" : ""}" data-tp-preset="no_ui">跳过 UI（接口/脚本）</button>
        <button type="button" class="tp-preset ${pendingTeamPlan.teamProfile === "prototype_only" ? "on" : ""}" data-tp-preset="prototype_only">仅原型方案（不写代码）</button>
      </div>
      <div class="tp-chips">${stageChips}</div>
      <div class="tp-custom-row">
        <span style="font-size:11px;color:var(--page-ink-3);font-weight:500">特邀专家：</span>
        ${customChips}
      </div>
    `;
    lucide.createIcons();

    box.querySelectorAll("[data-tp-preset]").forEach((btn) => {
      btn.onclick = () => applyTeamPreset(btn.dataset.tpPreset);
    });
    box.querySelectorAll("[data-stage-toggle]").forEach((inp) => {
      inp.onchange = () => {
        const sid = inp.dataset.stageToggle;
        const set = new Set(pendingTeamPlan.enabledStages);
        if (inp.checked) set.add(sid);
        else set.delete(sid);
        // Gate 1 automatically follows implement
        if (set.has("implement")) set.add("gate1");
        else {
          set.delete("gate1");
          set.delete("cr");
          set.delete("qa");
        }
        set.add("deliver");
        pendingTeamPlan.enabledStages = Array.from(set);
        pendingTeamPlan.teamProfile = "custom";
        renderTeamPlanBox();
      };
    });
    box.querySelectorAll("[data-custom-toggle]").forEach((inp) => {
      inp.onchange = () => {
        const cid = inp.dataset.customToggle;
        const set = new Set(pendingTeamPlan.customRoleIds);
        if (inp.checked) set.add(cid);
        else set.delete(cid);
        pendingTeamPlan.customRoleIds = Array.from(set);
        renderTeamPlanBox();
      };
    });
    if ($("tpAddCustomBtn")) {
      $("tpAddCustomBtn").onclick = () => {
        openRoleWizard({
          joinCurrentTask: false,
          onSaved: (role) => {
            if (!pendingTeamPlan.customRoleIds.includes(role.id)) {
              pendingTeamPlan.customRoleIds.push(role.id);
            }
            renderTeamPlanBox();
          },
        });
      };
    }
  }

  function openNewTaskModal() {
    $("newStep1").hidden = false;
    $("newStep2").hidden = true;
    $("ws1").classList.add("on");
    $("ws2").classList.remove("on");
    syncNewTaskPickerUi();
    closeNewTaskMenus();
    openModalDialog("newModal", $("ntTitle"));
  }

  $("execSelectBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if ($("execMenu")?.hidden) openExecMenu();
    else closeExecMenu(true);
  });
  $("execSelectBtn")?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if ($("execMenu")?.hidden) {
        openExecMenu();
      } else {
        execMenuHi = (execMenuHi + (e.key === "ArrowDown" ? 1 : -1) + EXECUTOR_OPTIONS.length) % EXECUTOR_OPTIONS.length;
        renderExecMenu();
      }
    } else if (e.key === "Enter" || e.key === " ") {
      if (!$("execMenu")?.hidden) {
        e.preventDefault();
        const opt = EXECUTOR_OPTIONS[execMenuHi];
        if (opt) selectExecutorValue(opt.value);
      }
    } else if (e.key === "Tab") {
      closeExecMenu(false);
    }
  });
  $("modelMenuToggle")?.addEventListener("click", (e) => {
    e.stopPropagation();
    if ($("modelMenu")?.hidden) {
      suppressModelFocusOpen = true;
      $("modelInput")?.focus({ preventScroll: true });
      requestAnimationFrame(() => { suppressModelFocusOpen = false; });
      openModelMenu(false);
    } else {
      closeModelMenu(true);
    }
  });
  $("modelInput")?.addEventListener("focus", () => {
    if (!suppressModelFocusOpen && $("newModal")?.classList.contains("open") && $("modelMenu")?.hidden) {
      openModelMenu(false);
    }
  });
  $("modelInput")?.addEventListener("click", () => {
    if ($("modelMenu")?.hidden) openModelMenu(false);
  });
  $("modelInput")?.addEventListener("input", () => {
    syncNewTaskPickerUi();
    openModelMenu(true);
  });
  $("modelInput")?.addEventListener("keydown", (e) => {
    const list = getFilteredModelEntries();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if ($("modelMenu")?.hidden) {
        openModelMenu(false);
      } else if (list.length) {
        modelMenuHi = (modelMenuHi + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
        renderModelMenu();
        $("modelMenu")?.querySelector(`[data-opt-idx="${modelMenuHi}"]`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (e.key === "Enter" && !$("modelMenu")?.hidden) {
      e.preventDefault();
      if (modelMenuHi >= 0 && list[modelMenuHi]) {
        selectModelValue(list[modelMenuHi].id);
      } else {
        closeModelMenu(true);
      }
    } else if (e.key === "Tab") {
      closeModelMenu(false);
    }
  });

  $("newTask").onclick = openNewTaskModal;
  $("openNewBtn").onclick = openNewTaskModal;
  bindModalDismiss("newModal", "closeNewModal", "cancelNewModal");
  bindModalDismiss("lightbox", "closeLightbox");

  const TASK_SAMPLES = {
    kanban: {
      title: "团队需求收集与排期看板",
      goal: "做一个简洁的团队需求收集与排期看板：支持提交需求表单、状态流转（待评估/排期中/进行中/已完成）、按状态筛选与关键字搜索、右侧详情抽屉、SQLite 持久化、完整空状态与表单校验报错提示。",
    },
    luma: {
      title: "Luma 风格活动策划与受邀签到台",
      goal: "做一个极简精致的活动策划与签到台：支持创建活动并生成邀请链接、受邀人名单管理、按姓名或签到码一键签到、右侧活动详情抽屉与统计汇总，SQLite 持久化，桌面与 390px 移动端均完整可用。",
    },
    tuangou: {
      title: "什么值得团 · 社区团购发现主页（只读版）",
      goal: "做一个「什么值得团」社区团购精选发现主页（严格仅能查看，不做登录、购物车与下单）：顶部社区切换与搜索、分类筛选与排序、商品卡片流（团购价/原价/值得率/成团进度）与右侧只读详情抽屉，SQLite 幂等预置 12 条真实感数据。",
    },
  };

  document.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.onclick = () => {
      const s = TASK_SAMPLES[btn.dataset.sample];
      if (!s) return;
      $("ntTitle").value = s.title;
      $("ntGoal").value = s.goal;
      $("ntTitle").focus();
    };
  });

  $("modelPresetRow")?.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-preset]");
    if (!btn) return;
    const [ex, mod] = (btn.dataset.preset || "").split("|");
    $("executorSelect").value = ex;
    $("modelInput").value = mod || "";
    syncNewTaskPickerUi();
    closeNewTaskMenus();
  });

  $("refreshModelsBtn")?.addEventListener("click", () => refreshModelCatalog(true));

  $("executorSelect").addEventListener("change", (e) => {
    $("modelInput").value = e.target.value === "opencode" ? modelCatalog.defaultModel : "";
  });

  let inspectedRepoInfo = null;

  function setWorkspaceMode(mode) {
    const isWt = mode === "git_worktree";
    if ($("ntWorkspaceMode")) $("ntWorkspaceMode").value = isWt ? "git_worktree" : "template";
    if ($("repoModeBox")) $("repoModeBox").hidden = !isWt;
    $("wsModeBar")?.querySelectorAll("[data-wsmode]").forEach((b) => {
      const on = b.dataset.wsmode === (isWt ? "git_worktree" : "template");
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    });
    const sampleRow = document.querySelector(".sample-row");
    if (sampleRow) sampleRow.hidden = isWt;
  }

  $("wsModeBar")?.querySelectorAll("[data-wsmode]").forEach((btn) => {
    btn.onclick = () => setWorkspaceMode(btn.dataset.wsmode || "template");
  });

  $("ntGatePreset")?.addEventListener("change", () => {
    if ($("customGateWrap")) $("customGateWrap").hidden = $("ntGatePreset").value !== "custom";
  });

  async function inspectRepoPathUi() {
    const repoPath = ($("ntRepoPath")?.value || "").trim();
    const metaEl = $("repoInspectMeta");
    const branchRow = $("repoBranchRow");
    if (!repoPath) {
      inspectedRepoInfo = null;
      if (metaEl) {
        metaEl.hidden = false;
        metaEl.className = "repo-meta bad";
        metaEl.textContent = "请先填入本机 Git 仓库的绝对路径";
      }
      if (branchRow) branchRow.hidden = true;
      return null;
    }
    try {
      const info = await api("/api/repos/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoPath }),
      });
      inspectedRepoInfo = info;
      if (metaEl) {
        metaEl.hidden = false;
        metaEl.className = "repo-meta ok";
        const cmds = (info.gatePlan?.commands || [])
          .map((c) => `<span class="repo-cmd-pill">${esc(c.name)}: ${esc(c.command)}</span>`)
          .join("");
        metaEl.innerHTML = `<div><b>✓ 已识别仓库</b> <code class="mono">${esc(info.topLevel)}</code> · HEAD <code class="mono">#${esc(info.headShort)}</code>${info.clean ? "" : " · 主工作区有未提交改动（worktree 基于基线提交隔离，不受影响）"}</div>
          <div style="margin-top:4px;color:var(--page-ink-3)">自动识别门禁栈：<b>${esc(info.gatePlan?.stackLabel || "Generic")}</b>（${esc(info.gatePlan?.configSource || "auto")}）</div>
          ${cmds ? `<div class="repo-cmds">${cmds}</div>` : ""}`;
      }
      if (branchRow) branchRow.hidden = false;
      const sel = $("ntBaseBranch");
      if (sel) {
        const list = info.branches?.length ? info.branches : [info.currentBranch || "HEAD"];
        sel.innerHTML = list.map((b) => `<option value="${esc(b)}" ${b === info.currentBranch ? "selected" : ""}>${esc(b)}</option>`).join("");
      }
      return info;
    } catch (err) {
      inspectedRepoInfo = null;
      if (metaEl) {
        metaEl.hidden = false;
        metaEl.className = "repo-meta bad";
        metaEl.textContent = `检测失败：${err.message}`;
      }
      if (branchRow) branchRow.hidden = true;
      return null;
    }
  }

  $("inspectRepoBtn")?.addEventListener("click", () => inspectRepoPathUi());

  function parseCustomGateCommands(raw) {
    return String(raw || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, i) => {
        const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
        if (m) return { name: m[1], command: m[2].trim() };
        return { name: `check_${i + 1}`, command: line };
      });
  }

  $("goClarifyBtn").onclick = async () => {
    const title = ($("ntTitle").value || "").trim();
    const goal = ($("ntGoal").value || "").trim();
    if (!title || !goal) return;
    const isWt = $("ntWorkspaceMode")?.value === "git_worktree";
    if (isWt) {
      const ok = inspectedRepoInfo?.topLevel === ($("ntRepoPath")?.value || "").trim() ? inspectedRepoInfo : await inspectRepoPathUi();
      if (!ok || !ok.valid) return;
    }
    try {
      const data = await api("/api/clarify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, goal }),
      });
      clarifyQuestions = data.questions || [];
      if (Array.isArray(data.customRoles)) customRoleLibrary = data.customRoles;
      if (data.teamPlan) {
        pendingTeamPlan = {
          teamProfile: data.teamPlan.teamProfile || "fullstack",
          enabledStages: data.teamPlan.enabledStages || ["spec", "ui", "arch", "implement", "gate1", "cr", "qa", "deliver"],
          rationale: data.teamPlan.rationale || "",
          customRoleIds: data.teamPlan.suggestedCustomRoleIds || [],
        };
      }
      if (isWt) {
        pendingTeamPlan = {
          ...pendingTeamPlan,
          teamProfile: "no_ui",
          enabledStages: ["spec", "arch", "implement", "gate1", "cr", "deliver"],
          rationale: `已有 Git 仓库 Worktree 模式（${inspectedRepoInfo?.gatePlan?.stackLabel || "Git"}）：默认跳过独立 HTML 原型，在隔离分支完成改造并执行对应栈 Gate 1 + 只读 CR（可按需手动勾选阶段）。`,
        };
      }
    } catch {
      clarifyQuestions = [
        {
          id: "q_default",
          question: "数据持久化与初始状态",
          options: [{ label: "真实落 SQLite 并预置示例数据（推荐）", recommended: true }],
        },
      ];
    }
    renderTeamPlanBox();
    $("clarifyList").innerHTML = clarifyQuestions
      .map(
        (q, qi) => `
          <div class="cq-card">
            <div class="cq-q">${qi + 1}. ${esc(q.question)}</div>
            ${q.options
              .map(
                (o, oi) => `
                  <label class="cq-opt">
                    <input type="radio" name="cq_${qi}" value="${esc(o.label)}" ${o.recommended || oi === 0 ? "checked" : ""} />
                    <span>${esc(o.label)}</span>
                  </label>
                `,
              )
              .join("")}
          </div>
        `,
      )
      .join("");
    $("newStep1").hidden = true;
    $("newStep2").hidden = false;
    $("ws1").classList.remove("on");
    $("ws2").classList.add("on");
  };

  $("backStep1Btn").onclick = () => {
    $("newStep1").hidden = false;
    $("newStep2").hidden = true;
    $("ws1").classList.add("on");
    $("ws2").classList.remove("on");
  };

  async function launchTask(payload) {
    const created = await api("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await refreshTasks();
    selectTask(created.taskId);
  }

  $("newTaskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const clarifications = clarifyQuestions.map((q, qi) => ({
      question: q.question,
      answer: String(fd.get(`cq_${qi}`) || q.options?.[0]?.label || ""),
    }));
    const autonomyAns = clarifications.find((c) => /原型|拍板|全自动/.test(c.question))?.answer || "";
    const requireUiApproval = !/睡前全自动不打扰/.test(autonomyAns);
    const workspaceMode = $("ntWorkspaceMode")?.value === "git_worktree" ? "git_worktree" : "template";
    const gatePreset = workspaceMode === "git_worktree" ? ($("ntGatePreset")?.value || "auto") : undefined;
    const gateCommands =
      workspaceMode === "git_worktree" && gatePreset === "custom"
        ? parseCustomGateCommands($("ntGateCommands")?.value || "")
        : undefined;
    closeModalDialog("newModal", false);
    await launchTask({
      title: fd.get("title"),
      goal: fd.get("goal"),
      executor: fd.get("executor"),
      model: fd.get("model") || undefined,
      autoSwitchModel: $("autoSwitchModelChk") ? $("autoSwitchModelChk").checked : false,
      requireUiApproval,
      workspaceMode,
      ...(workspaceMode === "git_worktree"
        ? {
            sourceRepoPath: String(fd.get("sourceRepoPath") || "").trim(),
            baseBranch: String(fd.get("baseBranch") || "").trim() || undefined,
            gatePreset,
            ...(gateCommands && gateCommands.length ? { gateCommands } : {}),
          }
        : {}),
      clarifications: clarifications.length ? clarifications : undefined,
      enabledStages: pendingTeamPlan.enabledStages,
      teamProfile: pendingTeamPlan.teamProfile,
      teamRationale: pendingTeamPlan.rationale,
      customRoleIds: pendingTeamPlan.customRoleIds,
    });
  });

  // ---------- 3-Step Add Specialist Role Wizard ----------
  const WIZ_AVATARS = [
    "/assets/avatars/avatar-researcher.png",
    "/assets/avatars/avatar-writer.png",
    "/assets/avatars/avatar-qa.png",
    "/assets/avatars/avatar-eng.png",
    "/assets/avatars/avatar-pm.png",
    "/assets/avatars/avatar-design.png",
    "/assets/avatars/avatar-handy.png",
  ];
  const WIZ_HUES = [
    { deg: 0, color: "#FF8A3D" },
    { deg: 45, color: "#C4DC3B" },
    { deg: 145, color: "#34D399" },
    { deg: 195, color: "#3B82F6" },
    { deg: 265, color: "#8B5CF6" },
    { deg: 320, color: "#EC4899" },
  ];
  const WIZ_SKILLS = [
    "竞品分析", "用户画像", "流程拆解",
    "UX 微文案", "空态引导", "语气规范",
    "OWASP 审计", "输入校验审查", "只读代码检索",
    "容器部署", "健康检查", "回滚预案",
    "指标体系", "漏斗分析", "性能评估",
  ];
  function getWizardModels() {
    const base = [{ value: "", name: "跟随任务默认", org: "自动继承", k: "", a: "✦", c: "#6B7080" }];
    for (const m of getCatalogModels()) {
      const style = FAMILY_STYLE[m.family] || FAMILY_STYLE.other;
      base.push({
        value: m.id,
        name: m.name,
        org: `${style.org} · ${m.group}`,
        k: style.k,
        a: style.a,
        c: style.c,
      });
    }
    return base;
  }

  let rwStep = 0;
  let rwState = {
    tplKey: "researcher",
    name: "小研",
    title: "调研",
    avatar: "/assets/avatars/avatar-researcher.png",
    hue: 0,
    slot: "before_spec",
    outputFile: "research.md",
    readOnlyCode: true,
    duty: ["拆解参考产品核心流程与交互亮点", "提炼目标用户高频场景与关键差异点"],
    notDuty: ["不直接定需求范围", "不写代码或原型"],
    skills: ["竞品分析", "用户画像", "流程拆解"],
    model: "",
    skillPrompt: "",
    joinCurrentTask: true,
    onSaved: null,
  };

  function rwSyncPreview() {
    $("rwPvAv").innerHTML = avaHTML(rwState.avatar, rwState.hue);
    const wizModels = getWizardModels();
    const mod = wizModels.find((m) => m.value === rwState.model) || wizModels[0];
    $("rwPvN").innerHTML = `${esc(rwState.name || "未命名")}<span class="mi" style="background:${mod.c}" title="${esc(mod.name)}">${modelIconHtml(mod.k, mod.a)}</span>`;
    $("rwPvD").textContent = rwState.title || "专家角色";
    $("rwPvSlot").textContent = `${ROLE_SLOT_LABELS[rwState.slot] || rwState.slot} → ${rwState.outputFile || "notes.md"}`;
    $("rwPvDuty").innerHTML = (rwState.duty.length ? rwState.duty : ["待补充职责"]).map((d) => `<li>${esc(d)}</li>`).join("");
    $("rwPvNot").innerHTML = (rwState.notDuty.length ? rwState.notDuty : ["不越界改业务代码"]).map((d) => `<li>${esc(d)}</li>`).join("");
    $("rwPvSk").innerHTML = (rwState.skills.length ? rwState.skills : ["专项分析"]).map((s) => `<span>${esc(s)}</span>`).join("");
    $("rwSkCnt").textContent = `已选 ${rwState.skills.length} 项`;
  }

  function rwRenderStep() {
    document.querySelectorAll("#roleWiz .pane").forEach((p) => p.classList.toggle("on", Number(p.dataset.p) === rwStep));
    document.querySelectorAll("#rwStp button").forEach((b) => {
      const s = Number(b.dataset.s);
      b.classList.toggle("on", s === rwStep);
      b.classList.toggle("ok", s < rwStep);
    });
    $("rwBack").style.display = rwStep === 0 ? "none" : "inline-flex";
    $("rwNext").textContent = rwStep === 2 ? "创建并启用" : "下一步";
    $("rwHint").textContent =
      rwStep === 0
        ? "选模板最快，之后都能改"
        : rwStep === 1
          ? "挂载插槽决定该角色在状态机何时自动介入"
          : "确定后保存到角色库，所有任务均可复用";
  }

  function rwApplyTemplate(tpl) {
    if (!tpl) return;
    rwState.tplKey = tpl.key || "custom";
    rwState.name = tpl.name || rwState.name;
    rwState.title = tpl.title || rwState.title;
    rwState.avatar = tpl.avatar || rwState.avatar;
    rwState.hue = typeof tpl.hue === "number" ? tpl.hue : 0;
    rwState.slot = tpl.slot || "before_spec";
    rwState.outputFile = tpl.outputFile || "specialist-notes.md";
    rwState.readOnlyCode = tpl.readOnlyCode !== false;
    rwState.duty = [...(tpl.duty || [])];
    rwState.notDuty = [...(tpl.notDuty || [])];
    rwState.skills = [...(tpl.skills || [])];
    rwSyncInputs();
    rwRenderPickers();
    rwSyncPreview();
  }

  function rwSyncInputs() {
    $("rwName").value = rwState.name;
    $("rwDu").value = rwState.title;
    $("rwSlot").value = rwState.slot;
    $("rwOut").value = rwState.outputFile;
    $("rwReadOnly").checked = rwState.readOnlyCode;
    $("rwDuty").value = rwState.duty.join("\n");
    $("rwNot").value = rwState.notDuty.join("\n");
    $("rwPrompt").value = rwState.skillPrompt || "";
    $("rwJoin").checked = rwState.joinCurrentTask && Boolean(selectedTaskId);
    $("rwJoinWrap").style.display = selectedTaskId ? "flex" : "none";
    $("rwJoinTask").textContent = snapshot?.contract?.title || selectedTaskId || "";
  }

  function rwRenderPickers() {
    const tpls = roleTemplates.length
      ? roleTemplates
      : [
          { key: "researcher", name: "小研", title: "调研", summary: "竞品拆解、场景痛点", avatar: "/assets/avatars/avatar-researcher.png", hue: 0, slot: "before_spec", outputFile: "research.md", readOnlyCode: true, duty: ["拆解参考产品核心流程"], notDuty: ["不写代码"], skills: ["竞品分析"] },
          { key: "writer", name: "小文", title: "文案", summary: "空态/报错/引导微文案", avatar: "/assets/avatars/avatar-writer.png", hue: 0, slot: "before_ui", outputFile: "copywriting.md", readOnlyCode: true, duty: ["打磨页面文案"], notDuty: ["不改业务规则"], skills: ["UX 微文案"] },
          { key: "security", name: "小安", title: "安全", summary: "代码安全与越权审查", avatar: "/assets/avatars/avatar-qa.png", hue: 45, slot: "after_gate1", outputFile: "security-report.md", readOnlyCode: true, duty: ["审查注入/越权风险"], notDuty: ["严禁改源码"], skills: ["OWASP 审计"] },
        ];
    $("rwTpls").innerHTML = tpls
      .map(
        (t) => `
          <button type="button" class="tp ${rwState.tplKey === t.key ? "on" : ""}" data-tpl="${esc(t.key)}">
            <img alt="" src="${t.avatar}"${t.hue ? ` style="filter:hue-rotate(${t.hue}deg)"` : ""}>
            <div><b>${esc(t.title)}</b><small>${esc(t.summary)}</small></div>
          </button>
        `,
      )
      .join("");
    $("rwTpls").querySelectorAll("[data-tpl]").forEach((b) => {
      b.onclick = () => rwApplyTemplate(tpls.find((t) => t.key === b.dataset.tpl));
    });

    $("rwAvs").innerHTML = WIZ_AVATARS.map(
      (src) => `<button type="button" class="avo ${rwState.avatar === src ? "on" : ""}" data-av="${src}"><img alt="" src="${src}"${rwState.hue ? ` style="filter:hue-rotate(${rwState.hue}deg)"` : ""}></button>`,
    ).join("");
    $("rwAvs").querySelectorAll("[data-av]").forEach((b) => {
      b.onclick = () => {
        rwState.avatar = b.dataset.av;
        rwRenderPickers();
        rwSyncPreview();
      };
    });

    $("rwHues").innerHTML = WIZ_HUES.map(
      (h) => `<button type="button" class="hu ${rwState.hue === h.deg ? "on" : ""}" data-hue="${h.deg}" style="background:${h.color}" title="色相 ${h.deg}°"></button>`,
    ).join("");
    $("rwHues").querySelectorAll("[data-hue]").forEach((b) => {
      b.onclick = () => {
        rwState.hue = Number(b.dataset.hue);
        rwRenderPickers();
        rwSyncPreview();
      };
    });

    const allSkills = Array.from(new Set([...WIZ_SKILLS, ...rwState.skills]));
    $("rwSkLib").innerHTML = allSkills
      .map((sk) => `<button type="button" class="skpick ${rwState.skills.includes(sk) ? "on" : ""}" data-sk="${esc(sk)}">${esc(sk)}</button>`)
      .join("");
    $("rwSkLib").querySelectorAll("[data-sk]").forEach((b) => {
      b.onclick = () => {
        const sk = b.dataset.sk;
        if (rwState.skills.includes(sk)) rwState.skills = rwState.skills.filter((x) => x !== sk);
        else rwState.skills = [...rwState.skills, sk];
        rwRenderPickers();
        rwSyncPreview();
      };
    });

    $("rwModels").innerHTML = getWizardModels().map(
      (m) => `
        <button type="button" class="mopt ${rwState.model === m.value ? "on" : ""}" data-mod="${esc(m.value)}">
          <span class="mi" style="background:${m.c}">${modelIconHtml(m.k, m.a)}</span>
          <div><b>${esc(m.name)}</b><small>${esc(m.org)}</small></div>
        </button>
      `,
    ).join("");
    $("rwModels").querySelectorAll("[data-mod]").forEach((b) => {
      b.onclick = () => {
        rwState.model = b.dataset.mod;
        rwRenderPickers();
        rwSyncPreview();
      };
    });
  }

  async function openRoleWizard(opts = {}) {
    await refreshRoleLibrary();
    rwStep = 0;
    rwState.joinCurrentTask = opts.joinCurrentTask !== undefined ? opts.joinCurrentTask : Boolean(selectedTaskId);
    rwState.onSaved = opts.onSaved || null;
    $("rwDesc").value = "";
    $("rwErrName").style.display = "none";
    if (roleTemplates.length) rwApplyTemplate(roleTemplates[0]);
    else {
      rwSyncInputs();
      rwRenderPickers();
      rwSyncPreview();
    }
    rwRenderStep();
    openModalDialog("roleWiz", $("rwDesc"));
    lucide.createIcons();
  }

  $("addRoleBtn").onclick = () => openRoleWizard({ joinCurrentTask: true });
  bindModalDismiss("roleWiz", "rwClose");
  $("rwStp").querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      rwStep = Number(b.dataset.s);
      rwRenderStep();
    };
  });
  $("rwBack").onclick = () => {
    if (rwStep > 0) {
      rwStep -= 1;
      rwRenderStep();
    }
  };
  $("rwMagic").onclick = async () => {
    const desc = ($("rwDesc").value || "").trim();
    if (!desc) return;
    $("rwMagic").disabled = true;
    try {
      const data = await api("/api/roles/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: desc }),
      });
      if (data.suggestion) rwApplyTemplate({ ...data.suggestion, key: "custom" });
      showToast("已按你的描述自动填好职责与挂载插槽");
    } finally {
      $("rwMagic").disabled = false;
    }
  };

  $("rwName").addEventListener("input", () => {
    rwState.name = $("rwName").value.trim();
    $("rwErrName").style.display = "none";
    rwSyncPreview();
  });
  $("rwDu").addEventListener("input", () => {
    rwState.title = $("rwDu").value.trim();
    rwSyncPreview();
  });
  $("rwSlot").addEventListener("change", () => {
    rwState.slot = $("rwSlot").value;
    rwSyncPreview();
  });
  $("rwOut").addEventListener("input", () => {
    rwState.outputFile = $("rwOut").value.trim();
    rwSyncPreview();
  });
  $("rwReadOnly").addEventListener("change", () => {
    rwState.readOnlyCode = $("rwReadOnly").checked;
  });
  $("rwDuty").addEventListener("input", () => {
    rwState.duty = $("rwDuty").value.split("\n").map((s) => s.trim()).filter(Boolean);
    rwSyncPreview();
  });
  $("rwNot").addEventListener("input", () => {
    rwState.notDuty = $("rwNot").value.split("\n").map((s) => s.trim()).filter(Boolean);
    rwSyncPreview();
  });
  $("rwPrompt").addEventListener("input", () => {
    rwState.skillPrompt = $("rwPrompt").value.trim();
  });

  $("rwNext").onclick = async () => {
    if (rwStep === 0 && !rwState.name) {
      $("rwErrName").style.display = "block";
      $("rwName").focus();
      return;
    }
    if (rwStep < 2) {
      rwStep += 1;
      rwRenderStep();
      return;
    }
    $("rwNext").disabled = true;
    try {
      const shouldJoin = $("rwJoin").checked && Boolean(selectedTaskId) && !rwState.onSaved;
      const res = await api("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: rwState.name,
          title: rwState.title || "专家",
          avatar: rwState.avatar,
          hue: rwState.hue,
          slot: rwState.slot,
          outputFile: rwState.outputFile || "specialist-notes.md",
          readOnlyCode: rwState.readOnlyCode,
          duty: rwState.duty,
          notDuty: rwState.notDuty,
          skills: rwState.skills,
          model: rwState.model || undefined,
          skillPrompt: rwState.skillPrompt || undefined,
          ...(shouldJoin ? { joinTaskId: selectedTaskId } : {}),
        }),
      });
      customRoleLibrary = res.customRoles || customRoleLibrary;
      closeModalDialog("roleWiz");
      if (rwState.onSaved && res.role) {
        rwState.onSaved(res.role);
      } else if (res.joinedTask) {
        await refreshArtifactsQuiet();
        renderAll();
      }
      showToast(`角色「${res.role?.name || rwState.name}」已保存${res.joinedTask ? "并加入当前任务" : "到专家角色库"}`);
    } catch (err) {
      alert(`创建角色失败：${err.message}`);
    } finally {
      $("rwNext").disabled = false;
    }
  };

  let composerMode = "task"; // "task" (default: act on current task) | "new" (explicit new task)
  let composerIntent = "task";

  function syncComposerUi() {
    const inp = $("inp");
    const tgt = $("tgt");
    const sendBtn = $("send");
    document.querySelectorAll("#composerMode [data-cmode]").forEach((b) => {
      b.classList.toggle("on", b.dataset.cmode === composerMode);
    });
    if (!inp || !tgt) return;
    if (composerMode === "new" || !snapshot) {
      inp.placeholder = "输入需求，直接创建并启动新任务...";
      const defaultExec = doctorReport?.recommendedExecutor || "opencode";
      const label = defaultExec === "opencode" ? shortModelLabel(modelCatalog.defaultModel || "opencode") : defaultExec;
      tgt.textContent = `开新任务 · ${label}`;
      if (sendBtn) sendBtn.title = "创建并启动新任务";
      return;
    }
    if (composerIntent === "revise_ui") {
      inp.placeholder = "写下原型修改意见，发给小彩调整...";
      tgt.textContent = "修改原型";
      if (sendBtn) sendBtn.title = "提交原型修改意见";
      return;
    }
    const { state, running } = snapshot;
    if (running) {
      inp.placeholder = "任务运行中，可切到「开新任务」并行启动...";
      tgt.textContent = "当前任务运行中";
    } else if (state?.status === "waiting_user") {
      inp.placeholder = "写下原型修改意见，发给小彩调整...";
      tgt.textContent = "修改原型";
    } else if (state?.stages?.arch?.status === "done") {
      inp.placeholder = "写下局部返工意见，或输入「继续」续跑...";
      tgt.textContent = "提出返工意见";
    } else {
      inp.placeholder = "输入「继续」从检查点恢复...";
      tgt.textContent = "继续当前任务";
    }
    if (sendBtn) sendBtn.title = "发送";
  }

  document.querySelectorAll("#composerMode [data-cmode]").forEach((btn) => {
    btn.onclick = () => {
      persistDraftValue(currentDraftKey(), $("inp")?.value || "");
      composerMode = btn.dataset.cmode || "task";
      composerIntent = "task";
      syncComposerUi();
      restoreCurrentDraft();
      $("inp")?.focus();
    };
  });

  $("inp")?.addEventListener("input", () => {
    const key = currentDraftKey();
    const val = $("inp")?.value || "";
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => persistDraftValue(key, val), 200);
  });

  async function handleComposerSend() {
    const v = ($("inp")?.value || "").trim();
    if (!v) return;
    const activeDraftKey = currentDraftKey();
    if (composerMode === "new" || !selectedTaskId || !snapshot) {
      $("inp").value = "";
      persistDraftValue(activeDraftKey, "");
      const title = v.length > 26 ? v.slice(0, 26) : v;
      const defaultExec = doctorReport?.recommendedExecutor || "opencode";
      await launchTask({
        title,
        goal: v,
        executor: defaultExec,
        model: defaultExec === "opencode" ? (modelCatalog.defaultModel || "") : "",
        autoSwitchModel: false,
      });
      composerMode = "task";
      syncComposerUi();
      restoreCurrentDraft();
      return;
    }

    const { state, running } = snapshot;
    if (running) {
      showToast("当前任务运行中；如需并行新建，请切到「开新任务」");
      return;
    }

    const isResumeCmd = /^(继续|继续执行|续跑|resume|continue|go)$/i.test(v);
    $("inp").value = "";
    persistDraftValue(activeDraftKey, "");
    try {
      if (composerIntent === "revise_ui") {
        await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/revise-ui`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feedback: v }),
        });
        composerIntent = "task";
        showToast("已提交原型修改意见，完成后需要重新确认");
        await refreshArtifactsQuiet();
        return;
      }
      if (isResumeCmd && state?.status !== "delivered") {
        if (snapshot.insights?.failure) { await performTaskRetry(false); return; }
        const selVal = $("resumeModel")?.value || "";
        const [ex, mod] = selVal ? selVal.split("|") : [];
        await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/resume`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(ex ? { executor: ex, model: mod || "" } : {}),
        });
        showToast(`已从检查点继续执行 ${selectedTaskId}`);
        await refreshTasks();
        return;
      }
      if (state?.status === "waiting_user") {
        await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/revise-ui`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback: v }),
        });
        showToast("已将原型修改意见发给小彩");
        await refreshTasks();
        return;
      }
      if (state?.stages?.arch?.status === "done") {
        await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/rework`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback: v }),
        });
        showToast("已提交局部返工（保留 Spec / UI / Arch）");
        await refreshTasks();
        return;
      }
      showToast("当前阶段尚未锁定架构；输入「继续」可续跑，或切到「开新任务」");
    } catch (err) {
      if (!$("inp").value) {
        $("inp").value = v;
        persistDraftValue(activeDraftKey, v);
      }
      alert(`操作失败：${err.message}`);
    }
  }
  $("send").onclick = handleComposerSend;
  $("inp").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleComposerSend();
    }
  });

  $("resumeBtn").onclick = async () => {
    if (!selectedTaskId) return;
    if (snapshot?.insights?.failure) { await performTaskRetry(false); return; }
    const selVal = $("resumeModel")?.value || "";
    const [ex, mod] = selVal ? selVal.split("|") : [];
    await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ex ? { executor: ex, model: mod || "" } : {}),
    });
    await refreshTasks();
  };

  $("cancelBtn").onclick = async () => {
    if (!selectedTaskId) return;
    await api(`/api/tasks/${encodeURIComponent(selectedTaskId)}/cancel`, { method: "POST" });
  };
  $("previewBtn").onclick = triggerPreviewLaunch;

  // Living avatar hover wiggle (matching prototype)
  document.addEventListener("mouseover", (e) => {
    const w = e.target.closest && e.target.closest(".node,.me,.avw,.ph");
    if (!w || w._wg) return;
    const g = w.querySelector(".wig");
    if (!g) return;
    w._wg = 1;
    g.classList.remove("go");
    void g.offsetWidth;
    g.classList.add("go");
    g.addEventListener("animationend", () => g.classList.remove("go"), { once: true });
  });
  document.addEventListener("mouseout", (e) => {
    const w = e.target.closest && e.target.closest(".node,.me,.avw,.ph");
    if (w && !w.contains(e.relatedTarget)) w._wg = 0;
  });
  document.addEventListener("visibilitychange", () => {
    document.body.classList.toggle("paused", document.hidden);
  });
  window.addEventListener("resize", () => layoutArena());
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => layoutArena()).observe($("arena"));
  }

  // Plain-Language Glossary Popover & Booklet Modal Events
  document.addEventListener("pointerover", (e) => {
    const term = e.target.closest && e.target.closest(".gloss-term");
    if (!term || glossPinned) return;
    clearTimeout(glossHideTimer);
    clearTimeout(glossShowTimer);
    if (!$("glossTip")?.hidden) {
      showGlossTip(term, false);
    } else {
      glossShowTimer = setTimeout(() => showGlossTip(term, false), 110);
    }
  });
  document.addEventListener("pointerout", (e) => {
    const term = e.target.closest && e.target.closest(".gloss-term");
    if (!term) return;
    clearTimeout(glossShowTimer);
    const to = e.relatedTarget;
    if (to && ($("glossTip")?.contains(to) || term.contains(to))) return;
    hideGlossTip(false);
  });
  document.addEventListener("focusin", (e) => {
    const term = e.target.closest && e.target.closest(".gloss-term");
    if (term && !glossPinned) showGlossTip(term, false);
  });
  document.addEventListener("focusout", (e) => {
    const term = e.target.closest && e.target.closest(".gloss-term");
    if (!term) return;
    const to = e.relatedTarget;
    if (to && $("glossTip")?.contains(to)) return;
    hideGlossTip(false);
  });
  document.addEventListener("click", (e) => {
    const term = e.target.closest && e.target.closest(".gloss-term");
    if (term) {
      e.stopPropagation();
      if (glossActiveAnchor === term && glossPinned && !$("glossTip").hidden) hideGlossTip(true);
      else showGlossTip(term, true);
      return;
    }
    if (!$("glossTip")?.contains(e.target)) hideGlossTip(true);
    if (!$("execMenu")?.hidden && !$("execMenu").contains(e.target) && !$("execSelectBtn")?.contains(e.target)) {
      closeExecMenu(false);
    }
    if (!$("modelMenu")?.hidden && !$("modelMenu").contains(e.target) && !$("modelCombo")?.contains(e.target)) {
      closeModelMenu(false);
    }
  });
  $("glossTip")?.addEventListener("pointerenter", () => clearTimeout(glossHideTimer));
  $("glossTip")?.addEventListener("pointerleave", () => hideGlossTip(false));
  $("glossTipAllBtn")?.addEventListener("click", () => openGlossModal(""));
  $("openGlossBtn")?.addEventListener("click", () => openGlossModal(""));
  bindModalDismiss("glossModal", "closeGlossModal");
  $("notifyToggleBtn")?.addEventListener("click", () => toggleDesktopNotify());
  syncNotifyBtnUi();
  $("openDoctorBtn")?.addEventListener("click", () => openDoctorModal());
  bindModalDismiss("doctorModal", "closeDoctorModal");
  $("doctorRefreshBtn")?.addEventListener("click", async () => {
    await refreshDoctor(false);
    showToast("环境自检已刷新");
  });
  $("doctorRunDemoBtn")?.addEventListener("click", async () => {
    closeModalDialog("doctorModal");
    await launchTask({
      title: "团队需求收集与排期看板（Demo）",
      goal: "演示 HANDY 完整交付闭环：需求契约 → 交互原型拍板 → 最小实现 → 确定性 Gate 1 门禁 → 架构师 CR → 独立 QA 与离线 HTML 交付报告。",
      executor: "mock",
      model: "",
      autoSwitchModel: false,
    });
  });
  $("glossSearchInput")?.addEventListener("input", (e) => {
    glossModalQuery = e.target.value || "";
    renderGlossModal();
  });
  $("glossCatTabs")?.querySelectorAll("[data-gcat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      glossModalCat = btn.dataset.gcat || "all";
      $("glossCatTabs").querySelectorAll("[data-gcat]").forEach((b) => b.classList.toggle("on", b === btn));
      renderGlossModal();
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("execMenu")?.hidden) {
        e.preventDefault();
        closeExecMenu(true);
        return;
      }
      if (!$("modelMenu")?.hidden) {
        e.preventDefault();
        closeModelMenu(true);
        return;
      }
      hideGlossTip(true);
      MODAL_DIALOG_IDS.forEach((id) => closeModalDialog(id));
      closePanel(true);
    }
  });
  window.addEventListener("scroll", () => {
    if (glossActiveAnchor && !$("glossTip")?.hidden) positionGlossTip(glossActiveAnchor);
    if (!$("execMenu")?.hidden) positionFloatingMenu($("execMenu"), $("execSelectBtn"));
    if (!$("modelMenu")?.hidden) positionFloatingMenu($("modelMenu"), $("modelCombo"));
  }, true);
  window.addEventListener("resize", () => {
    if (!$("execMenu")?.hidden) positionFloatingMenu($("execMenu"), $("execSelectBtn"));
    if (!$("modelMenu")?.hidden) positionFloatingMenu($("modelMenu"), $("modelCombo"));
  });

  // Desktop Reading-First Layout: collapsible fan arena + draggable pane resizer
  function setFocusRight(enabled, persist = true) {
    const app = $("appRoot");
    if (!app) return;
    const on = Boolean(enabled);
    app.dataset.focusRight = on ? "true" : "false";
    const btn = $("layoutFocusBtn");
    if (btn) {
      btn.setAttribute("aria-pressed", String(on));
      btn.title = on ? "展开左侧扇形协作图" : "专注阅读（收起协作图）";
    }
    if ($("layoutFocusText")) $("layoutFocusText").textContent = on ? "展开协作图" : "专注阅读";
    if (persist) {
      try { localStorage.setItem(LAYOUT_FOCUS_KEY, on ? "1" : "0"); } catch {}
    }
    if (!on) requestAnimationFrame(() => layoutArena());
  }

  function clampRightPaneWidth(px) {
    const leftW = window.innerWidth <= 1180 ? 200 : 240;
    const minCenter = window.innerWidth <= 1180 ? 280 : 320;
    const minRight = window.innerWidth <= 1180 ? 360 : 400;
    const maxRight = Math.max(minRight, window.innerWidth - leftW - minCenter - 6);
    return Math.round(Math.max(minRight, Math.min(maxRight, px)));
  }

  function applyRightPaneWidth(px, persist = true) {
    const app = $("appRoot");
    if (!app) return;
    if (px === null || !Number.isFinite(px)) {
      app.style.removeProperty("--right-pane-w");
      if (persist) { try { localStorage.removeItem(LAYOUT_RIGHT_W_KEY); } catch {} }
      requestAnimationFrame(() => layoutArena());
      return;
    }
    const clamped = clampRightPaneWidth(px);
    app.style.setProperty("--right-pane-w", `${clamped}px`);
    if (persist) { try { localStorage.setItem(LAYOUT_RIGHT_W_KEY, String(clamped)); } catch {} }
    requestAnimationFrame(() => layoutArena());
  }

  function initDesktopLayout() {
    try {
      const savedW = Number(localStorage.getItem(LAYOUT_RIGHT_W_KEY));
      if (Number.isFinite(savedW) && savedW >= 360) applyRightPaneWidth(savedW, false);
      const savedFocus = localStorage.getItem(LAYOUT_FOCUS_KEY);
      if (savedFocus === "1") setFocusRight(true, false);
    } catch {}

    $("layoutFocusBtn")?.addEventListener("click", () => {
      const cur = $("appRoot")?.dataset.focusRight === "true";
      setFocusRight(!cur, true);
    });
    $("arenaCollapseBtn")?.addEventListener("click", () => setFocusRight(true, true));
    $("arenaExpandBtn")?.addEventListener("click", () => setFocusRight(false, true));
    $("centerRail")?.addEventListener("click", (e) => {
      if (!e.target.closest("button")) setFocusRight(false, true);
    });
    $("mobGoStatusBtn")?.addEventListener("click", () => {
      setMobView("chat");
      switchRightTab("chat");
      requestAnimationFrame(() => {
        const target = $("recoveryRetry") || $("runResume") || $("runStop") || $("runJumpProto") || $("runToggle");
        target?.focus({ preventScroll: true });
      });
    });

    const resizer = $("paneResizer");
    if (resizer) {
      let dragging = false;
      resizer.addEventListener("pointerdown", (e) => {
        if (window.innerWidth <= 900 || $("appRoot")?.dataset.focusRight === "true") return;
        dragging = true;
        resizer.classList.add("active");
        document.body.classList.add("resizing");
        resizer.setPointerCapture?.(e.pointerId);
      });
      resizer.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        applyRightPaneWidth(window.innerWidth - e.clientX, false);
      });
      const finishDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        resizer.classList.remove("active");
        document.body.classList.remove("resizing");
        if (e?.pointerId != null) { try { resizer.releasePointerCapture?.(e.pointerId); } catch {} }
        const curW = $("rightPane")?.getBoundingClientRect().width;
        if (Number.isFinite(curW) && curW > 0) applyRightPaneWidth(curW, true);
      };
      resizer.addEventListener("pointerup", finishDrag);
      resizer.addEventListener("pointercancel", finishDrag);
      resizer.addEventListener("dblclick", () => applyRightPaneWidth(null, true));
      resizer.addEventListener("keydown", (e) => {
        if (window.innerWidth <= 900 || $("appRoot")?.dataset.focusRight === "true") return;
        const curW = $("rightPane")?.getBoundingClientRect().width || 520;
        if (e.key === "ArrowLeft") { e.preventDefault(); applyRightPaneWidth(curW + 32, true); }
        else if (e.key === "ArrowRight") { e.preventDefault(); applyRightPaneWidth(curW - 32, true); }
        else if (e.key === "Home") { e.preventDefault(); applyRightPaneWidth(null, true); }
      });
    }

    window.addEventListener("resize", () => {
      if (window.innerWidth <= 900) return;
      const saved = parseFloat($("appRoot")?.style.getPropertyValue("--right-pane-w"));
      if (Number.isFinite(saved)) applyRightPaneWidth(saved, false);
    });
  }

  // Mobile (<900px) View Switcher & Quick Controls
  function setMobView(view) {
    const app = $("appRoot");
    if (!app) return;
    app.dataset.mobView = view;
    $("mobTabs")?.querySelectorAll("[data-mview]").forEach((b) => {
      b.classList.toggle("on", b.dataset.mview === view);
      b.setAttribute("aria-pressed", String(b.dataset.mview === view));
    });
    if (view === "arena") {
      requestAnimationFrame(() => layoutArena());
    }
  }
  $("mobTabs")?.querySelectorAll("[data-mview]").forEach((b) => {
    b.onclick = () => setMobView(b.dataset.mview || "arena");
  });
  $("mobTaskSel")?.addEventListener("change", (e) => {
    if (e.target.value) selectTask(e.target.value);
  });
  $("mobNewBtn")?.addEventListener("click", openNewTaskModal);
  $("mobGlossBtn")?.addEventListener("click", () => openGlossModal(""));
  $("mobRoleFilterBtn")?.addEventListener("click", () => {
    const pane = $("rightPane");
    if (!pane) return;
    const nextOpen = pane.dataset.mobRoles !== "open";
    pane.dataset.mobRoles = nextOpen ? "open" : "closed";
    $("mobRoleFilterBtn")?.setAttribute("aria-expanded", String(nextOpen));
  });

  $("taskFilters")?.querySelectorAll("[data-tfilter]").forEach((btn) => {
    btn.onclick = () => setTaskFilter(btn.dataset.tfilter || "all", true);
  });

  $("serverMeta").textContent = `${location.host} · SSE 实时驱动`;
  initDesktopLayout();
  try {
    const savedFilter = localStorage.getItem(STATE_FILTER_KEY);
    if (savedFilter) setTaskFilter(savedFilter, false);
    const savedTab = localStorage.getItem(STATE_TAB_KEY);
    if (savedTab) switchRightTab(savedTab, false);
  } catch {}
  lucide.createIcons();

  function dismissSplash() {
    const sp = $("splash");
    if (!sp || sp.dataset.dismissed === "1") return;
    sp.dataset.dismissed = "1";
    const finish = () => sp.classList.add("gone");
    sp.addEventListener("transitionend", (e) => {
      if (e.target === sp && e.propertyName === "opacity") finish();
    }, { once: true });
    requestAnimationFrame(() => sp.classList.add("out"));
    setTimeout(finish, 460);
  }

  const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const minSplashMs = prefersReduced ? 180 : 680;
  const bootStartedAt = Date.now();
  const safetySplashTimer = setTimeout(dismissSplash, 2400);
  Promise.allSettled([refreshModelCatalog(), refreshDoctor(true), refreshRoleLibrary(), refreshTasks()]).finally(() => {
    clearTimeout(safetySplashTimer);
    const remain = Math.max(0, minSplashMs - (Date.now() - bootStartedAt));
    if (remain > 0) setTimeout(dismissSplash, remain);
    else dismissSplash();
  });

  setInterval(() => { refreshTasks(); refreshArtifactsQuiet(); }, 6000);
  setInterval(() => { if (snapshot?.running) renderTaskStatus(); }, 1000);
})();
