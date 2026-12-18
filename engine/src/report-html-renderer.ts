import fs from "node:fs";
import path from "node:path";

interface ReportChip {
  text: string;
  sem?: string;
  mono?: boolean;
}

interface ReportFact {
  k?: string;
  v?: string;
  label?: string;
  value?: string;
  sub?: string;
  sem?: string;
}

interface ReportBlock {
  type: string;
  text?: string;
  title?: string;
  sem?: string;
  lang?: string;
  columns?: string[];
  rows?: unknown[][];
  numCols?: number[];
  semCol?: { col: number; map?: Record<string, string> };
  items?: Array<Record<string, unknown>>;
}

interface ReportSection {
  id: string;
  title: string;
  tag?: string;
  tagSem?: string;
  blocks?: ReportBlock[];
}

export interface StructuredReportDoc {
  meta: {
    kind?: "PLAN" | "CR" | "BUG";
    code: string;
    title: string;
    sub?: string;
    date?: string;
    brand?: string;
    crumbs?: string[];
    chips?: ReportChip[];
    facts?: ReportFact[];
    side?: ReportFact[];
  };
  verdict?: {
    label?: string;
    one?: string;
    text?: string;
    facts?: ReportFact[];
    rows?: ReportFact[];
  };
  sections?: ReportSection[];
  closure?: {
    checks?: Array<{ text: string; status?: string }>;
    meta?: Array<{ k: string; v: string }>;
    footer?: string;
    sig?: string;
  };
}

interface ReportIndexEntry {
  code: string;
  kind: "PLAN" | "CR" | "BUG";
  title: string;
  sub: string;
  date: string;
  htmlFile: string;
  updatedAt: string;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMd(text: string): string {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br />");
}

function semClass(sem?: string): string {
  const s = String(sem || "neutral").toLowerCase();
  if (s === "ok" || s === "pass" || s === "done" || s === "high") return "sem-ok";
  if (s === "bad" || s === "fail" || s === "p0" || s === "error") return "sem-bad";
  if (s === "warn" || s === "p1" || s === "med" || s === "todo") return "sem-warn";
  if (s === "info" || s === "p2") return "sem-info";
  return "sem-neutral";
}

function renderBlock(block: ReportBlock): string {
  if (!block || typeof block !== "object") return "";
  switch (block.type) {
    case "md":
      return `<p class="blk-md">${renderInlineMd(block.text || "")}</p>`;

    case "callout":
      return `<div class="blk-callout ${semClass(block.sem)}">
        ${block.title ? `<div class="co-title">${esc(block.title)}</div>` : ""}
        <div class="co-body">${renderInlineMd(block.text || "")}</div>
      </div>`;

    case "table": {
      const cols = Array.isArray(block.columns) ? block.columns : [];
      const rows = Array.isArray(block.rows) ? block.rows : [];
      const numCols = new Set(Array.isArray(block.numCols) ? block.numCols : []);
      const semCol = block.semCol;
      const head = cols
        .map((c, idx) => `<th class="${numCols.has(idx) ? "num" : ""}">${esc(c)}</th>`)
        .join("");
      const body = rows
        .map((r) => {
          const cells = (Array.isArray(r) ? r : []).map((cell, idx) => {
            const raw = String(cell ?? "-");
            const cls = numCols.has(idx) ? "num" : "";
            if (semCol && semCol.col === idx) {
              const mapped = semCol.map?.[raw] || semCol.map?.[raw.toUpperCase()] || "neutral";
              return `<td class="${cls}"><span class="pill ${semClass(mapped)}">${esc(raw)}</span></td>`;
            }
            return `<td class="${cls}">${renderInlineMd(raw)}</td>`;
          });
          return `<tr>${cells.join("")}</tr>`;
        })
        .join("");
      return `<div class="tbl-wrap"><table class="blk-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    }

    case "steps": {
      const items = Array.isArray(block.items) ? block.items : [];
      return `<ol class="blk-steps">${items
        .map((it) => {
          const st = it.status as { text?: string; sem?: string } | undefined;
          return `<li>
            <div class="st-head">
              <strong>${esc(it.title || "")}</strong>
              ${st?.text ? `<span class="pill ${semClass(st.sem)}">${esc(st.text)}</span>` : ""}
            </div>
            ${it.text ? `<div class="st-text">${renderInlineMd(String(it.text))}</div>` : ""}
          </li>`;
        })
        .join("")}</ol>`;
    }

    case "findings": {
      const items = Array.isArray(block.items) ? block.items : [];
      return `<div class="blk-findings">${items
        .map((f) => {
          const sev = String(f.sev || "P2").toUpperCase();
          const openAttr = f.open ? " open" : "";
          return `<details class="finding"${openAttr}>
            <summary>
              <span class="pill ${semClass(sev)}">${esc(sev)}</span>
              ${f.id ? `<code class="fid">${esc(f.id)}</code>` : ""}
              <span class="ftitle">${esc(f.title || "")}</span>
              ${f.loc ? `<code class="floc">${esc(f.loc)}</code>` : ""}
            </summary>
            <div class="fbody">
              ${f.text ? `<p>${renderInlineMd(String(f.text))}</p>` : ""}
              ${f.fix ? `<div class="ffix"><strong>建议修复：</strong>${renderInlineMd(String(f.fix))}</div>` : ""}
            </div>
          </details>`;
        })
        .join("")}</div>`;
    }

    case "checklist": {
      const items = Array.isArray(block.items) ? block.items : [];
      return `<ul class="blk-check">${items
        .map((it) => {
          const st = String(it.status || "todo").toLowerCase();
          const mark = st === "done" || st === "ok" ? "✓" : st === "bad" ? "✗" : "○";
          return `<li class="${semClass(st)}"><span class="ck-mark">${mark}</span><span>${esc(it.text || "")}</span></li>`;
        })
        .join("")}</ul>`;
    }

    case "evidence": {
      const items = Array.isArray(block.items) ? block.items : [];
      return `<div class="blk-evidence">${items
        .map(
          (ev) => `<details class="ev-card">
            <summary>
              <span class="pill ${semClass(String(ev.confidence || "info"))}">${esc(ev.type || "TRACE")}</span>
              <strong>${esc(ev.title || ev.id || "Evidence")}</strong>
              ${ev.summary ? `<span class="ev-sum">${esc(ev.summary)}</span>` : ""}
            </summary>
            <pre class="ev-raw">${esc(ev.raw || "")}</pre>
          </details>`,
        )
        .join("")}</div>`;
    }

    case "code":
      return `<div class="blk-code">
        ${block.title ? `<div class="code-hd"><span>${esc(block.title)}</span><code>${esc(block.lang || "text")}</code></div>` : ""}
        <pre><code>${esc(block.text || "")}</code></pre>
      </div>`;

    default:
      return block.text ? `<p class="blk-md">${renderInlineMd(block.text)}</p>` : "";
  }
}

const SHARED_CSS = `
:root{
  --bg:#FBF8F3;--surface:#FFFFFF;--surface-2:#F5EFE6;--ink:#1F1D1A;--muted:#6D655B;
  --line:rgba(31,29,26,.11);--brand:#FF8A3D;--brand-ink:#9A3E00;--brand-soft:rgba(255,138,61,.12);
  --ok:#15803D;--ok-bg:rgba(21,128,61,.1);--warn:#B45309;--warn-bg:rgba(180,83,9,.11);
  --bad:#B91C1C;--bad-bg:rgba(185,28,28,.1);--info:#1D4ED8;--info-bg:rgba(29,78,216,.1);
  --mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans SC",sans-serif;
}
[data-theme="dark"]{
  --bg:#0F1115;--surface:#161921;--surface-2:#1E222D;--ink:#F3EFE8;--muted:#9CA3AF;
  --line:rgba(255,255,255,.1);--brand:#FF9650;--brand-ink:#FFB37E;--brand-soft:rgba(255,150,80,.16);
  --ok:#4ADE80;--ok-bg:rgba(74,222,128,.14);--warn:#FBBF24;--warn-bg:rgba(251,191,36,.15);
  --bad:#F87171;--bad-bg:rgba(248,113,113,.15);--info:#60A5FA;--info-bg:rgba(96,165,250,.15);
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:var(--brand-ink);text-decoration:none}a:hover{text-decoration:underline}
code,pre{font-family:var(--mono)}
.topbar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:12px;padding:12px 24px;background:var(--surface);border-bottom:1px solid var(--line)}
.brand-dot{width:10px;height:10px;border-radius:99px;background:var(--brand);display:inline-block}
.crumbs{font-size:13px;color:var(--muted);display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sp{flex:1}
.btn-top{border:1px solid var(--line);background:var(--surface-2);color:var(--ink);border-radius:8px;padding:5px 10px;font-size:12.5px;cursor:pointer}
.btn-top:hover{border-color:var(--brand)}
.shell{max-width:1180px;margin:0 auto;padding:28px 24px 64px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:28px}
@media(max-width:900px){.shell{grid-template-columns:1fr}.toc{display:none}}
.toc{position:sticky;top:68px;align-self:start;padding:14px;border-radius:14px;background:var(--surface);border:1px solid var(--line);font-size:13px}
.toc h4{margin:0 0 10px;font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.toc a{display:block;padding:5px 8px;border-radius:7px;color:var(--muted);margin-bottom:2px}
.toc a:hover{background:var(--surface-2);color:var(--ink);text-decoration:none}
.hero{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:24px;margin-bottom:20px}
.hero-grid{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:20px}
@media(max-width:760px){.hero-grid{grid-template-columns:1fr}}
.hero h1{margin:8px 0 6px;font-size:24px;line-height:1.3}
.hero .sub{margin:0;color:var(--muted);font-size:13.5px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.pill{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;white-space:nowrap}
.pill.mono{font-family:var(--mono);font-weight:500}
.sem-ok{background:var(--ok-bg);color:var(--ok)}
.sem-bad{background:var(--bad-bg);color:var(--bad)}
.sem-warn{background:var(--warn-bg);color:var(--warn)}
.sem-info{background:var(--info-bg);color:var(--info)}
.sem-neutral{background:var(--surface-2);color:var(--muted)}
.facts-inline{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
.facts-inline .fk{font-size:11.5px;color:var(--muted)}.facts-inline .fv{font-size:13px;font-weight:600}
.side-box{background:var(--surface-2);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.side-row{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px}
.side-row span:first-child{color:var(--muted)}
.side-row b{font-variant-numeric:tabular-nums}
.verdict{background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--brand);border-radius:16px;padding:20px 22px;margin-bottom:20px}
.verdict .vlabel{font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--brand-ink);font-weight:700}
.verdict .vone{margin:4px 0 8px;font-size:18px;font-weight:700}
.verdict .vtext{margin:0 0 14px;color:var(--muted);font-size:14px}
.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px;margin-bottom:14px}
.kpi{background:var(--surface-2);border-radius:12px;padding:12px 14px}
.kpi .kl{font-size:12px;color:var(--muted)}.kpi .kv{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;margin:2px 0}.kpi .ks{font-size:11.5px;color:var(--muted)}
.kv-rows{display:grid;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.kv-row{display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;font-size:13px}
.kv-row span:first-child{color:var(--muted);font-weight:600}
.sec{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin-bottom:18px}
.sec-hd{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.sec-hd h2{margin:0;font-size:17px}
.blk-md{margin:0 0 12px;font-size:14px}
.blk-md code,.blk-table code,.co-body code,.st-text code{background:var(--surface-2);padding:1px 5px;border-radius:5px;font-size:12.5px}
.blk-callout{border-radius:12px;padding:12px 14px;margin:12px 0;font-size:13.5px}
.co-title{font-weight:700;margin-bottom:4px}
.tbl-wrap{overflow-x:auto;margin:12px 0;border:1px solid var(--line);border-radius:12px}
.blk-table{width:100%;border-collapse:collapse;font-size:13px}
.blk-table th,.blk-table td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
.blk-table th{background:var(--surface-2);font-weight:600;color:var(--muted);font-size:12px}
.blk-table tr:last-child td{border-bottom:none}
.blk-table .num{text-align:right;font-variant-numeric:tabular-nums;font-family:var(--mono)}
.blk-steps{margin:12px 0;padding:0;list-style:none;display:grid;gap:8px}
.blk-steps li{background:var(--surface-2);border-radius:11px;padding:10px 13px}
.st-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13.5px}
.st-text{margin-top:4px;font-size:13px;color:var(--muted)}
.blk-findings,.blk-evidence{display:grid;gap:10px;margin:12px 0}
.finding,.ev-card{border:1px solid var(--line);border-radius:12px;background:var(--surface-2);overflow:hidden}
.finding summary,.ev-card summary{cursor:pointer;padding:10px 13px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;list-style:none}
.fid,.floc{font-size:12px;color:var(--muted)}
.ftitle{font-weight:600}.ev-sum{color:var(--muted);font-size:12.5px}
.fbody{padding:0 13px 12px;font-size:13px;border-top:1px solid var(--line)}
.fbody p{margin:10px 0 6px}
.ffix{background:var(--surface);padding:8px 10px;border-radius:8px;margin-top:6px}
.ev-raw{margin:0;padding:12px 13px;border-top:1px solid var(--line);font-size:12px;overflow-x:auto;background:var(--surface);white-space:pre-wrap;word-break:break-word}
.blk-check{margin:10px 0;padding:0;list-style:none;display:grid;gap:6px}
.blk-check li{display:flex;align-items:center;gap:9px;padding:8px 11px;border-radius:10px;font-size:13.5px}
.ck-mark{font-weight:700;width:18px;text-align:center}
.blk-code{margin:12px 0;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.code-hd{display:flex;justify-content:space-between;align-items:center;padding:7px 12px;background:var(--surface-2);font-size:12px;color:var(--muted)}
.blk-code pre{margin:0;padding:12px 14px;overflow-x:auto;font-size:12.5px;background:var(--surface)}
.closure{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px 22px;margin-top:20px}
.cl-meta{display:flex;flex-wrap:wrap;gap:14px;font-size:12.5px;color:var(--muted);margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
.cl-ft{margin-top:10px;font-size:12px;color:var(--muted);display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
@media print{.topbar,.toc{display:none}.shell{display:block;padding:0}}
`;

const THEME_TOGGLE_SCRIPT = `
      var key = "handy-theme";
      var cur = localStorage.getItem(key) || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
      document.documentElement.dataset.theme = cur;
      var btn = document.getElementById("themeToggle");
      if (btn) btn.addEventListener("click", function(){
        cur = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = cur;
        try { localStorage.setItem(key, cur); } catch (e) {}
      });`;

export function renderStandaloneReportHtml(doc: StructuredReportDoc): string {
  const meta = doc.meta;
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  const verdict = doc.verdict;
  const closure = doc.closure;

  const chipsHtml = (meta.chips || [])
    .map((c) => `<span class="pill ${semClass(c.sem)} ${c.mono ? "mono" : ""}">${esc(c.text)}</span>`)
    .join("");

  const factsHtml = (meta.facts || []).length
    ? `<div class="facts-inline">${(meta.facts || [])
        .map((f) => `<div><div class="fk">${esc(f.k || f.label)}</div><div class="fv">${esc(f.v || f.value)}</div></div>`)
        .join("")}</div>`
    : "";

  const sideHtml = (meta.side || []).length
    ? `<div class="side-box">${(meta.side || [])
        .map(
          (s) => `<div class="side-row"><span>${esc(s.k)}</span><b class="pill ${semClass(s.sem)}">${esc(s.v)}</b></div>`,
        )
        .join("")}</div>`
    : "";

  const verdictHtml = verdict
    ? `<section class="verdict" id="verdict">
        ${verdict.label ? `<div class="vlabel">${esc(verdict.label)}</div>` : ""}
        ${verdict.one ? `<div class="vone">${esc(verdict.one)}</div>` : ""}
        ${verdict.text ? `<p class="vtext">${renderInlineMd(verdict.text)}</p>` : ""}
        ${
          verdict.facts?.length
            ? `<div class="kpi-grid">${verdict.facts
                .map(
                  (f) => `<div class="kpi">
                    <div class="kl">${esc(f.label || f.k)}</div>
                    <div class="kv">${esc(f.value || f.v)}</div>
                    ${f.sub ? `<div class="ks">${esc(f.sub)}</div>` : ""}
                  </div>`,
                )
                .join("")}</div>`
            : ""
        }
        ${
          verdict.rows?.length
            ? `<div class="kv-rows">${verdict.rows
                .map((r) => `<div class="kv-row"><span>${esc(r.k)}</span><span>${renderInlineMd(r.v || "-")}</span></div>`)
                .join("")}</div>`
            : ""
        }
      </section>`
    : "";

  const tocHtml = `<nav class="toc" aria-label="目录">
    <h4>目录导航</h4>
    ${verdict ? `<a href="#verdict">结论概要</a>` : ""}
    ${sections.map((s) => `<a href="#${esc(s.id)}">${esc(s.title)}</a>`).join("")}
    ${closure ? `<a href="#closure">闭环检查</a>` : ""}
  </nav>`;

  const sectionsHtml = sections
    .map(
      (s) => `<section class="sec" id="${esc(s.id)}">
        <div class="sec-hd">
          <h2>${esc(s.title)}</h2>
          ${s.tag ? `<span class="pill ${semClass(s.tagSem)}">${esc(s.tag)}</span>` : ""}
        </div>
        ${(s.blocks || []).map(renderBlock).join("")}
      </section>`,
    )
    .join("");

  const closureHtml = closure
    ? `<section class="closure" id="closure">
        <h3 style="margin:0 0 10px;font-size:15px">交付闭环核验</h3>
        ${
          closure.checks?.length
            ? renderBlock({ type: "checklist", items: closure.checks as Array<Record<string, unknown>> })
            : ""
        }
        ${
          closure.meta?.length
            ? `<div class="cl-meta">${closure.meta
                .map((m) => `<span><strong>${esc(m.k)}：</strong>${esc(m.v)}</span>`)
                .join("")}</div>`
            : ""
        }
        <div class="cl-ft">
          <span>${esc(closure.footer || "Generated locally by HANDY Studio")}</span>
          <span>${esc(closure.sig || "")}</span>
        </div>
      </section>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(meta.title)} · ${esc(meta.brand || "HANDY")}</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <header class="topbar">
    <span class="brand-dot" aria-hidden="true"></span>
    <strong>${esc(meta.brand || "HANDY Reports")}</strong>
    <div class="crumbs">
      ${(meta.crumbs || []).map((c) => `<span>/</span><span>${esc(c)}</span>`).join("")}
    </div>
    <span class="sp"></span>
    <a class="btn-top" href="./report-hub.html">全部报告</a>
    <button type="button" class="btn-top" id="themeToggle">深浅切换</button>
  </header>
  <div class="shell">
    ${tocHtml}
    <main>
      <section class="hero">
        <div class="hero-grid">
          <div>
            <span class="pill ${semClass(meta.kind === "CR" ? "warn" : meta.kind === "BUG" ? "bad" : "info")} mono">${esc(meta.code)}</span>
            <h1>${esc(meta.title)}</h1>
            ${meta.sub ? `<p class="sub">${esc(meta.sub)}</p>` : ""}
            ${chipsHtml ? `<div class="chips">${chipsHtml}</div>` : ""}
          </div>
          ${sideHtml}
        </div>
        ${factsHtml}
      </section>
      ${verdictHtml}
      ${sectionsHtml}
      ${closureHtml}
    </main>
  </div>
  <script>
    (function(){${THEME_TOGGLE_SCRIPT}
    })();
  </script>
</body>
</html>
`;
}

export function updateBuiltinReportHub(
  docsDir: string,
  entry: Omit<ReportIndexEntry, "updatedAt">,
): string {
  fs.mkdirSync(docsDir, { recursive: true });
  const indexPath = path.join(docsDir, ".handy-reports-index.json");
  let list: ReportIndexEntry[] = [];
  if (fs.existsSync(indexPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
      if (Array.isArray(parsed)) list = parsed as ReportIndexEntry[];
    } catch {
      list = [];
    }
  }
  const nextEntry: ReportIndexEntry = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };
  list = [nextEntry, ...list.filter((r) => r.code !== entry.code)].slice(0, 200);
  fs.writeFileSync(indexPath, JSON.stringify(list, null, 2) + "\n", "utf8");

  const hubPath = path.join(docsDir, "report-hub.html");
  const cardsHtml = list
    .map(
      (r) => `<a class="hub-card" data-kind="${esc(r.kind)}" data-q="${esc(`${r.code} ${r.title} ${r.sub}`.toLowerCase())}" href="./${esc(r.htmlFile)}">
        <div class="hc-top">
          <span class="pill ${semClass(r.kind === "CR" ? "warn" : r.kind === "BUG" ? "bad" : "info")} mono">${esc(r.kind)}</span>
          <span class="hc-date">${esc(r.date)}</span>
        </div>
        <h3>${esc(r.title)}</h3>
        <p>${esc(r.sub || r.code)}</p>
      </a>`,
    )
    .join("");

  const hubHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>HANDY · 离线交付报告中心</title>
  <style>${SHARED_CSS}
    .hub-wrap{max-width:1080px;margin:0 auto;padding:28px 24px 64px}
    .hub-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:18px 0 22px}
    .hub-search{flex:1;min-width:220px;padding:9px 13px;border-radius:10px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-size:13.5px}
    .hub-tab{border:1px solid var(--line);background:var(--surface);color:var(--muted);border-radius:99px;padding:6px 13px;font-size:12.5px;cursor:pointer}
    .hub-tab.on{background:var(--brand);border-color:var(--brand);color:#fff;font-weight:600}
    .hub-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
    .hub-card{display:block;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 18px;color:var(--ink);transition:border-color .15s,transform .15s}
    .hub-card:hover{border-color:var(--brand);text-decoration:none;transform:translateY(-1px)}
    .hc-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
    .hc-date{font-size:12px;color:var(--muted);font-family:var(--mono)}
    .hub-card h3{margin:0 0 6px;font-size:15.5px;line-height:1.4}
    .hub-card p{margin:0;font-size:12.5px;color:var(--muted)}
  </style>
</head>
<body>
  <header class="topbar">
    <span class="brand-dot" aria-hidden="true"></span>
    <strong>HANDY Report Hub</strong>
    <span class="sp"></span>
    <a class="btn-top" href="/">返回工作台</a>
    <button type="button" class="btn-top" id="themeToggle">深浅切换</button>
  </header>
  <main class="hub-wrap">
    <h1 style="margin:0 0 4px;font-size:24px">离线交付报告中心</h1>
    <p style="margin:0;color:var(--muted);font-size:14px">零外部依赖的本地静态报告归档（实现方案 PLAN · 代码评审 CR · 独立 QA · 交付总览）</p>
    <div class="hub-bar">
      <input class="hub-search" id="hubSearch" placeholder="按任务编号或标题筛选报告..." />
      <button type="button" class="hub-tab on" data-k="ALL">全部 (${list.length})</button>
      <button type="button" class="hub-tab" data-k="PLAN">PLAN</button>
      <button type="button" class="hub-tab" data-k="CR">CR</button>
      <button type="button" class="hub-tab" data-k="BUG">BUG</button>
    </div>
    <div class="hub-grid" id="hubGrid">${cardsHtml}</div>
  </main>
  <script>
    (function(){${THEME_TOGGLE_SCRIPT}
      var kind = "ALL";
      var inp = document.getElementById("hubSearch");
      var cards = Array.from(document.querySelectorAll(".hub-card"));
      function apply(){
        var q = (inp.value || "").trim().toLowerCase();
        cards.forEach(function(c){
          var okKind = kind === "ALL" || c.dataset.kind === kind;
          var okQ = !q || (c.dataset.q || "").includes(q);
          c.style.display = okKind && okQ ? "" : "none";
        });
      }
      inp.addEventListener("input", apply);
      document.querySelectorAll(".hub-tab").forEach(function(b){
        b.addEventListener("click", function(){
          document.querySelectorAll(".hub-tab").forEach(function(x){ x.classList.remove("on"); });
          b.classList.add("on");
          kind = b.dataset.k;
          apply();
        });
      });
    })();
  </script>
</body>
</html>
`;
  fs.writeFileSync(hubPath, hubHtml, "utf8");
  return hubPath;
}
