import fs from "node:fs";
import path from "node:path";
import type { CustomRoleDef, RoleSlot, StageId } from "./types.ts";

export interface RoleTemplate {
  key: string;
  name: string;
  title: string;
  summary: string;
  avatar: string;
  hue: number;
  slot: RoleSlot;
  outputFile: string;
  readOnlyCode: boolean;
  duty: string[];
  notDuty: string[];
  skills: string[];
  defaultModel?: string;
}

export const ROLE_SLOT_META: Record<
  RoleSlot,
  { label: string; desc: string; afterStage: StageId | null }
> = {
  before_spec: {
    label: "Spec 之前（前置调研/数据）",
    desc: "在阿规写需求前运行，产出供产品与设计参考的基准文档",
    afterStage: null,
  },
  before_ui: {
    label: "Spec 后 · UI 前（文案/内容）",
    desc: "基于已定稿需求产出文案与微交互提示，喂给小彩和阿铁",
    afterStage: "spec",
  },
  after_gate1: {
    label: "Gate 1 后（只读安全/专项审计）",
    desc: "只读审查阿铁提交的代码，输出风险清单，严禁改业务源码",
    afterStage: "gate1",
  },
  after_qa: {
    label: "QA 通过后（运维/上线预案）",
    desc: "汇总环境配置、健康检查、监控与回滚方案随交付包一起输出",
    afterStage: "qa",
  },
};

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: "researcher",
    name: "小研",
    title: "调研",
    summary: "竞品拆解、场景痛点",
    avatar: "/assets/avatars/avatar-researcher.png",
    hue: 0,
    slot: "before_spec",
    outputFile: "research.md",
    readOnlyCode: true,
    duty: [
      "拆解参考产品核心流程与交互亮点",
      "提炼目标用户高频场景与关键差异点",
    ],
    notDuty: ["不直接定需求范围", "不写代码或原型"],
    skills: ["竞品分析", "用户画像", "流程拆解"],
  },
  {
    key: "writer",
    name: "小文",
    title: "文案",
    summary: "空态/报错/引导微文案",
    avatar: "/assets/avatars/avatar-writer.png",
    hue: 0,
    slot: "before_ui",
    outputFile: "copywriting.md",
    readOnlyCode: true,
    duty: [
      "撰写首屏标题、按钮动作词、空态与表单报错文案",
      "保持产品语气自然克制，消除机械 AI 腔",
    ],
    notDuty: ["不改产品业务规则", "不直接修改前端代码"],
    skills: ["UX 微文案", "空态引导", "语气规范"],
  },
  {
    key: "security",
    name: "小安",
    title: "安全",
    summary: "代码安全与越权审查",
    avatar: "/assets/avatars/avatar-qa.png",
    hue: 45,
    slot: "after_gate1",
    outputFile: "security-report.md",
    readOnlyCode: true,
    duty: [
      "只读审查注入风险、XSS、输入校验与越权漏洞",
      "按 P0~P2 给出可落地修复建议与复核点",
    ],
    notDuty: ["严禁修改业务源码", "不替代功能黑盒 QA"],
    skills: ["OWASP 审计", "输入校验审查", "只读代码检索"],
  },
  {
    key: "ops",
    name: "小运",
    title: "运维",
    summary: "部署、监控与回滚方案",
    avatar: "/assets/avatars/avatar-eng.png",
    hue: 145,
    slot: "after_qa",
    outputFile: "deploy-plan.md",
    readOnlyCode: true,
    duty: [
      "整理环境变量、数据库迁移与一键启动清单",
      "输出健康检查、日志监控与故障回滚预案",
    ],
    notDuty: ["不擅自推送生产环境", "不改动已验通过的业务代码"],
    skills: ["容器部署", "健康检查", "回滚预案"],
  },
  {
    key: "data",
    name: "小数",
    title: "数据",
    summary: "核心指标与埋点口径",
    avatar: "/assets/avatars/avatar-pm.png",
    hue: 195,
    slot: "before_spec",
    outputFile: "metrics-plan.md",
    readOnlyCode: true,
    duty: [
      "定义北极星指标、转化漏斗与统计口径",
      "明确关键交互事件命名与验收基线",
    ],
    notDuty: ["不改接口实现", "不阻塞前端交付"],
    skills: ["指标体系", "漏斗分析", "口径定义"],
  },
  {
    key: "custom",
    name: "专家",
    title: "自定义",
    summary: "从零定义专家角色",
    avatar: "/assets/avatars/avatar-design.png",
    hue: 265,
    slot: "before_spec",
    outputFile: "specialist-notes.md",
    readOnlyCode: true,
    duty: ["按指定职责输出结构化专业产物"],
    notDuty: ["不越界修改其他阶段定稿产物"],
    skills: ["文档沉淀", "专项分析"],
  },
];

function registryFile(repoRoot: string): string {
  return path.join(repoRoot, "engine", "custom-roles.json");
}

export function listCustomRoles(repoRoot: string): CustomRoleDef[] {
  const file = registryFile(repoRoot);
  if (!fs.existsSync(file)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    return Array.isArray(data) ? (data as CustomRoleDef[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomRole(repoRoot: string, input: Partial<CustomRoleDef>): CustomRoleDef {
  const roles = listCustomRoles(repoRoot);
  const name = String(input.name || "").trim().slice(0, 12) || "专家";
  const title = String(input.title || "").trim().slice(0, 10) || "专项顾问";
  const rawId = String(input.id || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = rawId || `role_${Date.now().toString(36).slice(-5)}`;
  const validSlots: RoleSlot[] = ["before_spec", "before_ui", "after_gate1", "after_qa"];
  const slot: RoleSlot = validSlots.includes(input.slot as RoleSlot)
    ? (input.slot as RoleSlot)
    : "before_spec";
  const rawOut = String(input.outputFile || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
  const outputFile = rawOut && /\.(md|json)$/i.test(rawOut) ? rawOut : `${id}.md`;

  const role: CustomRoleDef = {
    id,
    name,
    title,
    avatar: String(input.avatar || "/assets/avatars/avatar-researcher.png"),
    hue: typeof input.hue === "number" && Number.isFinite(input.hue) ? input.hue : 0,
    slot,
    outputFile,
    readOnlyCode: input.readOnlyCode !== false,
    duty: Array.isArray(input.duty)
      ? input.duty.map((s) => String(s).trim()).filter(Boolean)
      : ["按指定职责输出清晰可复用的结构化产物"],
    notDuty: Array.isArray(input.notDuty)
      ? input.notDuty.map((s) => String(s).trim()).filter(Boolean)
      : ["不越界修改其他阶段产物或业务源码"],
    skills: Array.isArray(input.skills)
      ? input.skills.map((s) => String(s).trim()).filter(Boolean)
      : ["专项分析"],
    ...(input.model ? { model: String(input.model).trim() } : {}),
    ...(input.skillPrompt ? { skillPrompt: String(input.skillPrompt).trim() } : {}),
    createdAt: input.createdAt || new Date().toISOString(),
  };

  const idx = roles.findIndex((r) => r.id === role.id);
  if (idx >= 0) roles[idx] = role;
  else roles.push(role);

  const file = registryFile(repoRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(roles, null, 2) + "\n", "utf8");
  return role;
}

export function deleteCustomRole(repoRoot: string, roleId: string): boolean {
  const roles = listCustomRoles(repoRoot);
  const next = roles.filter((r) => r.id !== roleId);
  if (next.length === roles.length) return false;
  fs.writeFileSync(registryFile(repoRoot), JSON.stringify(next, null, 2) + "\n", "utf8");
  return true;
}

export function suggestCustomRoleFromText(desc: string): Partial<CustomRoleDef> {
  const text = desc.trim();
  const low = text.toLowerCase();
  if (/安全|渗透|漏洞|鉴权|越权|xss|csrf|owasp|合规|审计/.test(low)) {
    const t = ROLE_TEMPLATES.find((x) => x.key === "security")!;
    return {
      ...t,
      duty: [...t.duty, `重点聚焦：${text.slice(0, 60)}`],
    };
  }
  if (/文案|营销|推广|seo|标题|引导|公告|说明/.test(low)) {
    const t = ROLE_TEMPLATES.find((x) => x.key === "writer")!;
    return {
      ...t,
      duty: [...t.duty, `围绕需求优化表达：${text.slice(0, 60)}`],
    };
  }
  if (/运维|部署|docker|k8s|监控|告警|上线|灰度|回滚|ci/.test(low)) {
    const t = ROLE_TEMPLATES.find((x) => x.key === "ops")!;
    return {
      ...t,
      duty: [...t.duty, `覆盖交付目标：${text.slice(0, 60)}`],
    };
  }
  if (/数据|指标|埋点|统计|报表|漏斗|sql|分析/.test(low)) {
    const t = ROLE_TEMPLATES.find((x) => x.key === "data")!;
    return {
      ...t,
      duty: [...t.duty, `聚焦指标场景：${text.slice(0, 60)}`],
    };
  }
  if (/调研|竞品|对比|行业|参考|访谈|拆解/.test(low)) {
    const t = ROLE_TEMPLATES.find((x) => x.key === "researcher")!;
    return {
      ...t,
      duty: [...t.duty, `围绕目标调研：${text.slice(0, 60)}`],
    };
  }
  return {
    name: "小专",
    title: "专项顾问",
    avatar: "/assets/avatars/avatar-researcher.png",
    hue: 265,
    slot: "before_spec",
    outputFile: "specialist-notes.md",
    readOnlyCode: true,
    duty: [text ? `围绕「${text.slice(0, 80)}」输出可落地建议与约束清单` : "输出结构化专业建议"],
    notDuty: ["不越界直接修改业务源码", "不阻塞主流程"],
    skills: ["专项审查", "结构化输出"],
  };
}

export interface InferredTeamPlan {
  teamProfile: "fullstack" | "no_ui" | "prototype_only";
  enabledStages: StageId[];
  rationale: string;
  suggestedCustomRoleIds: string[];
  recommendedTemplates: string[];
}

/**
 * Handy's deterministic task-team planner: infers which built-in stages are needed
 * and which specialist roles (if any) fit the user's request, without splitting full-stack eng.
 */
export function inferTeamPlan(
  title: string,
  goal: string,
  customRoles: CustomRoleDef[],
): InferredTeamPlan {
  const combined = `${title} ${goal}`.toLowerCase();

  const isProtoOnly =
    /仅原型|只出原型|只做原型|只做设计|纯原型|不写代码|无需开发|仅方案|先出原型/.test(combined);
  const isNoUi =
    !isProtoOnly &&
    /纯后端|仅接口|只需接口|api\s*服务|后台脚本|命令行|\bcli\b|数据迁移|无需界面|不需要\s*ui|跳过\s*ui|无前端/.test(
      combined,
    );

  let teamProfile: InferredTeamPlan["teamProfile"] = "fullstack";
  let enabledStages: StageId[] = [
    "spec",
    "ui",
    "arch",
    "implement",
    "gate1",
    "cr",
    "qa",
    "deliver",
  ];
  let rationale =
    "识别为端到端全栈 Web 需求：启用完整 6 角色编制（阿规 → 小彩交互原型 → 阿构 → 阿铁全栈一体 → Gate 1 → 阿构 CR → 小核 QA）。";

  if (isProtoOnly) {
    teamProfile = "prototype_only";
    enabledStages = ["spec", "ui", "deliver"];
    rationale =
      "识别为「方案 / 交互原型验证」需求：Handy 自动裁剪掉架构、编码、Gate 1 与 QA 沙箱，只派阿规 + 小彩快速交付可点原型。";
  } else if (isNoUi) {
    teamProfile = "no_ui";
    enabledStages = ["spec", "arch", "implement", "gate1", "cr", "qa", "deliver"];
    rationale =
      "识别为纯后端 / 接口 / 脚本类需求：Handy 自动跳过小彩（UI 原型），直接由阿规 → 阿构 → 阿铁 → Gate 1 → CR → 小核闭环交付。";
  }

  const recommendedTemplates: string[] = [];
  if (/参考|竞品|对比|调研|对标|https?:\/\//.test(combined)) recommendedTemplates.push("researcher");
  if (/活动|邀请|营销|文案|落地页|推广/.test(combined)) recommendedTemplates.push("writer");
  if (/安全|权限|登录|支付|审计|合规|敏感/.test(combined)) recommendedTemplates.push("security");
  if (/部署|上线|docker|运维|监控|灰度/.test(combined)) recommendedTemplates.push("ops");

  const suggestedCustomRoleIds = customRoles
    .filter((r) => {
      const hay = `${r.name} ${r.title} ${r.skills.join(" ")}`.toLowerCase();
      if (recommendedTemplates.includes("security") && /安全|审计|合规/.test(hay)) return true;
      if (recommendedTemplates.includes("researcher") && /调研|竞品/.test(hay)) return true;
      if (recommendedTemplates.includes("writer") && /文案|营销/.test(hay)) return true;
      if (recommendedTemplates.includes("ops") && /运维|部署/.test(hay)) return true;
      return false;
    })
    .map((r) => r.id);

  return {
    teamProfile,
    enabledStages,
    rationale,
    suggestedCustomRoleIds,
    recommendedTemplates,
  };
}
