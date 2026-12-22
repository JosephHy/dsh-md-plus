// dsh-md-plus 客户端行为测试：用 happy-dom 搭出 DSH 真实的 code-block DOM，
// 跑一遍浏览器半，断言「不认识的语言被补上高亮、DSH 自己管的语言不碰」。
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { buildConfig } from "../src/mermaid-theme.js";

const DEBOUNCE_MS = 160;
const RUNTIME_URL = "/dsh-md-plus/highlight-runtime.js";

/**
 * 元素不能直接交给 assert。断言失败时 Node 会为了打印差异遍历整棵 DOM，
 * 实测一瞬间提交几十 GB（报 Array buffer allocation failed，但内存已提交）——
 * 而且它是堆外分配，--max-old-space-size 拦不住。
 * 这里把元素化成只含标签名的短字符串，断言该过还过、该挂还挂。
 */
const tagOf = (node) => (node === null || node === undefined ? "null" : `<${node.tagName.toLowerCase()}>`);

/** DSH CodeBlock 的 DOM 形状（见 dsh-client-ui-primitives 的 CodeBlock.js）。 */
function codeBlockHtml(lang, code) {
  return (
    '<div class="_block_x md-code-block">' +
    '<div class="_bannerWrap_x"><div class="_banner_x" data-code-block-banner>' +
    `<div class="_infostring_x">${lang}</div>` +
    '<div class="_action_x"><button type="button">复制</button></div>' +
    "</div></div>" +
    '<div class="_content_x" data-code-block-content>' +
    `<pre class="_plain_x"><code>${code}</code></pre>` +
    "</div></div>"
  );
}

/**
 * DSH CodeBlock 在聊天区的真实形状：头部是 CodeToolbar（`toolbarLabels` 那支），
 * 语言标签走 `supportsHighlighting(lang) ? lang : labels.codeLabel`。
 * 所以 DSH 不认识的语言（mermaid 等）标签是占位文案，读不到围栏语言。
 */
function toolbarBlockHtml(label, code) {
  return (
    '<div class="_block_x md-code-block _card_x">' +
    '<div class="_bannerWrap_x"><div class="_banner_x" data-code-block-banner>' +
    `<div class="_heading_x"><span class="_language_x">${label}</span></div>` +
    '<div class="_actions_x">' +
    '<button type="button" aria-label="自动换行">换行</button>' +
    '<button type="button">复制</button>' +
    "</div></div></div>" +
    '<div class="_content_x" data-code-block-content>' +
    `<pre class="_plain_x"><code>${code}</code></pre>` +
    "</div></div>"
  );
}

let window;
let document;
let api;


/** 假的 mermaid 运行时：只替换渲染器这一个边界，客户端半的逻辑仍然全走真的。 */
const mermaidStub = {
  calls: [],
  async render(id, code, dark, theme) {
    this.calls.push({ id, code, dark, theme });
    if (code.includes("BOOM")) throw new Error("Parse error on line 2");
    return `<svg data-stub="1" data-id="${id}" viewBox="0 0 320 200" width="100%"></svg>`;
  },
};

/** 真实的补高亮运行时对象；卸载回调会清掉这个全局，重装时要能放回去。 */
let hlRuntime;

before(async () => {
  window = new Window({ url: "http://127.0.0.1:43120/" });
  document = window.document;
  document.documentElement.lang = "zh-CN";
  globalThis.window = window;
  globalThis.document = document;
  globalThis.MutationObserver = window.MutationObserver;

  // 真实的构建产物：装上去就等于页面已经加载过运行时
  await import("../lib/highlight-runtime.js");
  hlRuntime = window.__DSH_MD_PLUS_HL__;
  // mermaid 渲染真的跑起来要浏览器排版能力（getBBox 等），happy-dom 撑不住。
  // 这里只替换「渲染器」这一个边界，客户端半的识别/插入/切换/回退逻辑仍然全走真的。
  window.__DSH_MD_PLUS_MMD__ = mermaidStub;

  let registered = null;
  window.__ModuleLoader__ = {
    load(entry) {
      registered = entry;
    },
  };
  await import("../lib/client.js");
  assert.equal(registered?.id, "dsh-md-plus", "客户端半要以 dsh-md-plus 注册");
  api = registered.factory((name) => {
    throw new Error(`client bundle 不该 require 任何模块，却 require 了 ${name}`);
  });
});

/** 装一次插件，返回 ctx。 */
function mount(settings) {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  document.body.innerHTML = "";
  // 卸载回调会清掉运行时全局；重装时把桩放回去（真机上这一步等于重新下载运行时）
  window.__DSH_MD_PLUS_HL__ ??= hlRuntime;
  window.__DSH_MD_PLUS_MMD__ ??= mermaidStub;
  window.localStorage.clear();
  if (settings) window.localStorage.setItem("dsh-md-plus-settings", JSON.stringify(settings));
  api.apply(ctx);
  return ctx;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 80));

test("给 DSH 不认识的语言补上高亮", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml(
    "gdscript",
    "# 各组件订阅的数据键\nvar _textDataKeys := []",
  );
  await settle();

  const block = document.querySelector(".md-code-block");
  const host = block.querySelector(".md-plus-hl");
  assert.ok(host, "应该插入了高亮宿主");

  const pre = host.querySelector("pre");
  assert.ok(pre.classList.contains("shiki"), "输出应是 shiki 的 pre");
  assert.ok(pre.classList.contains("md-plus-pre"));
  assert.match(pre.outerHTML, /--shiki-token-comment/, "注释要走 DSH 的 shiki 变量");
  assert.equal(block.getAttribute("data-md-plus"), "done");
  assert.equal(block.hasAttribute("data-md-plus-key"), false, "源码不该复制进 DOM 属性");
});

test("占位标签下从 React fiber 取真实语言并补高亮", async () => {
  mount();
  document.body.innerHTML = toolbarBlockHtml("代码块", "func _ready() {}");
  const block = document.querySelector(".md-code-block");
  Object.defineProperty(block, "__reactFiber$test", {
    value: { return: { memoizedProps: { lang: "gdscript" } } },
    configurable: true,
  });
  await settle();

  assert.ok(block.querySelector(".md-plus-hl"), "应按 fiber 里的 gdscript 补上高亮");
  assert.equal(block.querySelector("._language_x").textContent, "gdscript", "头部要显示真实语言");
});

test("DSH 0.3.0 的 Wt4wBW_language 类名也能改写为真实语言", async () => {
  mount();
  document.body.innerHTML = toolbarBlockHtml("代码块", "func _ready() {}").replace("_language_x", "Wt4wBW_language");
  const block = document.querySelector(".md-code-block");
  Object.defineProperty(block, "__reactFiber$test", {
    value: { return: { memoizedProps: { lang: "gdscript" } } },
    configurable: true,
  });
  await settle();

  assert.ok(block.querySelector(".md-plus-hl"), "应按 fiber 里的 gdscript 补上高亮");
  assert.equal(block.querySelector(".Wt4wBW_language").textContent, "gdscript", "头部要显示真实语言");
});

for (const label of ["代码块", "Code block", "コードブロック", "Bloque de código", "Bloc de code", "Codeblock", "Блок кода", "Bloco de código"]) {
  test(`DSH 本地化占位「${label}」按围栏语言分流，无 fiber 时只嗅探图表`, async () => {
    mount();
    const diagram = "flowchart LR\nA --> B";
    const cases = [
      ["mermaid", diagram],
      ["gdscript", "func _ready():\n    pass"],
      ["tsv", "name\tcount\napple\t2"],
      ["custom", diagram],
      [null, diagram],
      [null, "graph = nx.Graph()"],
    ];
    document.body.innerHTML = toolbarBlockHtml(label, "").replace("_language_x", "Wt4wBW_language").repeat(cases.length);
    const blocks = [...document.querySelectorAll(".md-code-block")];
    cases.forEach(([lang, code], i) => {
      blocks[i].querySelector("code").textContent = code;
      if (lang !== null) blocks[i].__reactFiber$test = { return: { memoizedProps: { lang } } };
    });
    await settle();

    const [mermaid, gdscript, tsv, custom, inferred, plain] = blocks;
    assert.ok(mermaid.querySelector(".md-plus-mmd svg"));
    assert.ok(gdscript.querySelector(".md-plus-hl .md-plus-pre"));
    assert.ok(tsv.querySelector(".md-plus-semantic-toggle"));
    assert.ok(inferred.querySelector(".md-plus-mmd svg"));
    assert.equal(custom.hasAttribute("data-md-plus-mmd"), false);
    assert.equal(plain.hasAttribute("data-md-plus-mmd"), false);
    blocks.forEach((block, i) => {
      assert.equal(block.querySelector(".Wt4wBW_language").textContent, cases[i][0] ?? label);
      assert.equal(block.querySelector("pre").textContent, cases[i][1]);
    });
  });
}

test("原 <pre> 留在原位，DSH 的复制按钮仍读到纯文本", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("gdscript", "func _ready() {}");
  await settle();

  const block = document.querySelector(".md-code-block");
  const first = block.querySelector("pre");
  assert.equal(first.classList.contains("md-plus-pre"), false, "第一个 pre 必须还是原始节点");
  assert.equal(first.textContent, "func _ready() {}", "复制拿到的应是源码原文");
});

test("DSH 自己高亮的语言不碰", async () => {
  // dart / scala / vue 这些是 DSH 后来加进语言表的，插件这边漏一个就会同一份代码画两遍
  for (const lang of ["python", "dart", "scala", "vue", "powershell", "csv", "graphql"]) {
    mount();
    document.body.innerHTML = codeBlockHtml(lang, "int a = 1;");
    await settle();
    assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null", `${lang} 不该补高亮`);
    assert.equal(document.querySelector(".md-code-block").getAttribute("data-md-plus"), null);
  }
});

test("DSH 懒加载语法到位后接管，撤回我们插的副本", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("gdscript", "func _ready() {}");
  await settle();
  const content = document.querySelector("[data-code-block-content]");
  assert.ok(content.querySelector(".md-plus-hl"), "先由插件补色");

  // 语法 import 完成：React 把它那个 plain <pre> 整个换成高亮 <div>
  const replacement = document.createElement("div");
  replacement.innerHTML =
    '<pre class="shiki css-variables"><code>func _ready() {}</code></pre>';
  content.querySelector("pre:not(.md-plus-pre)").replaceWith(replacement);
  await settle();

  const block = document.querySelector(".md-code-block");
  assert.equal(content.querySelectorAll("pre").length, 1, "不能留下两份代码");
  assert.equal(tagOf(content.querySelector(".md-plus-hl")), "null", "副本要撤回");
  assert.equal(block.getAttribute("data-md-plus"), null);
});

test("已被 DSH 上色的块不重复处理", async () => {
  mount();
  document.body.innerHTML =
    '<div class="md-code-block"><div data-code-block-banner><div>rust</div></div>' +
    '<div data-code-block-content><div><pre class="shiki css-variables"><code>fn main() {}</code></pre></div></div></div>';
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null");
});

test("mermaid 块画成图形，并且不重复上色", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null", "不该再当普通代码高亮");
  assert.ok(document.querySelector(".md-plus-mmd svg[data-stub]"), "应该渲染出图形");
  assert.equal(document.querySelector(".md-code-block").getAttribute("data-md-plus-mmd"), "diagram");
});

test("graph 写法也能画（dsh-mermaid 漏掉的就是这个）", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml(
    "mermaid",
    "graph LR\nA[我] -->|调用| B[系统]",
  );
  await settle();
  assert.ok(document.querySelector(".md-plus-mmd svg[data-stub]"), "graph 开头的图必须能画");
  assert.match(window.__DSH_MD_PLUS_MMD__.calls.at(-1).code, /^graph LR/);
});

test("mmd / mermaidjs 别名同样处理", async () => {
  for (const lang of ["mmd", "mermaidjs"]) {
    mount();
    document.body.innerHTML = codeBlockHtml(lang, "flowchart TD\n X --> Y");
    await settle();
    assert.ok(document.querySelector(".md-plus-mmd svg"), `${lang} 应该被渲染`);
  }
});

// ── 头部语言标签被宿主换成占位文案（CodeToolbar）时的识别回归 ──────────
// 真机上 DSH 不认识的语言标签显示占位文案，读不到围栏语言；
// 这两条就是拦住「mermaid 不渲染」和「普通代码被误判成图」的用例。

test("占位文案下，mermaid 仍按正文认出来并出图", async () => {
  mount();
  window.__DSH_MD_PLUS_MMD__.calls.length = 0;
  document.body.innerHTML = toolbarBlockHtml("代码块", "flowchart LR\n A --> B");
  await settle();

  const block = document.querySelector(".md-code-block");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 1, "占位标签下也要送去渲染");
  assert.ok(document.querySelector(".md-plus-mmd svg[data-stub]"), "应该渲染出图形");
  assert.equal(block.getAttribute("data-md-plus-mmd"), "diagram");
});

test("正文嗅探会跳过 %% 指令行与 --- frontmatter 块", async () => {
  mount();
  window.__DSH_MD_PLUS_MMD__.calls.length = 0;
  document.body.innerHTML = toolbarBlockHtml(
    "代码块",
    [
      "%%{init: {theme: 'neutral'}}%%",
      "---",
      "config:",
      "  layout: elk",
      "---",
      "erDiagram",
      "  A ||--o{ B : has",
    ].join("\n"),
  );
  await settle();

  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 1, "剥掉指令与 frontmatter 后仍要认出 erDiagram");
  assert.equal(document.querySelector(".md-code-block").getAttribute("data-md-plus-mmd"), "diagram");
});

test("占位文案不会被当成图：普通代码留在代码形态", async () => {
  mount();
  window.__DSH_MD_PLUS_MMD__.calls.length = 0;
  document.body.innerHTML = toolbarBlockHtml("代码块", "void main() {}");
  await settle();

  const block = document.querySelector(".md-code-block");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 0, "普通代码不该被送去画图");
  assert.equal(block.hasAttribute("data-md-plus-mmd"), false, "不该标成图块");
  assert.equal(tagOf(block.querySelector(".md-plus-tool")), "null", "DSH 已有原生换行按钮时不应再加一颗");
  assert.equal(block.querySelectorAll("[data-code-block-banner] button").length, 3, "保留原生换行与复制，并补下载");
  const src = block.querySelector("[data-code-block-content] pre");
  assert.equal(src.textContent, "void main() {}", "源码原样留着，复制仍拿到原文");
});

test("普通代码里的 graph = / pie = / timeline = 不会被当成 mermaid", async () => {
  for (const source of [
    "graph = nx.Graph()\nprint(graph)",
    "graph.add_edge('A', 'B')",
    "graph := nx.Graph()",
    "pie = 3.14",
    "timeline = []",
  ]) {
    mount();
    window.__DSH_MD_PLUS_MMD__.calls.length = 0;
    document.body.innerHTML = toolbarBlockHtml("代码块", source);
    await settle();

    const block = document.querySelector(".md-code-block");
    assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 0, `${source} 不该被送去画图`);
    assert.equal(block.hasAttribute("data-md-plus-mmd"), false, `${source} 不该标成图块`);
    assert.equal(block.querySelectorAll("[data-code-block-banner] button").length, 3, "保留原生按钮并补下载");
  }
});

test("标签本身是 mermaid 系时照旧按标签认（mmd / mermaidjs / menu 里的 mmd）", async () => {
  for (const lang of ["mermaid", "mmd", "mermaidjs"]) {
    mount();
    window.__DSH_MD_PLUS_MMD__.calls.length = 0;
    document.body.innerHTML = toolbarBlockHtml(lang, "graph LR\n  A[入口] --> B[出口]");
    await settle();
    assert.equal(
      window.__DSH_MD_PLUS_MMD__.calls.length,
      1,
      `${lang} 标签下应该渲染`,
    );
  }
});

// ── mermaid 12.x 新增的两个图种：占位标签下也要能认出来 ────────────────

test("12.x 新图种 usecase-beta / agentflow-beta 在占位标签下也认", async () => {
  for (const [keyword, source] of [
    [
      "usecase-beta",
      'usecase-beta\ndirection LR\nactor Customer("用户")\nCheckout("下单")\nCustomer --> Checkout',
    ],
    ["agentflow-beta", "agentflow-beta\n  A --> B"],
  ]) {
    mount();
    window.__DSH_MD_PLUS_MMD__.calls.length = 0;
    document.body.innerHTML = toolbarBlockHtml("代码块", source);
    await settle();

    assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 1, `${keyword} 应该送去渲染`);
    assert.equal(
      document.querySelector(".md-code-block").getAttribute("data-md-plus-mmd"),
      "diagram",
      `${keyword} 要标成图块`,
    );
  }
});

test("mermaid 12.1 新图种在占位标签下也能识别", async () => {
  for (const keyword of [
    "radar-beta",
    "treemap-beta",
    "venn-beta",
    "ishikawa-beta",
    "wardley-beta",
    "cynefin-beta",
    "treeView-beta",
    "flowchart-elk LR",
  ]) {
    mount();
    window.__DSH_MD_PLUS_MMD__.calls.length = 0;
    document.body.innerHTML = toolbarBlockHtml("代码块", `${keyword}\n  A --> B`);
    await settle();

    assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, 1, `${keyword} 应该送去渲染`);
    assert.equal(
      document.querySelector(".md-code-block").getAttribute("data-md-plus-mmd"),
      "diagram",
      `${keyword} 要标成图块`,
    );
  }
});

test("渲染器吐出错误卡片时，回退源码 + 一行原因（不把卡片当图）", async () => {
  mount();
  // mermaid 画不出来时返回的就是这张卡片，客户端不能把它当图插进卡片里
  const original = window.__DSH_MD_PLUS_MMD__.render;
  window.__DSH_MD_PLUS_MMD__.render = async () =>
    '<svg aria-roledescription="error"><text>Syntax error in text</text></svg>';
  try {
    document.body.innerHTML = codeBlockHtml("mermaid", "flowchart TD\n A -->");
    await settle();

    const block = document.querySelector(".md-code-block");
    const note = document.querySelector(".md-plus-mmd-error");
    assert.equal(tagOf(document.querySelector(".md-plus-mmd svg[aria-roledescription='error']")), "null",
      "错误卡片不该被当成图",
    );
    assert.equal(block.getAttribute("data-md-plus-mmd"), "failed", "要标成失败态");
    assert.ok(note, "要挂一行失败原因");
    assert.match(note.textContent, /^mermaid 渲染失败：/);
  } finally {
    window.__DSH_MD_PLUS_MMD__.render = original;
  }
});

test("mermaid 块的头部是图形/代码切换，不是不换行", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const block = document.querySelector(".md-code-block");
  assert.ok(block.querySelector(".md-plus-toggle"), "要有图形/代码切换按钮");
  assert.equal(tagOf(block.querySelector(".md-plus-tool")), "null", "不该出现不换行按钮");
});

// ── 缩放 / 拖拽 ───────────────────────────────────────────────────────

function mermaidBlock() {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  return settle().then(() => document.querySelector(".md-code-block"));
}

const stageTransform = (block) => block.querySelector(".md-plus-mmd-stage").style.transform;

test("图形被包进 viewport / stage 两层", async () => {
  const block = await mermaidBlock();
  const viewport = block.querySelector(".md-plus-mmd-viewport");
  assert.ok(viewport, "要有裁剪用的 viewport");
  assert.ok(viewport.querySelector(".md-plus-mmd-stage svg"), "stage 里才是 svg");
});

test("头部七颗按钮：缩小 / 放大 / 切换 / 全屏 / 配色 / 复制图源 / 复制", async () => {
  const block = await mermaidBlock();
  const buttons = [...block.querySelectorAll("[data-code-block-banner] button")];
  assert.deepEqual(
    buttons.map((b) => b.classList.contains("md-plus-btn")),
    [true, true, true, true, true, true, false],
    "最后那颗是 DSH 原生的复制按钮",
  );
  assert.deepEqual(
    buttons.slice(0, 6).map((b) => [...b.classList].filter((c) => c !== "md-plus-btn")),
    [
      ["md-plus-zoom-out"],
      ["md-plus-zoom-in"],
      ["md-plus-toggle"],
      ["md-plus-expand"],
      ["md-plus-theme"],
      ["md-plus-copy-source"],
    ],
  );
});

test("点放大 / 缩小改变 scale", async () => {
  const block = await mermaidBlock();
  assert.match(stageTransform(block), /scale\(1\)$/);
  assert.equal(block.getAttribute("data-md-plus-zoom"), "min", "刚渲染完是最小档");

  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));
  assert.match(stageTransform(block), /scale\(1\.25\)$/);
  assert.equal(block.getAttribute("data-md-plus-zoom"), "mid");

  block.querySelector(".md-plus-zoom-out").dispatchEvent(new window.Event("click"));
  assert.match(stageTransform(block), /scale\(1\)$/);
  assert.equal(block.getAttribute("data-md-plus-zoom"), "min");
});

test("全屏查看复制当前图，按 Esc 关闭", async () => {
  const block = await mermaidBlock();
  block.querySelector(".md-plus-expand").dispatchEvent(new window.Event("click"));

  const modal = document.querySelector(".md-plus-mmd-modal");
  assert.ok(modal, "点全屏应该挂出覆盖层");
  const clone = modal.querySelector(".md-plus-mmd-modal-stage svg");
  assert.ok(clone, "覆盖层里要有图的副本");
  assert.equal(clone.getAttribute("width"), "320", "副本按 viewBox 恢复原始宽度");
  assert.equal(clone.getAttribute("height"), "200", "副本按 viewBox 恢复原始高度");
  assert.equal(modal.querySelector(".md-plus-expand"), null, "覆盖层里不该再套一个全屏按钮");
  assert.deepEqual(
    [...modal.querySelectorAll(".md-plus-mmd-modal-actions button")].slice(0, 3).map((b) => b.textContent),
    ["适应整图", "下载 SVG", "下载 PNG"],
    "工具栏要提供两种导出",
  );

  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(tagOf(document.querySelector(".md-plus-mmd-modal")), "null", "Esc 要关闭覆盖层");
});

test("Mermaid 配色按钮循环并重画", async () => {
  const block = await mermaidBlock();
  block.querySelector(".md-plus-theme").dispatchEvent(new window.Event("click"));
  await settle();

  assert.equal(window.localStorage.getItem("dsh-md-plus-mermaid-theme"), "neutral");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.at(-1).theme, "neutral", "重画时要传入选中的配色");
});

test("宿主按钮已有 SVG 图标时不再叠加复制图标", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /button:last-child:not\(:has\(svg\)\)::before/, "只给旧版没有 SVG 的复制按钮补图标");
  assert.match(css, /\.md-plus-btn::before\{content:'';width:15px/, "插件按钮保留自己的图标底座");
  assert.doesNotMatch(css, /\[data-code-block-banner\] button::before/, "不能对所有原生按钮硬加复制图标");
});

test("长代码块超过阈值时出现展开按钮", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("bash", "echo hello\n".repeat(80));
  const content = document.querySelector("[data-code-block-content]");
  Object.defineProperty(content, "scrollHeight", { value: 900, configurable: true });
  await settle();

  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  const toggle = content.querySelector(".md-plus-fold-toggle");
  assert.ok(toggle, "折叠后要有展开按钮");
  toggle.dispatchEvent(new window.Event("click"));
  assert.equal(content.getAttribute("data-md-plus-fold"), "off");
  assert.equal(toggle.textContent, "收起");
});

test("长表格超过阈值时出现展开按钮", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><div id="long-table"><table><tbody><tr><td>x</td></tr></tbody></table></div></div>';
  const table = document.querySelector("#long-table");
  Object.defineProperty(table, "scrollHeight", { value: 900, configurable: true });
  Object.defineProperty(table, "clientWidth", { value: 600, configurable: true });
  Object.defineProperty(table, "clientHeight", { value: 505, configurable: true });
  Object.defineProperty(table, "scrollLeft", { value: 0, writable: true, configurable: true });
  Object.defineProperty(table, "scrollTop", { value: 0, writable: true, configurable: true });
  await settle();

  assert.equal(table.getAttribute("data-md-plus-fold"), "on");
  const toggle = table.querySelector(".md-plus-fold-toggle");
  assert.ok(toggle, "折叠后要有展开按钮");
  assert.equal(toggle.style.left, "300px", "折叠按钮初始应位于可视区域中间");
  assert.equal(toggle.style.marginTop, "493px", "折叠态要靠 margin-top 从 sticky 的顶部约束顶回表尾");
  table.scrollLeft = 200;
  table.dispatchEvent(new window.Event("scroll"));
  assert.equal(toggle.style.left, "300px", "横向滚动后 left 不随 scrollLeft 变，按钮钉在可视区中心");

  table.scrollTop = 180;
  toggle.dispatchEvent(new window.Event("click"));
  assert.equal(table.scrollTop, 0, "展开 / 收起切换后应回到表格顶部，按钮不会离开可视区域");
  assert.equal(toggle.style.marginTop, "", "展开后要清掉折叠态的 margin-top");
});

test("表格展开后的收起按钮横向钉在可视区中间", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><div id="wide-table"><table><tbody><tr><td>x</td></tr></tbody></table></div></div>';
  const table = document.querySelector("#wide-table");
  Object.defineProperty(table, "scrollHeight", { value: 900, configurable: true });
  Object.defineProperty(table, "clientWidth", { value: 600, configurable: true });
  Object.defineProperty(table, "scrollLeft", { value: 0, writable: true, configurable: true });
  Object.defineProperty(table, "scrollTop", { value: 0, writable: true, configurable: true });
  await settle();

  const toggle = table.querySelector(".md-plus-fold-toggle");
  toggle.dispatchEvent(new window.Event("click"));
  assert.equal(table.getAttribute("data-md-plus-fold"), "off");
  assert.equal(toggle.style.left, "", "展开态不能留折叠态的内联 left，否则会顶掉 sticky 的居中");

  const css = stylesheet();
  assert.match(
    css,
    /div:has\(> table\) \.md-plus-fold-toggle\{position:sticky;left:50%;transform:translateX\(-50%\)\}/,
    "折叠态和展开态的折叠按钮都用 sticky 钉在可视区中间",
  );
});

test("缩到最小后再点缩小不越界", async () => {
  const block = await mermaidBlock();
  block.querySelector(".md-plus-zoom-out").dispatchEvent(new window.Event("click"));
  assert.match(stageTransform(block), /scale\(1\)$/, "不该被缩到 1 倍以下");
});

test("滚轮上下缩放流程图", async () => {
  const block = await mermaidBlock();
  const viewport = block.querySelector(".md-plus-mmd-viewport");
  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));

  viewport.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true }));
  assert.match(stageTransform(block), /scale\(1\.5625\)$/, "放大后往上滚继续放大");

  viewport.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true }));
  assert.match(stageTransform(block), /scale\(1\.25\)$/, "放大后往下滚缩小");
});

test("1 倍时普通滚轮不拦截页面滚动", async () => {
  const block = await mermaidBlock();
  const viewport = block.querySelector(".md-plus-mmd-viewport");
  const event = new window.WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true });
  viewport.dispatchEvent(event);

  assert.equal(event.defaultPrevented, false, "普通滚轮要留给页面");
  assert.match(stageTransform(block), /scale\(1\)$/, "没按 Ctrl 不该缩放");
});

test("双击回到 100%", async () => {
  const block = await mermaidBlock();
  const viewport = block.querySelector(".md-plus-mmd-viewport");
  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));
  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));
  assert.match(stageTransform(block), /scale\(1\.5625\)$/);

  viewport.dispatchEvent(new window.Event("dblclick"));
  assert.match(stageTransform(block), /scale\(1\)$/);
});

test("1 倍时不接管拖拽，放大后才接管", async () => {
  const block = await mermaidBlock();
  const viewport = block.querySelector(".md-plus-mmd-viewport");
  const down = () =>
    viewport.dispatchEvent(
      new window.PointerEvent("pointerdown", { button: 0, pointerId: 1, bubbles: true }),
    );

  down();
  assert.equal(viewport.hasAttribute("data-dragging"), false, "1 倍时拖拽会挡掉选字，不该接管");

  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));
  down();
  assert.equal(viewport.getAttribute("data-dragging"), "on", "放大后应该能拖");

  viewport.dispatchEvent(new window.PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
  assert.equal(viewport.hasAttribute("data-dragging"), false, "松手要还回去");
});

test("图重画后缩放归位", async () => {
  const block = await mermaidBlock();
  block.querySelector(".md-plus-zoom-in").dispatchEvent(new window.Event("click"));
  assert.match(stageTransform(block), /scale\(1\.25\)$/);

  document.body.setAttribute("data-ds-dark-theme", "");
  await settle();
  assert.match(stageTransform(block), /scale\(1\)$/, "重画后要回到 100%");
  document.body.removeAttribute("data-ds-dark-theme");
});

test("普通代码块没有缩放按钮", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-zoom-in")), "null");
  assert.equal(tagOf(document.querySelector(".md-plus-zoom-out")), "null");
});

test("图形有最低高度，长扁图放大后不是一条缝", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /--md-plus-mmd-min-height:200px/, "最低高度要可调");
  assert.match(
    css,
    /\.md-plus-mmd-stage\{[^}]*justify-content:center[^}]*min-height:var\(--md-plus-mmd-min-height\)[^}]*\}/,
    "stage 要兜住最低高度并让图垂直居中",
  );
});

// ── 表格 ──────────────────────────────────────────────────────────────

test("表格样式：灰底表头、整张外框、只有横线", async () => {
  mount();
  await settle();
  const css = stylesheet();

  // 抓手是结构选择器，同时覆盖 DSH 0.2 的 _markdown_<hash> 与 0.3 的 <hash>_markdown 类名
  assert.match(
    css,
    /:is\(\[class\*="_markdown_"\], \[class\*="_markdown"\]\[class\*="markdown"\]\):not\(svg\) div:has\(> table\)/,
    "要用结构选择器定位表格",
  );
  // 参考图取样值
  assert.match(css, /--md-plus-tbl-head:#f7f7f7/, "表头底 #f7f7f7");
  assert.match(css, /--md-plus-tbl-line:#ebebeb/, "分隔线 #ebebeb");
  assert.match(css, /--md-plus-tbl-head-fg:#181818/, "表头字 #181818");
  assert.match(css, /> table\{border:1px solid var\(--md-plus-tbl-line\)/, "整张表一个 1px 外框");
  assert.match(css, /> table th\{background:var\(--md-plus-tbl-head\)[^}]*font-weight:600/, "表头要灰底加粗");
});

test("表格只有外圈四角收圆，表头下沿保持直角", async () => {
  mount();
  await settle();
  const css = stylesheet();

  // collapse 模式下 Chrome 会忽略单元格圆角，表头灰底会在四角戳出直角
  assert.match(css, /border-collapse:separate;border-spacing:0/, "必须用 separate 才能收圆角");
  assert.match(css, /--md-plus-tbl-radius:8px/, "外圆角");
  assert.match(css, /--md-plus-tbl-radius-inner:7px/, "内圆角比外圆角少 1px，让开边框");
  assert.match(css, /thead tr:first-child > :first-child\{border-top-left-radius/, "表头左上角");
  assert.match(css, /thead tr:first-child > :last-child\{border-top-right-radius/, "表头右上角");
  assert.match(css, /tbody tr:last-child > :first-child\{border-bottom-left-radius/, "末行左下角");
  assert.match(css, /tbody tr:last-child > :last-child\{border-bottom-right-radius/, "末行右下角");
  // 表头行同时也是 thead 的 last-child：选择器不写明 tbody 就会被一起收成圆角
  assert.doesNotMatch(css, /thead[^{}]*border-bottom-(left|right)-radius/, "表头下沿不许收圆角");
  assert.doesNotMatch(css, /tbody[^{}]*border-top-(left|right)-radius/, "数据区上沿不许收圆角");
});

test("表格把 DSH 清零的首末列内边距还回去", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /> table th:first-child,.*> table td:first-child\{padding-left:16px/, "首列左边距");
  assert.match(css, /> table th:last-child,.*> table td:last-child\{padding-right:16px/, "末列右边距");
  assert.match(css, /> table tr:last-child td\{border-bottom:0\}/, "末行下边线交给外框，避免双线");
  assert.match(
    css,
    /> table > caption\.md-plus-table-tools\{[^}]*position:sticky;right:0;width:0/,
    "复制按钮的 caption 要固定在表格可视区域右上角",
  );
  assert.match(
    css,
    /caption\.md-plus-table-tools > span\{[^}]*position:absolute;right:0/,
    "复制按钮组要绝对定位在 caption 右上角",
  );
});

test("表格有深色主题的一套值", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(
    css,
    /body\[data-ds-dark-theme\] :is\(\[class\*="_markdown_"\], \[class\*="_markdown"\]\[class\*="markdown"\]\):not\(svg\) div:has\(> table\)\{[^}]*--md-plus-tbl-head:#1f1f1f/,
    "深色下要换一套配色",
  );
});

test("表格作用域限定在 markdown 正文里，不碰设置页的表格", async () => {
  mount();
  await settle();
  const css = stylesheet();
  // 每条表格规则都必须带 markdown 作用域前缀
  const tableRules = css.split("\n").filter((line) => line.includes("div:has(> table)"));
  assert.ok(tableRules.length >= 6, `应该有若干条表格规则，实际 ${tableRules.length}`);
  const scope = ':is([class*="_markdown_"], [class*="_markdown"][class*="markdown"]):not(svg)';
  for (const rule of tableRules) {
    assert.ok(
      rule.startsWith(scope) || rule.startsWith(`body[data-ds-dark-theme] ${scope}`),
      `表格规则必须带 markdown 作用域：${rule}`,
    );
  }
});

test("DSH 0.3.0 的 _<hash>_markdown 类名仍是 markdown 作用域", async () => {
  mount();
  document.body.innerHTML = '<div class="_51vswG_markdown"><p>正文</p></div>';
  await settle();
  assert.ok(document.querySelector(".md-plus-settings-btn"), "纯文字 Markdown 页面也要有设置入口");
});

test("DSH 0.3.0 的 _<hash>_markdown 类名下表格仍会增强", async () => {
  mount();
  document.body.innerHTML = tableHtml("hash-table").replace('_markdown_x', '_51vswG_markdown');
  await settle();
  assert.equal(document.querySelector("#hash-table").getAttribute("data-md-plus-table"), "1");
  assert.ok(document.querySelector("#hash-table > table > .md-plus-table-tools"), "表格要有复制工具");
});

test("DSH 0.3.0 哈希以字母开头时 markdown 作用域仍生效", async () => {
  mount();
  document.body.innerHTML = tableHtml("letter-table").replace('_markdown_x', 'Ab12Cd_markdown');
  await settle();
  assert.ok(document.querySelector(".md-plus-settings-btn"), "设置入口要认得字母开头的哈希");
  assert.equal(document.querySelector("#letter-table").getAttribute("data-md-plus-table"), "1");
  assert.ok(document.querySelector("#letter-table > table > .md-plus-table-tools"), "表格要有复制工具");
});

test("文件类型图标的 markdown 类名不算 markdown 正文", async () => {
  mount();
  document.body.innerHTML = '<svg class="Cgj4ya_icon Cgj4ya_markdown"></svg>';
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-settings-btn")), "null");
});

test("DSH 0.3.0 的 diff 围栏保留宿主 pre 内边距", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /\.md-code-block\[class\*="_diffFence"\] pre\{padding:8px 0 16px\}/);
});

test("DSH 0.3.0 头部语言名继承标题颜色", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /\.md-code-block \[data-code-block-banner\] \[class\*="_language"\]\{color:inherit\}/);
});

test("DSH 0.3.0 语言标签只认 _language，不被其他含 language 的类名干扰", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_block_x md-code-block _card_x">' +
    '<div class="_bannerWrap_x"><div class="Wt4wBW_header" data-code-block-banner>' +
    '<div class="Wt4wBW_heading">' +
    '<span class="language-switcher">菜单</span>' +
    '<span class="Wt4wBW_language">代码块</span>' +
    "</div>" +
    '<div class="Wt4wBW_actions">' +
    '<button type="button" aria-label="关闭自动换行" aria-pressed="true"><svg></svg></button>' +
    '<button type="button" aria-label="复制"><svg></svg></button>' +
    "</div></div></div>" +
    '<div class="G28eoW_content" data-code-block-content>' +
    '<pre class="G28eoW_plain"><code>func _ready() {}</code></pre>' +
    "</div></div>";
  const block = document.querySelector(".md-code-block");
  Object.defineProperty(block, "__reactFiber$test", {
    value: { return: { memoizedProps: { lang: "gdscript" } } },
    configurable: true,
  });
  await settle();

  assert.equal(block.querySelector(".Wt4wBW_language").textContent, "gdscript", "要改写真正的语言标签");
  assert.equal(block.querySelector(".language-switcher").textContent, "菜单", "无关节点不能动");
  assert.equal(block.querySelectorAll("[data-code-block-banner] button").length, 3, "原生换行与复制之外只补下载");
});

test("关闭图形后移除 SVG 和缩放状态，再次渲染生成新图", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const block = document.querySelector(".md-code-block");
  const toggle = block.querySelector(".md-plus-toggle");
  const original = block.querySelector(".md-plus-mmd svg");
  assert.equal(toggle.title, "关闭图形");
  block.querySelector(".md-plus-zoom-in").click();
  toggle.dispatchEvent(new window.Event("click"));
  assert.equal(block.getAttribute("data-md-plus-mmd"), "code");
  assert.equal(block.hasAttribute("data-md-plus-zoom"), false);
  assert.equal(tagOf(block.querySelector(".md-plus-mmd")), "null", "关闭图形后要移除 SVG 容器");
  const render = block.querySelector(".md-plus-render");
  assert.ok(render, "关闭图形后要出现重新渲染按钮");
  render.dispatchEvent(new window.Event("click"));
  await settle();
  assert.equal(block.getAttribute("data-md-plus-mmd"), "diagram");
  assert.ok(block.querySelector(".md-plus-mmd svg"), "重新渲染后要恢复图形");
  assert.equal(original.isConnected, false);
});

test("自动渲染且默认查看代码时，一次点击即可显示已生成的图", async () => {
  mount({ diagramView: "code" });
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const block = document.querySelector(".md-code-block");
  const svg = block.querySelector(".md-plus-mmd svg");
  assert.ok(svg);
  assert.equal(block.getAttribute("data-md-plus-mmd"), "code");
  block.querySelector(".md-plus-toggle").click();
  assert.equal(block.getAttribute("data-md-plus-mmd"), "diagram");
  assert.equal(svg.isConnected, true);
  assert.equal(block.querySelector(".md-plus-toggle").title, "关闭图形");
});

test("切换配色重画期间关闭图形，迟到的渲染结果不会恢复 SVG", async () => {
  const block = await mermaidBlock();
  const original = mermaidStub.render;
  const pending = Promise.withResolvers();
  let calls = 0;
  mermaidStub.render = () => {
    calls++;
    return pending.promise;
  };
  try {
    block.querySelector(".md-plus-theme").click();
    await settle();
    assert.equal(calls, 1);
    block.querySelector(".md-plus-toggle").click();
    pending.resolve("<svg></svg>");
    await settle();
    assert.equal(tagOf(block.querySelector(".md-plus-mmd")), "null");
    assert.ok(block.querySelector(".md-plus-render"));
  } finally {
    mermaidStub.render = original;
  }
});

test("渲染失败退回源码并挂出原因", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n BOOM");
  await settle();
  const block = document.querySelector(".md-code-block");
  assert.equal(block.getAttribute("data-md-plus-mmd"), "failed");
  assert.equal(tagOf(block.querySelector(".md-plus-mmd")), "null", "失败的图不该留在页面上");
  const note = block.querySelector(".md-plus-mmd-error");
  assert.ok(note, "要挂一行失败原因");
  assert.match(note.textContent, /Parse error on line 2/);

  const retry = block.querySelector(".md-plus-retry");
  assert.ok(retry, "失败后要能给一颗重试按钮");
  assert.equal(tagOf(block.querySelector(".md-plus-zoom-in")), "null", "失败后不该再显示缩放按钮");
  const before = window.__DSH_MD_PLUS_MMD__.calls.length;
  retry.dispatchEvent(new window.Event("click"));
  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before + 1, "点重试要重新渲染");
});

test("同内容不重复渲染，换主题才重画", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const before = window.__DSH_MD_PLUS_MMD__.calls.length;

  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before, "内容没变就不该重画");

  document.body.setAttribute("data-ds-dark-theme", "");
  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before + 1, "切主题要重画");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.at(-1).dark, true, "重画要知道现在是深色");
  document.body.removeAttribute("data-ds-dark-theme");
});

test("关闭图形后切主题不重画，点击按钮可以重新渲染", async () => {
  const block = await mermaidBlock();
  block.querySelector(".md-plus-toggle").dispatchEvent(new window.Event("click"));
  assert.equal(block.getAttribute("data-md-plus-mmd"), "code");
  assert.equal(tagOf(block.querySelector(".md-plus-mmd")), "null");
  const before = window.__DSH_MD_PLUS_MMD__.calls.length;

  document.body.setAttribute("data-ds-dark-theme", "");
  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before, "关闭图形后切主题不应重新渲染");

  block.querySelector(".md-plus-render").dispatchEvent(new window.Event("click"));
  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before + 1, "点击渲染按钮要重新渲染");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.at(-1).dark, true);
  assert.ok(block.querySelector(".md-plus-mmd svg"), "切回图形要有图");
  document.body.removeAttribute("data-ds-dark-theme");
});

function setDiagramRenderMode(mode) {
  document.querySelector(".md-plus-settings-btn").click();
  const modal = document.querySelector(".md-plus-settings-modal");
  const select = modal.querySelector('select[aria-label="Mermaid 渲染方式"]');
  select.value = mode;
  select.dispatchEvent(new window.Event("change"));
  assert.equal(modal.querySelector('option[value="diagram"]').parentElement.disabled, mode === "manual");
  modal.querySelector(".md-plus-settings-modal-primary").click();
}

test("手动渲染模式只保留源码，点击按钮后生成图形", async () => {
  mount();
  window.__DSH_MD_PLUS_MMD__.calls.length = 0;
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const before = window.__DSH_MD_PLUS_MMD__.calls.length;
  const block = document.querySelector(".md-code-block");

  setDiagramRenderMode("manual");
  await settle();

  assert.equal(JSON.parse(window.localStorage.getItem("dsh-md-plus-settings")).diagramRenderMode, "manual");
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before, "切到手动模式不应继续渲染历史图");
  assert.equal(tagOf(block.querySelector(".md-plus-mmd")), "null", "手动模式应移除已有图形");
  assert.equal(block.getAttribute("data-md-plus-mmd"), "code");
  assert.ok(block.querySelector(".md-plus-render"), "手动模式要显示渲染按钮");

  block.querySelector(".md-plus-render").dispatchEvent(new window.Event("click"));
  await settle();
  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before + 1, "点击按钮后才渲染图形");
  assert.ok(block.querySelector(".md-plus-mmd svg"), "手动渲染后要出现图形");
  block.querySelector(".md-plus-toggle").click();
  setDiagramRenderMode("auto");
  await settle();
  assert.ok(block.querySelector(".md-plus-mmd svg"), "改回自动渲染时处理当前页面");
});

test("记住手动模式，长源码点击渲染后不裁剪图形，重复点击只画一次", async () => {
  mount({ diagramRenderMode: "manual", diagramView: "code" });
  mermaidStub.calls.length = 0;
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B") +
    toolbarBlockHtml("代码块", "flowchart TD\n C --> D");
  const content = document.querySelector("[data-code-block-content]");
  Object.defineProperty(content, "scrollHeight", { value: 900, configurable: true });
  await settle();
  assert.equal(mermaidStub.calls.length, 0);
  assert.equal(document.querySelectorAll(".md-plus-render").length, 2);
  assert.equal(document.querySelectorAll(".md-plus-copy-source").length, 0, "源码使用宿主的复制按钮");
  assert.equal(document.querySelector("[data-code-block-banner] button:last-child").textContent, "复制");
  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  const render = document.querySelector(".md-plus-render");
  render.click();
  render.click();
  await settle();
  assert.equal(mermaidStub.calls.length, 1);
  assert.equal(document.querySelectorAll(".md-plus-mmd svg").length, 1);
  assert.equal(document.querySelectorAll(".md-plus-copy-source").length, 1, "图形工具栏保留复制图源");
  assert.equal(content.parentElement.getAttribute("data-md-plus-mmd"), "diagram");
  assert.equal(content.hasAttribute("data-md-plus-fold"), false);
});

test("手动渲染失败后能重试，修改源码也不会自行渲染", async () => {
  mount({ diagramRenderMode: "manual" });
  mermaidStub.calls.length = 0;
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n BOOM");
  await settle();
  document.querySelector(".md-plus-render").click();
  await settle();
  assert.ok(document.querySelector(".md-plus-mmd-error"));
  document.querySelector("code").textContent = "flowchart LR\n A --> B";
  await settle();
  assert.equal(mermaidStub.calls.length, 1);
  document.querySelector(".md-plus-retry").click();
  await settle();
  assert.equal(mermaidStub.calls.length, 2);
  assert.ok(document.querySelector(".md-plus-mmd svg"));
  assert.equal(tagOf(document.querySelector(".md-plus-mmd-error")), "null");
});

test("卸载时把图形和失败提示一起摘掉", async () => {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  window.localStorage.clear();
  document.body.innerHTML = "";
  api.apply(ctx);
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  assert.equal(document.querySelectorAll(".md-plus-mmd").length, 1);

  effects[0]();
  assert.equal(document.querySelectorAll(".md-plus-mmd").length, 0, "卸载要摘掉图形");
});

test("卸载时清掉高亮副本和 data-md-plus 属性", async () => {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  window.__DSH_MD_PLUS_HL__ ??= hlRuntime;
  window.__DSH_MD_PLUS_MMD__ ??= mermaidStub;
  document.body.innerHTML = "";
  api.apply(ctx);
  document.body.innerHTML = codeBlockHtml("gdscript", "func _ready() {}");
  await settle();
  const block = document.querySelector(".md-code-block");
  assert.equal(document.querySelectorAll(".md-plus-hl").length, 1);

  effects[0]();
  assert.equal(document.querySelectorAll(".md-plus-hl").length, 0, "高亮宿主必须摘掉");
  assert.equal(block.querySelectorAll("pre").length, 1, "不能留下两份代码");
  assert.equal(block.hasAttribute("data-md-plus"), false, "done 标记要清掉");
  assert.equal(block.hasAttribute("data-md-plus-key"), false, "key 缓存要清掉");
});

test("卸载时取消待执行的 debounce 扫描，不复活插件节点", async () => {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  window.__DSH_MD_PLUS_HL__ ??= hlRuntime;
  window.__DSH_MD_PLUS_MMD__ ??= mermaidStub;
  document.body.innerHTML = "";
  api.apply(ctx);
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");

  effects[0]();
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 240));

  assert.equal(document.querySelectorAll(".md-plus-tool").length, 0, "卸载后不应再插入不换行按钮");
  assert.equal(document.querySelectorAll(".md-plus-settings-btn").length, 0, "卸载后不应再插入设置入口");
});

test("流式输出期间不动手，定稿后补上", async () => {
  mount();
  document.body.innerHTML =
    '<div data-streaming="true">' + codeBlockHtml("gdscript", "var a = [") + "</div>";
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null", "流式中不该插入");
  assert.equal(document.querySelectorAll(".md-plus-tool").length, 0, "流式中也不该插按钮");

  // 流式结束：DSH 会摘掉 data-streaming
  document.querySelector("[data-streaming]").removeAttribute("data-streaming");
  await settle();
  assert.ok(document.querySelector(".md-plus-hl"), "定稿后应该补上高亮");
  assert.ok(document.querySelector(".md-plus-tool"), "定稿后按钮也要补上");
});

test("源码变了会重新上色", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("gdscript", "var a = 1");
  await settle();
  const before = document.querySelector(".md-plus-hl");

  document.querySelector(".md-code-block code").textContent = "var a = 2";
  await settle();

  const blocks = document.querySelectorAll(".md-plus-hl");
  assert.equal(blocks.length, 1, "旧宿主要被换掉而不是堆积");
  assert.ok(blocks[0] !== before, "旧宿主要被换掉而不是堆积");
  assert.match(blocks[0].textContent, /a = 2/);
});

test("插自己的节点不会自激成死循环", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("gdscript", "var a = 1");
  await settle();
  await settle();
  assert.equal(document.querySelectorAll(".md-plus-hl").length, 1);
});

test("未知语言安静跳过", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("notalanguage", "???");
  await settle();
  assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null");
});

test("别名语言用目标语法高亮：hbs / jade / tscn / tres", async () => {
  const cases = [
    ["hbs", "handlebars", "{{#each items}}<li>{{this.name}}</li>{{/each}}"],
    ["jade", "pug", "doctype html\nul\n  li Item"],
    ["tscn", "gdresource", 'gd_resource type="Resource" format=3'],
    ["tres", "gdresource", 'gd_resource type="Resource" format=3'],
  ];
  for (const [lang, target, code] of cases) {
    const actual = await hlRuntime.highlight(code, lang);
    const expected = await hlRuntime.highlight(code, target);
    assert.ok(actual, `${lang} 应该有高亮结果`);
    assert.ok(expected, `${target} 应该有高亮结果`);
    assert.equal(actual, expected, `${lang} 应使用 ${target} 语法`);
  }
});

test("卸载后不留下样式与观察者", async () => {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  document.body.innerHTML = "";
  api.apply(ctx);
  assert.ok(document.querySelector("style[data-md-plus-style]"), "应注入样式");

  effects[0]();
  assert.equal(tagOf(document.querySelector("style[data-md-plus-style]")), "null", "卸载要摘掉样式");
});

// ── 样式层 ────────────────────────────────────────────────────────────

function stylesheet() {
  return document.querySelector("style[data-md-plus-style]").textContent;
}

test("样式表针对所有代码块，不只是补高亮的那些", async () => {
  mount();
  await settle();
  const css = stylesheet();

  assert.match(css, /\.md-code-block \[data-code-block-banner\]\{padding:8px 16px 0/, "头部自身不留下方内边距");
  assert.match(css, /:empty::after\{content:'Plain text'\}/, "没语言要有占位名，否则左边一片空白");
  assert.match(
    css,
    /\.md-code-block pre\{padding:6px 16px 16px;font-size:var\(--md-plus-code-font-size,var\(--dsh-code-font-size,11px\)\)\}/,
    "首行代码上方补 6px，别贴着头部；未设字号时回退宿主的代码字号",
  );
  assert.match(
    css,
    /\.md-code-block pre\{line-height:var\(--md-plus-code-line-height,calc\(19px \+ var\(--dsh-code-font-delta,0px\)\)\)\}/,
    "未设字号时行高跟随宿主代码字号的增量",
  );
  assert.match(css, /\{background:transparent\}/, "要去掉 bannerWrap 的白色色带");
  assert.match(css, /md-plus-icon-copy/, "复制按钮要换成图标");
});

test("代码内容有真实盒模型，表格有纵向滚动上限", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /\.md-code-block > \[data-code-block-content\]\{display:block\}/, "代码内容要能被量高和裁剪");
  assert.match(css, /div:has\(> table\)\{[^}]*max-height:min\(70vh,720px\);overflow-y:auto/, "长表要有纵向滚动容器");
});

test("表格和折叠内容不建立吞滚轮的滚动容器", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.doesNotMatch(
    css,
    /div:has\(> table\)\{[^}]*overscroll-behavior[^;]*contain/,
    "表格容器不能阻止滚轮链，否则短表也会吞掉页面滚轮",
  );
  assert.match(
    css,
    /div:has\(> table\)\{[^}]*overscroll-behavior:auto/,
    "要盖掉宿主的 overscroll-behavior-x:contain",
  );
  assert.match(
    css,
    /\.md-plus-fold\[data-md-plus-fold="on"\]\{[^}]*overflow:clip/,
    "折叠裁剪要用 overflow:clip，hidden 会变成隐形滚动容器",
  );
  assert.match(
    css,
    /div:has\(> table\)\.md-plus-fold\[data-md-plus-fold="on"\]\{min-height:48px;max-height:var\(--md-plus-fold-max-height\);overflow-x:auto;overflow-y:clip\}/,
    "折叠宽表要使用设置的高度，同时保留横向滚动、纵向用 clip 避免吞滚轮",
  );
  assert.match(
    css,
    /div:has\(> table\)\.md-plus-fold\[data-md-plus-fold="off"\]\{max-height:max\(min\(70vh,720px\),var\(--md-plus-fold-max-height,0px\)\)\}/,
    "展开态高度不能低于折叠阈值，否则短视口下点击展开反而缩小",
  );
  assert.match(
    css,
    /div:has\(> table\)\.md-table-wide\{[^}]*padding-bottom:0/,
    "宽表底部留白要固定为 0，不能随 hover 变化导致上下跳动",
  );
  assert.doesNotMatch(
    css,
    /\.md-table-wide:hover\{padding-bottom/,
    "不要在 hover 时改宽表 padding，否则鼠标移入移出会上下跳",
  );
  assert.match(
    css,
    /div:has\(> table\)\.md-table-wide:hover[^{]*\{[^}]*overflow-x:auto/,
    "宿主 hover 时会把宽表 overflow-x 切成 scroll，凭空多出横向滚动条，必须用同状态选择器保持 auto",
  );
  assert.match(
    css,
    /\.md-plus-fold-toggle\{[^}]*white-space:nowrap/,
    "折叠按钮不能换行，避免横向滚动时按钮自身变形",
  );
  assert.match(
    css,
    /\.md-plus-fold\[data-md-plus-fold="on"\] \.md-plus-fold-toggle\{[^}]*bottom:12px/,
    "折叠按钮要留出阴影空间，避免贴底被裁切",
  );
});

test("图标是自包含的 data URI，不依赖外部资源", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /url\("data:image\/svg\+xml,/, "图标要内联");
  assert.equal(/url\(["']?https?:/.test(css), false, "不该有外链");
});

test("每个代码块都拿到「不换行」和「下载」按钮，且在复制按钮前面", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();

  const action = document.querySelector("[data-code-block-banner] > :last-child");
  const buttons = [...action.querySelectorAll("button")];
  assert.equal(buttons.length, 3, "应该有「不换行」+「下载」+「复制」三个按钮");
  assert.ok(buttons[0].classList.contains("md-plus-tool"), "换行按钮要排在前面");
  assert.ok(buttons[1].classList.contains("md-plus-download"), "下载按钮排在复制前面");
  assert.equal(buttons[2].textContent, "复制", "原复制按钮要留在最后");
});

test("DSH 自己高亮的语言也有同样的头部样式", async () => {
  mount();
  document.body.innerHTML =
    '<div class="md-code-block"><div data-code-block-banner><div>rust</div>' +
    '<div><button type="button">复制</button></div></div>' +
    '<div data-code-block-content><div><pre class="shiki css-variables"><code>fn main() {}</code></pre></div></div></div>';
  await settle();

  assert.ok(document.querySelector(".md-plus-tool"), "不补高亮也要装饰头部");
  assert.equal(tagOf(document.querySelector(".md-plus-hl")), "null", "但不该重复上色");
});

test("点「不换行」按钮能切换状态", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();

  const block = document.querySelector(".md-code-block");
  const tool = block.querySelector(".md-plus-tool");
  assert.equal(block.hasAttribute("data-md-plus-wrap"), false);

  tool.dispatchEvent(new window.Event("click"));
  assert.equal(block.getAttribute("data-md-plus-wrap"), "on");

  tool.dispatchEvent(new window.Event("click"));
  assert.equal(block.hasAttribute("data-md-plus-wrap"), false);
});

test("插按钮不会自激重扫", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  await settle();
  assert.equal(document.querySelectorAll(".md-plus-tool").length, 1);
});

test("卸载时连按钮一起摘掉", async () => {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  document.body.innerHTML = "";
  api.apply(ctx);
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  assert.equal(document.querySelectorAll(".md-plus-tool").length, 1);

  effects[0]();
  assert.equal(document.querySelectorAll(".md-plus-tool").length, 0, "卸载要摘掉注入的按钮");
});

// ── 表格增强、图片放大、设置面板与国际化 ─────────────────────────────

function tableHtml(id = "copy-table") {
  return (
    `<div class="_markdown_x"><div id="${id}"><table>` +
    "<thead><tr><th>名称</th><th>数量</th></tr></thead>" +
    "<tbody><tr><td>苹果</td><td>2</td></tr><tr><td>香蕉, 大</td><td>3</td></tr></tbody>" +
    "</table></div></div>"
  );
}

function stubClipboard() {
  const copied = [];
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text) => copied.push(text) },
  });
  return copied;
}

test("会话代码块按实测高度占位，内容或宽度改变后重新测量，移除和卸载时释放", async (t) => {
  const original = window.ResizeObserver;
  const watched = new Map();
  window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(el) { watched.set(el, this); }
    unobserve(el) { watched.delete(el); }
    disconnect() {
      for (const [el, owner] of watched) if (owner === this) watched.delete(el);
    }
  };
  t.after(() => { window.ResizeObserver = original; });
  const resize = (target, width, height) => {
    const owner = watched.get(target);
    assert.ok(owner);
    owner.callback([{ target, contentRect: { width, height } }], owner);
  };
  const height = (el) => el.style.getPropertyValue("--md-plus-block-height");
  const effects = [];
  document.body.innerHTML = "";
  window.localStorage.clear();
  api.apply({ effect: (fn) => effects.push(fn()) });
  document.body.innerHTML = codeBlockHtml("js", "outside") +
    '<section data-conversation-scroll>' + codeBlockHtml("js", "first") +
    codeBlockHtml("js", "second") + '<div data-streaming>' + codeBlockHtml("js", "stream") + "</div></section>";
  const [outside, first, second, stream] = document.querySelectorAll(".md-code-block");
  Object.defineProperty(second.querySelector("[data-code-block-content]"), "scrollHeight", { value: 950 });
  await settle();
  assert.equal(watched.has(outside), false);
  assert.equal(watched.has(stream), false);
  resize(first, 600, 0);
  assert.equal(first.classList.contains("md-plus-sized"), false);
  resize(first, 600, 112.5);
  resize(second, 600, 514);
  assert.equal(height(first), "112.5px");
  assert.equal(first.classList.contains("md-plus-sized"), false, "测量回调内不能切换布局");
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  assert.equal(first.classList.contains("md-plus-sized"), true);
  assert.equal(second.classList.contains("md-plus-sized"), true);
  assert.match(stylesheet(), /\[data-conversation-scroll\] \.md-plus-sized[^{]*\{content-visibility:auto;contain-intrinsic-block-size:var\(--md-plus-block-height\)/);

  first.querySelector("code").textContent = "short";
  await settle();
  assert.equal(height(first), "");
  assert.equal(height(second), "514px");
  resize(first, 600, 76);
  stream.parentElement.removeAttribute("data-streaming");
  await settle();
  resize(stream, 600, 84);
  assert.equal(height(stream), "84px");
  const content = first.querySelector("[data-code-block-content]");
  let codeHeight = 650;
  Object.defineProperty(content, "scrollHeight", { get: () => codeHeight });
  resize(first, 320, 76);
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  assert.equal(height(first), "");
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  resize(first, 320, 514);
  assert.equal(height(first), "514px");
  codeHeight = 60;
  resize(first, 600, 514);
  await settle();
  assert.equal(content.getAttribute("data-md-plus-fold"), "none");
  resize(first, 600, 95);
  assert.equal(height(first), "95px");

  const toggle = second.querySelector(".md-plus-fold-toggle");
  toggle.click();
  assert.equal(height(second), "");
  assert.equal(watched.has(second), false);
  toggle.click();
  resize(second, 320, 514);
  assert.equal(height(second), "514px");
  second.remove();
  await settle();
  assert.equal(watched.has(second), false);
  assert.equal(height(second), "");
  assert.equal(second.classList.contains("md-plus-sized"), false);
  resize(first, 700, 95);
  first.remove();
  effects[0]();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  assert.equal(watched.size, 0);
  assert.equal(height(first), "");
  assert.equal(first.classList.contains("md-plus-sized"), false);
});

test("会话仅给折叠表格按阈值占位，表格内的代码块不独立占位", async (t) => {
  mount({ foldTable: 380 });
  const observe = t.mock.method(window.ResizeObserver.prototype, "observe");
  document.body.innerHTML = '<section data-conversation-scroll>' + tableHtml() + tableHtml("collapsed") + "</section>";
  const table = document.querySelector("#copy-table");
  const collapsed = document.querySelector("#collapsed");
  table.querySelector("td").innerHTML = codeBlockHtml("js", "nested");
  for (const wrapper of [table, collapsed]) {
    Object.defineProperty(wrapper, "scrollHeight", { value: 650, writable: true });
  }
  await settle();
  assert.equal(observe.mock.calls.some(({ arguments: [el] }) => el.matches(".md-code-block")), false);
  assert.equal(table.style.getPropertyValue("--md-plus-fold-max-height"), "380px");
  assert.match(stylesheet(), /\[data-conversation-scroll\] \[data-md-plus-table\]\[data-md-plus-fold="on"\][^{]*\{content-visibility:auto;contain-intrinsic-block-size:var\(--md-plus-fold-max-height\)/);
  table.querySelector(".md-plus-fold-toggle").click();
  assert.equal(table.getAttribute("data-md-plus-fold"), "off");
  collapsed.scrollHeight = 118;
  collapsed.querySelector("tbody").lastElementChild.remove();
  Object.defineProperty(table.querySelector("table"), "offsetHeight", { value: 118 });
  table.scrollHeight = 154;
  table.querySelector("tbody").lastElementChild.remove();
  await settle();
  assert.equal(collapsed.getAttribute("data-md-plus-fold"), "none");
  assert.equal(table.getAttribute("data-md-plus-fold"), "off", "更新表格时保留手动展开状态");
  table.querySelector(".md-plus-fold-toggle").click();
  assert.equal(table.getAttribute("data-md-plus-fold"), "none");
  assert.equal(table.style.getPropertyValue("--md-plus-fold-max-height"), "");
  assert.equal(tagOf(table.querySelector(".md-plus-fold-toggle")), "null");
});

test("增量扫描只检查变动的代码块和表格，普通文字不触发历史内容检查", async (t) => {
  mount();
  document.body.innerHTML =
    '<p id="counter">0</p><section id="history">' + codeBlockHtml("dart", "final a = 1;") +
    tableHtml("history-table") + '</section><section id="latest">' + codeBlockHtml("gdscript", "var b = 2") +
    tableHtml() + "</section>";
  await settle();
  const history = document.querySelector("#history");
  const latest = document.querySelector("#latest");
  const block = t.mock.method(history.querySelector(".md-code-block"), "querySelector");
  const table = t.mock.method(history.querySelector("table"), "querySelector");
  const page = t.mock.method(document, "querySelectorAll");

  document.querySelector("#counter").firstChild.data = "1";
  await settle();
  document.querySelector("#counter").textContent = "2";
  latest.querySelector("code").firstChild.data = "var b = 3";
  latest.querySelector("table caption").remove();
  await settle();
  assert.match(latest.querySelector(".md-plus-hl").textContent, /b = 3/);
  assert.ok(latest.querySelector("caption.md-plus-table-tools"));
  assert.equal(block.mock.callCount(), 0, "不查询历史代码块");
  assert.equal(table.mock.callCount(), 0, "不检查历史表格的冻结状态");
  assert.equal(page.mock.calls.filter(({ arguments: [selector] }) =>
    selector.includes(".md-code-block") || selector.includes("table")).length, 0, "不枚举整页代码块或表格");
});

test("增量扫描合并同批新增内容，识别根节点和嵌套内容，跳过已移除的消息", async () => {
  mount();
  document.body.innerHTML = '<main class="_markdown_x"><div id="target"></div></main>';
  await settle();
  const main = document.querySelector("main");
  const before = mermaidStub.calls.length;
  main.insertAdjacentHTML("beforeend", codeBlockHtml("mermaid", "flowchart LR\nA --> B"));
  const message = document.createElement("section");
  main.appendChild(message);
  message.innerHTML = codeBlockHtml("gdscript", "var added = 1") + tableHtml();
  const target = main.querySelector("#target");
  target.innerHTML = "<table><tbody><tr><td>新增</td></tr></tbody></table>";
  main.insertAdjacentHTML("afterbegin", codeBlockHtml("mermaid", "flowchart LR\nX --> Y"));
  const removed = main.firstElementChild;
  removed.remove();
  await settle();
  assert.equal(mermaidStub.calls.length, before + 1);
  assert.equal(tagOf(removed.querySelector(".md-plus-btn")), "null");
  assert.equal(main.querySelectorAll(".md-plus-mmd svg").length, 1);
  assert.ok(message.querySelector(".md-plus-hl"));
  assert.equal(main.querySelectorAll(".md-plus-table-tools").length, 2);
  assert.ok(target.querySelector(".md-plus-freeze-row"));
});

test("增量扫描同时处理主题变化和流式定稿，保留未变动的普通代码和表格", async (t) => {
  mount();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B") +
    '<section id="old">' + codeBlockHtml("dart", "final a = 1;") + tableHtml() + "</section>";
  await settle();
  const old = document.querySelector("#old");
  const block = t.mock.method(old.querySelector(".md-code-block"), "querySelector");
  const table = t.mock.method(old.querySelector("table"), "querySelector");
  const stream = document.createElement("div");
  stream.setAttribute("data-streaming", "true");
  document.body.appendChild(stream);
  stream.innerHTML = codeBlockHtml("gdscript", "var incoming = 1") + tableHtml("stream-table");
  await settle();
  assert.equal(tagOf(stream.querySelector(".md-plus-btn")), "null");
  assert.equal(tagOf(stream.querySelector(".md-plus-table-tools")), "null");
  const before = mermaidStub.calls.length;
  try {
    document.body.setAttribute("data-ds-dark-theme", "");
    stream.removeAttribute("data-streaming");
    await settle();
    assert.ok(stream.querySelector(".md-plus-hl"));
    assert.ok(stream.querySelector(".md-plus-table-tools"));
    assert.equal(mermaidStub.calls.length, before + 1);
    assert.equal(mermaidStub.calls.at(-1).dark, true);
    assert.equal(block.mock.callCount(), 0);
    assert.equal(table.mock.callCount(), 0);
  } finally {
    document.body.removeAttribute("data-ds-dark-theme");
  }
});

test("增量扫描在消息替换后释放旧表格监听，保留其他消息的折叠与冻结", async (t) => {
  mount({ freezeRows: 2 });
  const observe = t.mock.method(window.ResizeObserver.prototype, "observe");
  const unobserve = t.mock.method(window.ResizeObserver.prototype, "unobserve");
  document.body.innerHTML = tableHtml("retained") + '<section id="old">' +
    codeBlockHtml("dart", "final value = 1;") + tableHtml("removed") + "</section>";
  const old = document.querySelector("#old");
  const code = old.querySelector("[data-code-block-content]");
  const removed = old.querySelector("#removed");
  const retained = document.querySelector("#retained");
  const header = removed.querySelector("tr");
  for (const el of [code, removed, retained]) {
    Object.defineProperty(el, "scrollHeight", { value: 900, configurable: true });
  }
  await settle();
  const count = (fn, target) => fn.mock.calls.filter((call) => call.arguments[0] === target).length;
  assert.equal(code.getAttribute("data-md-plus-fold"), "on");
  assert.equal(count(observe, code), 0, "代码折叠不注册表格监听");
  assert.equal(count(observe, removed), 1, "折叠按钮跟随容器");
  assert.equal(count(observe, header), 1, "第二行冻结位置跟随表头高度");
  const replacement = document.createElement("section");
  replacement.innerHTML = codeBlockHtml("gdscript", "var result = 1") + tableHtml("added");
  old.replaceWith(replacement);
  await settle();
  assert.equal(count(unobserve, removed), 1);
  assert.equal(count(unobserve, header), 1);
  assert.equal(count(unobserve, retained), 0);
  assert.equal(count(unobserve, retained.querySelector("tr")), 0);
  assert.equal(removed.hasAttribute("data-md-plus-fold"), false);
  assert.equal(retained.getAttribute("data-md-plus-fold"), "on");
  assert.ok(retained.querySelector(".md-plus-freeze-row"));
  assert.ok(replacement.querySelector(".md-plus-hl"));
  assert.ok(replacement.querySelector(".md-plus-table-tools"));
});

test("增量扫描处理表格单元格中新插入的代码块", async () => {
  mount();
  document.body.innerHTML = tableHtml();
  await settle();
  const cell = document.querySelector("td");
  cell.innerHTML = codeBlockHtml("gdscript", "var inside = 1");
  await settle();
  assert.ok(cell.querySelector(".md-plus-hl"));
  assert.ok(cell.querySelector(".md-plus-download"));
});

test("表格内已有代码变长时只重算所在表格，保留手动展开状态", async (t) => {
  mount();
  document.body.innerHTML = '<section data-conversation-scroll>' + tableHtml("history") + tableHtml() + "</section>";
  const table = document.querySelector("#copy-table");
  table.querySelector("td").innerHTML = codeBlockHtml("javascript", "const n = 1;");
  const content = table.querySelector("[data-code-block-content]");
  const code = content.querySelector("code");
  Object.defineProperty(content, "scrollHeight", { value: 41, writable: true });
  Object.defineProperty(table, "scrollHeight", { value: 171, writable: true });
  await settle();
  assert.equal(table.getAttribute("data-md-plus-fold"), "none");
  const history = t.mock.method(document.querySelector("#history"), "querySelector");

  content.scrollHeight = 1162;
  table.scrollHeight = 610;
  code.textContent = "const n = 1;\n".repeat(60);
  await settle();
  const toggle = ":scope > .md-plus-fold-toggle";
  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  assert.equal(table.getAttribute("data-md-plus-fold"), "on");
  assert.equal(content.querySelectorAll(toggle).length, 1);
  assert.equal(table.querySelectorAll(toggle).length, 1);

  table.querySelector(toggle).click();
  code.firstChild.data += "const last = 2;";
  await settle();
  assert.equal(table.getAttribute("data-md-plus-fold"), "off");
  assert.equal(table.querySelectorAll(toggle).length, 1);
  assert.equal(history.mock.callCount(), 0);
});

test("表格内的代码先折叠，再按折叠后的高度判断外层表格", async () => {
  mount();
  document.body.innerHTML = tableHtml();
  const table = document.querySelector("#copy-table");
  table.querySelector("td").innerHTML = codeBlockHtml("javascript", "const n = 1;");
  const content = table.querySelector("[data-code-block-content]");
  Object.defineProperty(content, "scrollHeight", { value: 900 });
  Object.defineProperty(table, "scrollHeight", {
    get: () => content.getAttribute("data-md-plus-fold") === "on" ? 500 : 950,
  });
  await settle();
  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  assert.equal(table.getAttribute("data-md-plus-fold"), "none");
  assert.equal(table.querySelectorAll(".md-plus-fold-toggle").length, 1);
});

test("默认冻结首行无需读取表格尺寸，同批折叠先测量再写入", async (t) => {
  mount();
  document.body.innerHTML = tableHtml("first") + tableHtml("second");
  const wrappers = [...document.querySelectorAll("._markdown_x > div")];
  const reads = [];
  let tableReads = 0;
  for (const wrapper of wrappers) {
    const table = wrapper.querySelector("table");
    for (const key of ["scrollWidth", "scrollHeight"]) {
      Object.defineProperty(table, key, { get() { tableReads++; return 900; } });
    }
    t.mock.method(table.rows[0], "getBoundingClientRect", () => {
      tableReads++;
      return { height: 30 };
    });
    Object.defineProperty(wrapper, "scrollHeight", {
      get() {
        reads.push(document.querySelectorAll(".md-plus-fold-toggle").length);
        return 900;
      },
    });
  }
  await settle();
  assert.equal(tableReads, 0);
  assert.deepEqual(reads, [0, 0]);
  assert.equal(document.querySelectorAll(".md-plus-fold-toggle").length, 2);
  assert.equal(document.querySelectorAll(".md-plus-freeze-row").length, 4);
});

test("多行多列冻结先测量整批偏移，内容宽度变化后重新定位", async (t) => {
  mount({ freezeRows: 2, freezeCols: 2 });
  const observe = t.mock.method(window.ResizeObserver.prototype, "observe");
  document.body.innerHTML = tableHtml("first") + tableHtml("second");
  let width = 96.5;
  const tables = [...document.querySelectorAll("table")];
  const reads = [];
  for (const table of tables) {
    t.mock.method(table.rows[0], "getBoundingClientRect", () => {
      reads.push(document.querySelectorAll(".md-plus-freeze-row").length);
      return { height: 31.5 };
    });
    for (const row of table.rows) {
      t.mock.method(row.cells[0], "getBoundingClientRect", () => ({ width }));
    }
  }
  await settle();
  assert.deepEqual(reads, [0, 0]);
  const cell = tables[1].rows[1].cells[1];
  assert.equal(cell.style.top, "31.5px");
  assert.equal(cell.style.left, "96.5px");
  assert.ok(cell.classList.contains("md-plus-freeze-cross"));
  assert.ok(observe.mock.calls.some(({ arguments: [el] }) => el === tables[1].rows[0].cells[0]));
  width = 125;
  tables[1].rows[0].cells[0].textContent = "更长的名称";
  await settle();
  assert.equal(cell.style.left, "125px");
  assert.equal(tables[0].rows[1].cells[1].style.left, "96.5px");
});

test("表格默认冻结 1 行表头、不冻结列", async () => {
  mount();
  document.body.innerHTML = tableHtml();
  await settle();
  const header = document.querySelector("#copy-table > table > thead > tr");
  assert.ok(header.cells[0].classList.contains("md-plus-freeze-row"), "默认表头行要冻结");
  assert.equal(
    header.cells[0].classList.contains("md-plus-freeze-col"),
    false,
    "默认不冻结第一列",
  );
  assert.match(stylesheet(), /md-plus-freeze-row\{position:sticky/, "冻结行要有 sticky 样式");
  assert.doesNotMatch(
    stylesheet(),
    /div:has\(> table\) > table\{[^}]*overflow:hidden/,
    "表格自身不能 overflow:hidden，否则 sticky 没有可用的滚动祖先",
  );
});

test("表格复制 CSV / TSV / Markdown / 富文本", async () => {
  mount();
  const copied = stubClipboard();
  document.body.innerHTML = tableHtml();
  await settle();

  const tools = document.querySelector("#copy-table > table > .md-plus-table-tools");
  assert.ok(tools, "表格要挂出复制按钮");
  assert.ok(tools.querySelector("span"), "复制按钮要放在独立定位组里");
  const buttons = [...tools.querySelectorAll("button")];
  assert.deepEqual(buttons.map((b) => b.textContent), ["CSV", "TSV", "Markdown", "富文本"]);
  const byLabel = Object.fromEntries(buttons.map((button) => [button.textContent, button]));

  byLabel.CSV.dispatchEvent(new window.Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(copied.at(-1), "名称,数量\n苹果,2\n\"香蕉, 大\",3");

  byLabel.TSV.dispatchEvent(new window.Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(copied.at(-1), "名称\t数量\n苹果\t2\n香蕉, 大\t3");

  byLabel.Markdown.dispatchEvent(new window.Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(
    copied.at(-1),
    "| 名称 | 数量 |\n| --- | --- |\n| 苹果 | 2 |\n| 香蕉, 大 | 3 |",
  );

  byLabel.富文本.dispatchEvent(new window.Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(copied.at(-1), "名称\t数量\n苹果\t2\n香蕉, 大\t3", "没有富文本剪贴板时退回 TSV");
});

test("点开 Markdown 图片放大，Esc 关闭", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><p><img src="http://127.0.0.1:43120/pic.png" alt="截图"></p></div>';
  await settle();

  document.querySelector("img").dispatchEvent(new window.Event("click", { bubbles: true }));
  const modal = document.querySelector(".md-plus-img-modal");
  assert.ok(modal, "点图片要打开放大层");
  assert.match(modal.querySelector("img").src, /pic\.png$/);
  assert.equal(modal.querySelector("img").alt, "截图");

  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(tagOf(document.querySelector(".md-plus-img-modal")), "null", "Esc 要关闭图片层");
});

test("宿主原生图片预览按钮里的图片不重复接管", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><p><button type="button" class="_imageButton_x">' +
    '<img src="http://127.0.0.1:43120/native.png" alt="原生预览"></button></p></div>';
  await settle();

  document.querySelector("img").dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(
    tagOf(document.querySelector(".md-plus-img-modal")),
    "null",
    "图片已经在宿主的 imageButton 里时，插件不能再开自己的预览层",
  );
});

test("链接里的图片不抢点击", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><p><a href="http://127.0.0.1:43120/target">' +
    '<img src="http://127.0.0.1:43120/linked.png" alt="链接图片"></a></p></div>';
  await settle();

  document.querySelector("img").dispatchEvent(new window.Event("click", { bubbles: true, cancelable: true }));
  assert.equal(
    tagOf(document.querySelector(".md-plus-img-modal")),
    "null",
    "链接图片的点击应该留给链接本身",
  );
});

test("设置面板保存字号、折叠阈值、配色和默认视图", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();

  const gear = document.querySelector(".md-plus-settings-btn");
  assert.ok(gear, "要有一个设置入口");
  gear.dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  assert.ok(modal, "点设置要打开面板");

  const foldHints = [...modal.querySelectorAll(".md-plus-settings-modal-label-hint")].filter((hint) =>
    hint.textContent.includes("折叠"),
  );
  assert.deepEqual(
    foldHints.map((hint) => hint.textContent),
    ["内容高度超过此值后折叠", "表格高度超过此值后折叠", "图形高度超过此值后折叠"],
    "三个折叠阈值都要说明按高度判断",
  );
  const css = stylesheet();
  assert.ok(
    css.includes(
      ".md-plus-settings-modal-actions .md-plus-settings-modal-primary:hover{background:var(--dsw-alias-button-primary-hover",
    ),
    "保存按钮悬浮时要保留主按钮背景，不能被通用按钮 hover 盖成透明",
  );
  assert.ok(
    css.includes(
      ".md-plus-settings-modal-actions .md-plus-settings-modal-primary{background:var(--dsw-alias-button-primary-fill",
    ),
    "保存按钮要用主按钮前景色",
  );

  const [font, foldCode, foldTable, foldDiagram, freezeRows, freezeCols] =
    modal.querySelectorAll("input");
  font.value = "15";
  foldCode.value = "600";
  foldTable.value = "700";
  foldDiagram.value = "800";
  freezeRows.value = "2";
  freezeCols.value = "1";
  modal.querySelector("select").value = "forest";
  modal.querySelectorAll("select")[1].value = "code";
  modal.querySelector(".md-plus-settings-modal-primary").dispatchEvent(new window.Event("click"));

  assert.equal(
    window.localStorage.getItem("dsh-md-plus-settings"),
    JSON.stringify({
      codeFontSize: 15,
      diagramView: "code",
      diagramRenderMode: "auto",
      semanticDefaultView: "source",
      foldCode: 600,
      foldTable: 700,
      foldDiagram: 800,
      freezeRows: 2,
      freezeCols: 1,
    }),
  );
  assert.equal(window.localStorage.getItem("dsh-md-plus-mermaid-theme"), "forest");
  assert.equal(document.documentElement.style.getPropertyValue("--md-plus-code-font-size"), "15px");
  assert.equal(document.documentElement.style.getPropertyValue("--md-plus-code-line-height"), "24px");
  assert.equal(tagOf(document.querySelector(".md-plus-settings-modal")), "null", "保存后要关闭面板");
});

test("表格冻结行列可设置，首列默认不冻结", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><div class="md-table-wide" id="wide-table"><table>' +
    "<thead><tr><th>名称</th><th>数量</th><th>备注</th><th>状态</th></tr></thead>" +
    "<tbody><tr><td>苹果</td><td>2</td><td>新鲜</td><td>有货</td></tr></tbody></table></div></div>";
  await settle();

  const table = document.querySelector("#wide-table");
  const headerCell = table.querySelector("thead th");
  assert.ok(headerCell.classList.contains("md-plus-freeze-row"), "默认冻结 1 行表头");
  assert.equal(headerCell.classList.contains("md-plus-freeze-col"), false, "默认不冻结首列");

  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  const inputs = modal.querySelectorAll("input");
  assert.equal(inputs[4].value, "1", "冻结行数默认 1");
  assert.equal(inputs[5].value, "", "冻结列数默认 0");
  inputs[5].value = "1";
  modal.querySelector(".md-plus-settings-modal-primary").dispatchEvent(new window.Event("click"));

  assert.equal(
    headerCell.classList.contains("md-plus-freeze-col"),
    true,
    "保存后首列应进入冻结状态",
  );
  assert.equal(
    window.localStorage.getItem("dsh-md-plus-settings"),
    JSON.stringify({
      codeFontSize: 0,
      diagramView: "diagram",
      diagramRenderMode: "auto",
      semanticDefaultView: "source",
      foldCode: 480,
      foldTable: 520,
      foldDiagram: 720,
      freezeRows: 1,
      freezeCols: 1,
    }),
  );
});

test("设置面板可以全部展开 / 全部收起折叠内容", async () => {
  mount();
  document.body.innerHTML =
    codeBlockHtml("bash", "echo hello\n".repeat(80)) +
    '<div class="_markdown_x"><div id="fold-table"><table><tbody><tr><td>x</td></tr></tbody></table></div></div>';
  const content = document.querySelector("[data-code-block-content]");
  const table = document.querySelector("#fold-table");
  Object.defineProperty(content, "scrollHeight", { value: 900, configurable: true });
  Object.defineProperty(table, "scrollHeight", { value: 900, configurable: true });
  Object.defineProperty(table, "clientWidth", { value: 600, configurable: true });
  Object.defineProperty(table, "scrollLeft", { value: 0, writable: true, configurable: true });
  Object.defineProperty(table, "scrollTop", { value: 0, writable: true, configurable: true });
  await settle();

  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  assert.equal(table.getAttribute("data-md-plus-fold"), "on");

  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  const foldActions = [...modal.querySelectorAll(".md-plus-settings-modal-fold-actions button")];
  assert.deepEqual(foldActions.map((button) => button.textContent), ["全部展开", "全部收起"]);

  foldActions[0].dispatchEvent(new window.Event("click"));
  assert.equal(content.getAttribute("data-md-plus-fold"), "off", "全部展开后代码块应为展开状态");
  assert.equal(table.getAttribute("data-md-plus-fold"), "off", "全部展开后表格应为展开状态");
  assert.equal(content.querySelector(".md-plus-fold-toggle").textContent, "收起");

  foldActions[1].dispatchEvent(new window.Event("click"));
  assert.equal(content.getAttribute("data-md-plus-fold"), "on", "全部收起后代码块应为折叠状态");
  assert.equal(table.getAttribute("data-md-plus-fold"), "on", "全部收起后表格应为折叠状态");
});

test("全部收起时按各自可视宽度居中折叠按钮，不叠加横向滚动距离", async () => {
  mount();
  document.body.innerHTML = tableHtml("left") + tableHtml("right");
  const wrappers = [...document.querySelectorAll("._markdown_x > div")];
  const reads = [];
  for (const [i, wrapper] of wrappers.entries()) {
    Object.defineProperty(wrapper, "scrollHeight", { value: 900 });
    Object.defineProperty(wrapper, "scrollLeft", { value: i * 100 });
    Object.defineProperty(wrapper, "clientWidth", {
      get() {
        reads.push(document.querySelectorAll('[data-md-plus-fold="on"]').length);
        return 600;
      },
    });
  }
  await settle();
  document.querySelector(".md-plus-settings-btn").click();
  const [expand, collapse] = document.querySelectorAll(".md-plus-settings-modal-fold-actions button");
  expand.click();
  reads.length = 0;
  collapse.click();
  assert.deepEqual(reads, [0, 0]);
  assert.deepEqual(wrappers.map((el) => el.querySelector(".md-plus-fold-toggle").style.left), ["300px", "300px"]);
});

test("保存无关设置不重置已展开的长代码块", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;\n".repeat(100));
  const content = document.querySelector("[data-code-block-content]");
  Object.defineProperty(content, "scrollHeight", { value: 900, configurable: true });
  await settle();

  const toggle = content.querySelector(".md-plus-fold-toggle");
  assert.ok(toggle, "前置：长代码块应先折叠");
  toggle.dispatchEvent(new window.Event("click"));
  assert.equal(content.getAttribute("data-md-plus-fold"), "off", "前置：点击后应展开");

  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  modal.querySelectorAll("input")[0].value = "15";
  modal.querySelector(".md-plus-settings-modal-primary").dispatchEvent(new window.Event("click"));
  await settle();

  assert.equal(content.getAttribute("data-md-plus-fold"), "off", "保存字号不应把已展开的代码块重新折叠");
  assert.equal(content.querySelector(".md-plus-fold-toggle").textContent, "收起");
});

test("只改字号保存不重绘 Mermaid 图", async () => {
  mount();
  window.__DSH_MD_PLUS_MMD__.calls.length = 0;
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  await settle();
  const before = window.__DSH_MD_PLUS_MMD__.calls.length;
  assert.ok(before >= 1, "前置：Mermaid 图应已渲染");

  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  modal.querySelectorAll("input")[0].value = "16";
  modal.querySelector(".md-plus-settings-modal-primary").dispatchEvent(new window.Event("click"));
  await settle();

  assert.equal(window.__DSH_MD_PLUS_MMD__.calls.length, before, "只改字号不该重绘 Mermaid");
});

test("设置面板恢复默认会写回默认折叠阈值", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  const actions = [...modal.querySelectorAll(".md-plus-settings-modal-actions button")];
  actions[0].dispatchEvent(new window.Event("click"));

  const [font, foldCode, foldTable, foldDiagram] = modal.querySelectorAll("input");
  assert.equal(font.value, "");
  assert.equal(foldCode.value, "480");
  assert.equal(foldTable.value, "520");
  assert.equal(foldDiagram.value, "720");

  actions[2].dispatchEvent(new window.Event("click"));
  assert.equal(
    window.localStorage.getItem("dsh-md-plus-settings"),
    JSON.stringify({
      codeFontSize: 0,
      diagramView: "diagram",
      diagramRenderMode: "auto",
      semanticDefaultView: "source",
      foldCode: 480,
      foldTable: 520,
      foldDiagram: 720,
      freezeRows: 1,
      freezeCols: 0,
    }),
  );
});

test("localStorage 不可用时设置保存仍能在当前会话生效", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
  const blocked = {
    getItem() { throw new Error("storage blocked"); },
    setItem() { throw new Error("storage blocked"); },
    removeItem() {},
    clear() {},
  };
  Object.defineProperty(window, "localStorage", { configurable: true, value: blocked });
  try {
    mount();
    document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
    await settle();
    document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
    const modal = document.querySelector(".md-plus-settings-modal");
    modal.querySelectorAll("input")[0].value = "15";
    modal.querySelector(".md-plus-settings-modal-primary").dispatchEvent(new window.Event("click"));

    assert.equal(
      document.documentElement.style.getPropertyValue("--md-plus-code-font-size"),
      "15px",
      "存储失败只应影响持久化，不应影响当前会话",
    );
  } finally {
    if (descriptor === undefined) delete window.localStorage;
    else Object.defineProperty(window, "localStorage", descriptor);
  }
});


test("英文界面下按钮文案切换", async () => {
  document.documentElement.lang = "en-US";
  try {
    mount();
    document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
    await settle();
    const block = document.querySelector(".md-code-block");
    assert.equal(block.querySelector(".md-plus-tool").title, "No wrap (horizontal scroll)");
  } finally {
    document.documentElement.lang = "zh-CN";
  }
});

test("Mermaid 配置使用 SVG 文本标签，避免 PNG 被 foreignObject 污染", () => {
  const config = buildConfig(false, "sans-serif", "blue");
  assert.equal(config.htmlLabels, false, "HTML 标签会生成 foreignObject，canvas 导出 PNG 会被判为污染");
});

test("Clipboard 写入被拒时回退到 textarea", async () => {
  mount();
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(window.navigator, "clipboard");
  const copied = [];
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async () => {
        throw new Error("permission denied");
      },
    },
  });
  const previousExecCommand = document.execCommand;
  document.execCommand = (command) => {
    if (command === "copy") copied.push(document.querySelector("textarea")?.value ?? "");
    return true;
  };
  try {
    document.body.innerHTML = tableHtml();
    await settle();
    const button = document.querySelector("#copy-table > table > .md-plus-table-tools button");
    button.dispatchEvent(new window.Event("click"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(copied.at(-1), "名称,数量\n苹果,2\n\"香蕉, 大\",3", "Clipboard 被拒后应走 textarea 兜底");
    assert.equal(button.textContent, "已复制");
  } finally {
    document.execCommand = previousExecCommand;
    if (clipboardDescriptor === undefined) delete window.navigator.clipboard;
    else Object.defineProperty(window.navigator, "clipboard", clipboardDescriptor);
  }
});

test("设置面板和图片预览会锁定背景滚动", async () => {
  mount();
  document.body.innerHTML =
    '<div class="_markdown_x"><p><img src="http://127.0.0.1:43120/pic.png" alt="截图"></p></div>';
  await settle();

  document.querySelector("img").dispatchEvent(new window.Event("click", { bubbles: true }));
  assert.equal(document.documentElement.style.overflow, "hidden", "图片预览打开时背景不能滚");
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.documentElement.style.overflow, "", "关闭图片预览后恢复页面滚动");

  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  assert.equal(document.documentElement.style.overflow, "hidden", "设置面板打开时背景不能滚");
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.documentElement.style.overflow, "", "关闭设置面板后恢复页面滚动");
});

test("离开 Markdown 页面后设置齿轮会被移除", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  assert.ok(document.querySelector(".md-plus-settings-btn"), "Markdown 页面要有设置入口");

  document.body.innerHTML = '<div class="_settings_x">设置</div>';
  await settle();
  assert.equal(document.querySelector(".md-plus-settings-btn"), null, "离开 Markdown 页面后齿轮不能残留");
});

test("Mermaid 卡片可以复制图源", async () => {
  mount();
  const copied = stubClipboard();
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --- B");
  await settle();

  const button = document.querySelector(".md-plus-copy-source");
  assert.ok(button, "Mermaid 工具栏要有复制图源按钮");
  button.dispatchEvent(new window.Event("click"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(copied.at(-1), "flowchart LR\n A --- B");
});

test("代码块提供下载按钮", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("python", "print(1)");
  await settle();
  const button = document.querySelector(".md-plus-download");
  assert.ok(button, "普通代码块要有下载按钮");
  assert.equal(button.title, "下载代码");
});

test("设置面板提供导入 / 导出设置入口", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("dart", "int a = 1;");
  await settle();
  document.querySelector(".md-plus-settings-btn").dispatchEvent(new window.Event("click"));
  const modal = document.querySelector(".md-plus-settings-modal");
  const buttons = [...modal.querySelectorAll(".md-plus-settings-modal-transfer-actions button")];
  assert.deepEqual(buttons.map((button) => button.textContent), ["导出设置", "导入设置"]);
  assert.ok(modal.querySelector('input[type="file"]'), "导入需要文件选择入口");
});

test("localStorage 读成功写失败时 Mermaid 配色仍在当前会话生效", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
  const store = new Map([["dsh-md-plus-mermaid-theme", "blue"]]);
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem(key) {
        return store.has(key) ? store.get(key) : null;
      },
      setItem() {
        throw new Error("quota exceeded");
      },
      removeItem(key) {
        store.delete(key);
      },
      clear() {},
    },
  });
  try {
    mount();
    document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
    await settle();
    const block = document.querySelector(".md-code-block");
    block.querySelector(".md-plus-theme").dispatchEvent(new window.Event("click"));
    await settle();
    assert.equal(
      window.__DSH_MD_PLUS_MMD__.calls.at(-1).theme,
      "neutral",
      "写入失败不能让当前会话继续用旧配色",
    );
  } finally {
    if (descriptor === undefined) delete window.localStorage;
    else Object.defineProperty(window, "localStorage", descriptor);
  }
});

test("已折叠代码变短时移除按钮，再次变长时只创建一个，手动展开保持不变", async () => {
  mount();
  document.body.innerHTML = '<section data-conversation-scroll>' + codeBlockHtml("js", "long") + "</section>";
  const content = document.querySelector("[data-code-block-content]");
  const code = content.querySelector("code");
  Object.defineProperty(content, "scrollHeight", { get: () => code.textContent === "short" ? 41 : 668 });
  await settle();
  assert.equal(content.getAttribute("data-md-plus-fold"), "on");
  code.textContent = "short";
  await settle();
  assert.equal(content.getAttribute("data-md-plus-fold"), "none");
  assert.equal(content.querySelectorAll(".md-plus-fold-toggle").length, 0);
  code.textContent = "long";
  await settle();
  assert.equal(content.querySelectorAll(".md-plus-fold-toggle").length, 1);
  content.querySelector(".md-plus-fold-toggle").click();
  code.textContent = "longer";
  await settle();
  assert.equal(content.getAttribute("data-md-plus-fold"), "off");
});

test("宿主替换内容容器后，相同源码仍有补色和图形", async () => {
  mount();
  const html = codeBlockHtml("gdscript", "func _ready() {}") + codeBlockHtml("mermaid", "flowchart LR\n A --> B");
  document.body.innerHTML = html;
  const fresh = document.createElement("div");
  fresh.innerHTML = html;
  await settle();
  const outputs = () => [".md-plus-hl .md-plus-pre", ".md-plus-mmd svg"].map((s) => document.querySelectorAll(s).length);
  assert.deepEqual(outputs(), [1, 1]);
  const replacements = fresh.querySelectorAll("[data-code-block-content]");
  document.querySelectorAll("[data-code-block-content]").forEach((node, i) => node.replaceWith(replacements[i]));
  await settle();
  assert.deepEqual(outputs(), [1, 1]);
});

test("正文不再是 Mermaid 时撤掉旧图并显示普通源码", async () => {
  mount();
  document.body.innerHTML = toolbarBlockHtml("代码块", "flowchart LR\n A --> B");
  const block = document.querySelector(".md-code-block");
  await settle();
  assert.equal(block.getAttribute("data-md-plus-mmd"), "diagram");
  block.querySelector("pre code").textContent = "const x = 1";
  await settle();
  assert.equal(block.hasAttribute("data-md-plus-mmd"), false);
  assert.equal(block.querySelectorAll(".md-plus-mmd, .md-plus-toggle").length, 0);
  assert.equal(block.querySelector("pre").textContent, "const x = 1");
});

test("首次出图等待期间切换深色，完成时使用当前配色", async () => {
  mount();
  const original = mermaidStub.render;
  const pending = Promise.withResolvers();
  const calls = [];
  document.body.removeAttribute("data-ds-dark-theme");
  mermaidStub.render = async (id, code, dark) => {
    calls.push(dark);
    if (!dark) await pending.promise;
    return '<svg data-dark="' + dark + '"></svg>';
  };
  try {
    document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n A --> B");
    await settle();
    assert.deepEqual(calls, [false]);
    document.body.setAttribute("data-ds-dark-theme", "");
    await settle();
    pending.resolve();
    await settle();
    assert.equal(document.querySelector(".md-plus-mmd svg")?.getAttribute("data-dark"), "true");
    assert.deepEqual(calls, [false, true]);
  } finally {
    pending.resolve();
    mermaidStub.render = original;
    document.body.removeAttribute("data-ds-dark-theme");
  }
});

test("手动展开的长代码在插件重新补色后仍展开", async () => {
  mount();
  document.body.innerHTML = codeBlockHtml("gdscript", "var x = 1\n".repeat(60));
  const content = document.querySelector("[data-code-block-content]");
  Object.defineProperty(content, "scrollHeight", { value: 900 });
  await settle();
  content.querySelector(".md-plus-fold-toggle").click();
  content.querySelector("pre code").textContent = "var y = 2\n".repeat(60);
  await settle();
  assert.match(content.querySelector(".md-plus-hl").textContent, /var y/);
  assert.equal(content.getAttribute("data-md-plus-fold"), "off");
  assert.equal(content.querySelector(".md-plus-fold-toggle").getAttribute("aria-expanded"), "true");
});

test("显式 Mermaid 正文清空后移除旧图，再写回相同内容能出图", async () => {
  mount();
  const source = "flowchart LR\n A --> B";
  document.body.innerHTML = codeBlockHtml("mermaid", source);
  const block = document.querySelector(".md-code-block");
  const code = block.querySelector("pre code");
  await settle();
  assert.ok(block.querySelector(".md-plus-mmd svg"));
  code.textContent = "  ";
  await settle();
  assert.equal(block.querySelectorAll(".md-plus-mmd").length, 0);
  assert.equal(block.hasAttribute("data-md-plus-mmd"), false);
  code.textContent = source;
  await settle();
  assert.ok(block.querySelector(".md-plus-mmd svg"));
});

test("手动渲染失败后清空图源，清除旧报错并保持手动模式", async () => {
  mount({ diagramRenderMode: "manual" });
  mermaidStub.calls.length = 0;
  document.body.innerHTML = codeBlockHtml("mermaid", "flowchart LR\n BOOM");
  const code = document.querySelector("pre code");
  await settle();
  document.querySelector(".md-plus-render").click();
  await settle();
  assert.ok(document.querySelector(".md-plus-mmd-error"));
  code.textContent = "";
  await settle();
  assert.equal(document.querySelectorAll(".md-plus-mmd-error, .md-plus-retry").length, 0);
  code.textContent = "flowchart LR\n A --> B";
  await settle();
  assert.ok(document.querySelector(".md-plus-render"));
  assert.equal(mermaidStub.calls.length, 1);
});
