// 预览生成：把插件真实跑一遍（happy-dom）拿到它注入的样式和 DOM，再拼上 DSH
// 的真实主题 token 与代码块规则，导出静态页面交给 headless Chrome 截图。
//
// mermaid 图不能在本进程里画（happy-dom 没有排版能力），所以先用 Chrome 跑一趟
// 独立小页面把 SVG 渲出来，再静态内联进预览页——预览页里因此没有任何异步脚本，
// 截图时机不会再出岔子。
//
// 示例内容一律用中性模板（语义视图一览、公开的语法片段），不含任何真实
// 项目信息，所以生成的图可以直接进仓库。
//
//   npm run preview   →  preview.html
import { execFileSync } from "node:child_process";
import { CHROME } from "./chrome.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { CB, MD, TB, shellCss, themeCss } from "./dsh-styles.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Window } from "happy-dom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const DEBOUNCE_MS = 160;

/** 预览页里的小标题。 */
function caption(text) {
  return `<div class="_md-plus-cap">${text}</div>`;
}

// ── 1. 让插件在模拟 DOM 里真跑一遍，拿到 CSS 与普通代码块的 DOM ────────
const window = new Window({ url: "http://127.0.0.1:43120/" });
window.document.documentElement.lang = "zh-CN";
globalThis.window = window;
globalThis.document = window.document;
globalThis.MutationObserver = window.MutationObserver;

await import("../lib/highlight-runtime.js");

let registered = null;
window.__ModuleLoader__ = { load: (entry) => { registered = entry; } };
await import("../lib/client.js");
const plugin = registered.factory(() => {
  throw new Error("client bundle 不该 require 任何模块");
});

function block(label, code, bodyHtml) {
  return (
    `<div class="${CB.get("block")} md-code-block">` +
    `<div class="${CB.get("bannerWrap")}"><div class="${TB.get("header")}" data-code-block-banner>` +
    `<div class="${TB.get("heading")}"><span class="${TB.get("language")}">${label}</span></div>` +
    `<div class="${TB.get("actions")}">` +
    `<button type="button" class="${CB.get("copyButton")}">复制</button>` +
    "</div></div></div>" +
    `<div class="${CB.get("content")}" data-code-block-content>` +
    (bodyHtml ?? `<pre class="${CB.get("plain")}"><code>${code}</code></pre>`) +
    "</div></div>"
  );
}

// 插件元数据、GDScript 和目录结构
const JSON_CODE = [
  "{",
  '  "name": "dsh-md-plus",',
  `  "version": "${PKG.version}",`,
  '  "engines": { "node": ">=22.19.0" }',
  "}",
].join("\n");

const GDSCRIPT_CODE = [
  "extends Node",
  "",
  "func _ready():",
  '    print("Markdown")',
].join("\n");

const TREE_CODE = [
  "dsh-md-plus/",
  "├─ README.md       安装与使用指南",
  "├─ CHANGELOG.md    更新日志",
  "└─ LICENSE         许可证",
].join("\n");

// DSH 自己会高亮的 json：用同一套 css-variables 主题预生成，效果等价
const { createHighlighterCore, createCssVariablesTheme } = await import("shiki/core");
const { createJavaScriptRegexEngine } = await import("shiki/engine/javascript");
const theme = createCssVariablesTheme({ name: "css-variables", variablePrefix: "--shiki-", fontStyle: true });
const highlighter = await createHighlighterCore({
  themes: [theme],
  langs: [(await import("@shikijs/langs/json")).default].flat(),
  engine: createJavaScriptRegexEngine({ forgiving: true }),
});
const jsonHtml = highlighter.codeToHtml(JSON_CODE, { lang: "json", theme });

// 语义视图样例：只在需要单独检查语义视图时打开，默认不影响 README 预览图
const SEMANTIC_SAMPLES =
  process.env.SEMANTIC_PREVIEW === "1"
    ? [
        [
          "json",
          JSON.stringify(
            {
              name: "dsh-md-plus",
              version: PKG.version,
              features: ["json", "csv", "log", "diff"],
              nested: { enabled: true, count: 3 },
            },
            null,
            2,
          ),
        ],
        [
          "csv",
          [
            "name,language,stars",
            "dsh-md-plus,JavaScript,128",
            "mermaid,TypeScript,72000",
            "shiki,TypeScript,11000",
          ].join("\n"),
        ],
        [
          "log",
          [
            "2026-11-08 10:00:00 INFO  服务启动",
            "2026-11-08 10:00:01 WARN  缓存命中率偏低",
            "2026-11-08 10:00:02 ERROR 请求处理失败",
          ].join("\n"),
        ],
        [
          "diff",
          [
            "@@ -1,4 +1,4 @@",
            " const title = \"dsh-md-plus\";",
            "-const version = \"0.6.2\";",
            `+const version = "${PKG.version}";`,
            " export default { title, version };",
          ].join("\n"),
        ],
      ]
    : [];

const SEMANTIC_HTML = SEMANTIC_SAMPLES.length
  ? `<div id="semantic-preview">` +
    caption("语义视图：JSON 折叠树、CSV 表格、日志级别着色与 diff 单栏 / 并排") +
    SEMANTIC_SAMPLES.map(([lang, code]) => block(lang, code)).join("") +
    "</div>"
  : "";

const TABLE_HEAD = ["代码块语言", "语义视图", "常用操作"];
const TABLE_ROWS = [
  ["json", "树形结构", "展开或折叠对象和数组"],
  ["csv", "表格", "按列查看逗号分隔的数据"],
  ["tsv", "表格", "按列查看制表符分隔的数据"],
  ["log", "日志", "按级别筛选记录"],
  ["diff / patch", "差异对比", "切换单栏或并排视图"],
];

const tableHtml =
  `<div class="${MD.get("tableScroll")} md-table-wide"><table>` +
  "<thead><tr>" +
  TABLE_HEAD.map((cell) => `<th>${cell}</th>`).join("") +
  "</tr></thead><tbody>" +
  TABLE_ROWS.map(
    (row) => "<tr>" + row.map((cell) => `<td>${cell}</td>`).join("") + "</tr>",
  ).join("") +
  "</tbody></table></div>";

document.body.innerHTML =
  `<div class="${MD.get("markdown")}">` +
  caption("JSON 由 DSH 高亮，可在源码和可折叠的树形视图之间切换。") +
  block("JSON", "", `<div>${jsonHtml}</div>`) +
  caption("GDScript 由插件补充高亮。代码块顶部可切换换行、下载文件或复制源码。") +
  block("gdscript", GDSCRIPT_CODE) +
  caption("未标注语言的代码块按纯文本显示。") +
  block("代码块", TREE_CODE) +
  caption("表格可冻结行列，右上角可选择复制为 CSV、TSV、Markdown 或富文本。") +
  tableHtml +
  SEMANTIC_HTML +
  "</div>";

plugin.apply({ effect: (fn) => fn() });
await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 400));

if (SEMANTIC_SAMPLES.length > 0) {
  for (const toggle of document.querySelectorAll("#semantic-preview .md-plus-semantic-toggle")) {
    toggle.dispatchEvent(new window.Event("click"));
  }
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS));
}

const pluginCss = document.querySelector("style[data-md-plus-style]").textContent;
const codeBlocksHtml = document.body.innerHTML;

// ── 2. 借 Chrome 把 mermaid 真渲出来（这一步绕不开浏览器排版）────────
// 两块图：LR 是长扁的长链（用来验最低高度）；TD 用来跟参考图对样式。
const MMD_CARDS = [
  {
    id: "preview-mmd-lr",
    source: [
      "flowchart LR",
      "A[编写 Mermaid 图源] --> B[渲染图形] --> C[全屏查看] --> D[下载 SVG 或 PNG]",
    ].join("\n"),
  },
  {
    id: "preview-mmd-td",
    source: [
      "flowchart TD",
      "A[界面处理输入超时] --> B[系统确认应用无响应]",
      "B --> C[开始采集卡顿现场]",
      "C --> D[应用收到提前通知]",
      "D --> E[安排稍后重新启动]",
      "E --> F[立即结束当前进程]",
      "F --> G[调试连接断开]",
      "F --> H[卡顿现场采集中断]",
    ].join("\n"),
  },
];

/** 渲染工作页：把每张图的 SVG 以 base64 写进 out-N，方便从 dump 里抠。 */
function workPage(cards) {
  const calls = cards
    .map(
      ({ source }, index) => `  api.render("work-${index}", ${JSON.stringify(source)}, false)
    .then(function (svg) { document.getElementById("out-${index}").textContent = encode(svg); })
    .catch(function (e) { document.getElementById("out-${index}").textContent = "ERR:" + (e && e.message); });`,
    )
    .join("\n");
  return `<!doctype html><meta charset="utf-8"><body>
${cards.map((_, index) => `<div id="out-${index}"></div>`).join("\n")}
<script src="${pathToFileURL(join(ROOT, "lib/mermaid-runtime.js")).href}"></script>
<script>
function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
var api = window.__DSH_MD_PLUS_MMD__;
if (api === undefined) { document.body.insertAdjacentText("beforeend", "运行时未加载"); }
else {
${calls}
}
</script></body>`;
}

function renderViaChrome(cards) {
  const work = join(ROOT, "_mmd-work.html");
  writeFileSync(work, workPage(cards));
  const dom = execFileSync(
    CHROME,
    [
      "--headless",
      "--disable-gpu",
      "--allow-file-access-from-files",
      "--virtual-time-budget=30000",
      "--dump-dom",
      pathToFileURL(work).href,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return cards.map((_, index) => {
    const found = new RegExp(`<div id="out-${index}">([A-Za-z0-9+/=]*)</div>`).exec(dom);
    const value = found?.[1] ?? "";
    if (value === "" || value.startsWith("ERR")) {
      throw new Error(`mermaid 第 ${index} 张图没渲出来：${value || "空"}`);
    }
    return Buffer.from(value, "base64").toString("utf8");
  });
}

const svgs = renderViaChrome(MMD_CARDS);

// ── 3. 拼静态预览页 ──────────────────────────────────────────────────
function mermaidCard({ id }, svg) {
  return (
    `<div class="${CB.get("block")} md-code-block" data-md-plus-mmd="diagram" data-md-plus-zoom="min">` +
    `<div class="${CB.get("bannerWrap")}"><div class="${TB.get("header")}" data-code-block-banner>` +
    `<div class="${TB.get("heading")}"><span class="${TB.get("language")}">代码块</span></div>` +
    `<div class="${TB.get("actions")}">` +
    '<button type="button" class="md-plus-btn md-plus-zoom-out" title="缩小"></button>' +
    '<button type="button" class="md-plus-btn md-plus-zoom-in" title="放大"></button>' +
    '<button type="button" class="md-plus-btn md-plus-toggle" title="关闭图形"></button>' +
    '<button type="button" class="md-plus-btn md-plus-expand" title="全屏查看"></button>' +
    `<button type="button" class="${CB.get("copyButton")}">复制</button>` +
    "</div></div></div>" +
    `<div class="${CB.get("content")}" data-code-block-content>` +
    `<div class="md-plus-mmd" id="${id}">` +
    '<div class="md-plus-mmd-viewport"><div class="md-plus-mmd-stage">' +
    svg +
    "</div></div></div>" +
    `<pre class="${CB.get("plain")}"><code></code></pre>` +
    "</div></div>"
  );
}

writeFileSync(
  join(ROOT, "preview.html"),
  `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>dsh-md-plus preview</title>
<style>
/* 主题 token（从 dsh-client-ui-theme 抠出来的真实值） */
${themeCss}
/* DSH 代码块与 Markdown 样式 */
${shellCss}
/* 页面外壳，模拟聊天区 */
body{--ds-font-family-code:"SF Mono","JetBrains Mono","Fira Code",Consolas,Menlo,monospace;
  margin:0;padding:28px 32px;background:var(--dsw-alias-bg-base);
  font:var(--dsw-font-markdown-base);color:var(--dsw-alias-label-primary)}
.wrap{max-width:760px;margin:0 auto}
h2{font:var(--dsw-font-markdown-h2);margin:0 0 4px}
.sub{font:var(--dsw-font-markdown-small);color:var(--dsw-alias-label-secondary);margin:0 0 4px}
._md-plus-cap{font:var(--dsw-font-markdown-small);color:var(--dsw-alias-label-secondary);margin:24px 0 8px}
/* ↓↓↓ 插件注入的样式 ↓↓↓ */
${pluginCss}
</style>
<div class="wrap">
<h2>dsh-md-plus 显示效果预览</h2>
<p class="sub">代码高亮 · 语义视图 · 表格复制 · Mermaid 图形</p>
${codeBlocksHtml}
${caption("Mermaid 默认自动渲染，也可改为手动渲染。全屏查看时可缩放和导出 SVG / PNG。")}
${MMD_CARDS.map((card, index) => mermaidCard(card, svgs[index])).join("\n")}
</div>
`,
);
console.log(`dsh-md-plus: wrote preview.html（含 ${svgs.length} 张真渲出来的 mermaid 图 + 1 张表格）`);
