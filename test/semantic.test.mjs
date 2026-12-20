// 代码块语义视图的 DOM 集成测试：真实构建产物 + happy-dom。
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

const DEBOUNCE_MS = 160;

let window;
let document;
let api;

const mermaidStub = {
  async render() {
    return '<svg data-stub="1" viewBox="0 0 320 200" width="100%"></svg>';
  },
};

before(async () => {
  window = new Window({ url: "http://127.0.0.1:43120/" });
  document = window.document;
  document.documentElement.lang = "zh-CN";
  globalThis.window = window;
  globalThis.document = document;
  globalThis.MutationObserver = window.MutationObserver;

  let registered = null;
  window.__ModuleLoader__ = {
    load(entry) {
      registered = entry;
    },
  };
  await import("../lib/client.js");
  api = registered.factory((name) => {
    throw new Error(`client bundle 不该 require 任何模块，却 require 了 ${name}`);
  });
});

function makeBlock(lang, code, options = {}) {
  const block = document.createElement("div");
  block.className = "_block_x md-code-block";
  const bannerWrap = document.createElement("div");
  bannerWrap.className = "_bannerWrap_x";
  const banner = document.createElement("div");
  banner.className = "_banner_x";
  banner.setAttribute("data-code-block-banner", "");
  const info = document.createElement("div");
  info.className = "_infostring_x";
  info.textContent = lang;
  const action = document.createElement("div");
  action.className = "_action_x";
  const wrap = document.createElement("button");
  wrap.type = "button";
  wrap.textContent = "换行";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "复制";
  action.appendChild(wrap);
  action.appendChild(copy);
  banner.appendChild(info);
  banner.appendChild(action);
  bannerWrap.appendChild(banner);
  block.appendChild(bannerWrap);

  const content = document.createElement("div");
  content.className = "_content_x";
  content.setAttribute("data-code-block-content", "");
  const pre = document.createElement("pre");
  pre.className = options.shiki ? "shiki css-variables" : "_plain_x";
  const codeNode = document.createElement("code");
  codeNode.textContent = code;
  pre.appendChild(codeNode);
  content.appendChild(pre);
  block.appendChild(content);
  return block;
}

function mount(options = {}) {
  const effects = [];
  const ctx = { effect: (fn) => { effects.push(fn()); } };
  document.body.innerHTML = "";
  window.__DSH_MD_PLUS_MMD__ = mermaidStub;
  if (options.preserveStorage !== true) window.localStorage.clear();
  api.apply(ctx);
  return effects;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 80));

function stylesheet() {
  return document.querySelector("style[data-md-plus-style]").textContent;
}

function click(node) {
  node.dispatchEvent(new window.Event("click"));
}

test("JSON 块有语义视图按钮，点击后出现树，再点回源码", async () => {
  mount();
  const block = makeBlock("json", '{"name":"dsh","count":2,"ok":true,"list":[1,null]}');
  document.body.appendChild(block);
  await settle();

  const toggle = block.querySelector(".md-plus-semantic-toggle");
  assert.ok(toggle, "json 块应该有语义视图按钮");
  assert.equal(block.hasAttribute("data-md-plus-semantic"), false, "默认保持源码");

  click(toggle);
  assert.equal(block.getAttribute("data-md-plus-semantic"), "on");
  const view = block.querySelector(".md-plus-semantic-json");
  assert.ok(view, "点击后应出现 JSON 树");
  assert.match(view.textContent, /"dsh"/);
  assert.match(view.textContent, /name/);
  assert.ok(block.querySelector(".md-plus-json-toggle"), "对象节点要有展开按钮");

  click(toggle);
  assert.equal(block.getAttribute("data-md-plus-semantic"), "off");
});

test("DSH 自己高亮的 pre.shiki 也能打开语义视图", async () => {
  mount();
  const block = makeBlock("json", '{"nested":{"a":[1,2,3]}}', { shiki: true });
  document.body.appendChild(block);
  await settle();

  const toggle = block.querySelector(".md-plus-semantic-toggle");
  assert.ok(toggle, "pre.shiki 也必须补语义按钮");
  click(toggle);
  assert.ok(block.querySelector(".md-plus-semantic-json"));
});

test("坏 JSON 不切换，只闪提示", async () => {
  mount();
  const block = makeBlock("json", "{oops}");
  document.body.appendChild(block);
  await settle();
  const toggle = block.querySelector(".md-plus-semantic-toggle");
  click(toggle);

  assert.equal(block.hasAttribute("data-md-plus-semantic"), false);
  assert.equal(block.querySelector(".md-plus-semantic-json"), null);
  assert.equal(toggle.title, "无法解析，已显示源码");
});

test("CSV 视图正确渲染引号、逗号和字段内换行", async () => {
  mount();
  const block = makeBlock("csv", 'name,note\n"Smith, John","line1\nline2"');
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));

  const view = block.querySelector(".md-plus-semantic-table");
  assert.ok(view);
  assert.match(view.textContent, /1 行 × 2 列/);
  const rows = view.querySelectorAll("tbody tr");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cells[0].textContent, "Smith, John");
  assert.equal(rows[0].cells[1].textContent, "line1\nline2");
});

test("CSV 语义表格不会被 Markdown 表格装饰器重复接管", async () => {
  mount();
  const block = makeBlock("csv", "a,b\n1,2");
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));
  assert.equal(block.querySelector(".md-plus-table-tools"), null);
});

test("TSV 用制表符解析", async () => {
  mount();
  const block = makeBlock("tsv", "a\tb\n1\t2");
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));

  const cells = [...block.querySelectorAll(".md-plus-semantic-table tbody td")].map((cell) => cell.textContent);
  assert.deepEqual(cells, ["1", "2"]);
});

test("日志视图按级别着色并可筛选", async () => {
  mount();
  const block = makeBlock(
    "log",
    [
      "2026-01-01 10:00:00 INFO 启动",
      "2026-01-01 10:00:01 WARN 变慢",
      "2026-01-01 10:00:02 ERROR 失败",
    ].join("\n"),
  );
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));

  const view = block.querySelector(".md-plus-semantic-log");
  assert.ok(view);
  assert.equal(view.querySelectorAll(".md-plus-log-line").length, 3);
  const buttons = [...view.querySelectorAll(".md-plus-semantic-actions button")];
  assert.deepEqual(buttons.map((button) => button.textContent), ["全部 3", "错误 1", "警告 1", "信息 1", "调试 0"]);

  click(buttons[1]);
  const levels = [...view.querySelectorAll(".md-plus-log-line")].map((line) => line.getAttribute("data-level"));
  assert.deepEqual(levels, ["error"]);
});

test("Diff 默认单栏，可切并排，行号和统计正确", async () => {
  mount();
  const block = makeBlock(
    "diff",
    ["@@ -1,2 +1,2 @@", " one", "-two", "+two!"].join("\n"),
  );
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));

  const view = block.querySelector(".md-plus-semantic-diff");
  assert.ok(view);
  assert.match(view.textContent, /\+1/);
  assert.match(view.textContent, /−1/);
  assert.equal(view.querySelectorAll(".md-plus-diff-line").length, 3);

  const splitButton = [...view.querySelectorAll(".md-plus-semantic-actions button")].find(
    (button) => button.textContent === "并排",
  );
  click(splitButton);
  const splitRows = view.querySelectorAll(".md-plus-diff-split-row");
  assert.ok(splitRows.length >= 2, "并排模式要出双栏行");
  const changedRow = splitRows[1];
  assert.equal(changedRow.children[0].querySelector(".md-plus-diff-num").textContent, "2", "左侧删除行用旧行号");
  assert.equal(changedRow.children[1].querySelector(".md-plus-diff-num").textContent, "2", "右侧新增行用新行号");
});

test("设置里的语义默认值生效，并尊重手动切换", async () => {
  window.localStorage.setItem("dsh-md-plus-settings", JSON.stringify({ semanticDefaultView: "semantic" }));
  mount({ preserveStorage: true });
  const block = makeBlock("json", '{"a":1}');
  document.body.appendChild(block);
  await settle();

  assert.equal(block.getAttribute("data-md-plus-semantic"), "on", "默认语义应自动展开");
  assert.ok(block.querySelector(".md-plus-semantic-json"));

  click(block.querySelector(".md-plus-semantic-toggle"));
  assert.equal(block.getAttribute("data-md-plus-semantic"), "off");
  assert.equal(block.getAttribute("data-md-plus-semantic-manual"), "1");
});

test("设置面板能改语义视图默认值", async () => {
  mount();
  const block = makeBlock("json", '{"a":1}');
  document.body.appendChild(block);
  await settle();
  click(document.querySelector(".md-plus-settings-btn"));

  const modal = document.querySelector(".md-plus-settings-modal");
  const semanticSelect = modal.querySelector('option[value="semantic"]').parentElement;
  assert.deepEqual(
    [...semanticSelect.options].map((option) => option.textContent),
    ["源码优先", "语义视图优先"],
  );
  semanticSelect.value = "semantic";
  click(modal.querySelector(".md-plus-settings-modal-primary"));

  assert.equal(JSON.parse(window.localStorage.getItem("dsh-md-plus-settings")).semanticDefaultView, "semantic");
  assert.equal(block.getAttribute("data-md-plus-semantic"), "on", "保存后当前块应立即切换");
});

function mockViewport(t) {
  const original = window.IntersectionObserver;
  const targets = new Set();
  let observer;
  window.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      observer = this;
    }
    observe(target) { targets.add(target); }
    unobserve(target) { targets.delete(target); }
    disconnect() { targets.clear(); }
  };
  t.after(() => { window.IntersectionObserver = original; });
  return {
    targets,
    enter(target) { observer.callback([{ target, isIntersecting: true }], observer); },
  };
}

test("默认 diff 滚入时才生成，使用最新正文并尊重手动选择", async (t) => {
  const observer = mockViewport(t);
  window.localStorage.setItem("dsh-md-plus-settings", JSON.stringify({ semanticDefaultView: "semantic" }));
  const [dispose] = mount({ preserveStorage: true });
  t.after(dispose);
  const first = makeBlock("diff", "@@ -1 +1 @@\n-a\n+b");
  const later = makeBlock("patch", "+old");
  const manual = makeBlock("diff", "+manual");
  document.body.append(first, later, manual);
  await settle();

  assert.equal(document.querySelectorAll(".md-plus-semantic-diff").length, 0);
  assert.ok(observer.targets.has(first));
  observer.enter(first);
  assert.equal(first.querySelectorAll(".md-plus-diff-line").length, 2);
  assert.equal(later.hasAttribute("data-md-plus-semantic"), false);
  later.querySelector("code").textContent = "+latest";
  await settle();
  assert.equal(later.querySelectorAll(".md-plus-semantic-diff").length, 0);
  observer.enter(later);
  assert.match(later.querySelector(".md-plus-diff-line").textContent, /latest/);

  const toggle = manual.querySelector(".md-plus-semantic-toggle");
  click(toggle);
  assert.ok(manual.querySelector(".md-plus-semantic-diff"));
  click(toggle);
  observer.enter(manual);
  assert.equal(manual.getAttribute("data-md-plus-semantic"), "off");
  assert.equal(observer.targets.size, 0);
});

test("从设置启用默认 diff 时延迟生成，取消、移除和卸载后旧回调无效", async (t) => {
  const observer = mockViewport(t);
  const [dispose] = mount();
  const pending = makeBlock("diff", "+one");
  const removed = makeBlock("diff", "+two");
  document.body.append(pending, removed);
  await settle();
  const selectDefault = (value) => {
    click(document.querySelector(".md-plus-settings-btn"));
    const modal = document.querySelector(".md-plus-settings-modal");
    modal.querySelector('option[value="semantic"]').parentElement.value = value;
    click(modal.querySelector(".md-plus-settings-modal-primary"));
  };
  selectDefault("semantic");
  assert.equal(pending.querySelectorAll(".md-plus-semantic-diff").length, 0);
  assert.equal(observer.targets.size, 2);
  removed.remove();
  await settle();
  assert.equal(observer.targets.has(removed), false);
  selectDefault("source");
  assert.equal(observer.targets.size, 0);
  observer.enter(pending);
  assert.equal(pending.querySelectorAll(".md-plus-semantic-diff").length, 0);
  selectDefault("semantic");
  assert.ok(observer.targets.has(pending));
  dispose();
  assert.equal(observer.targets.size, 0);
  observer.enter(pending);
  assert.equal(pending.querySelectorAll(".md-plus-semantic-diff").length, 0);
});

test("Mermaid 块不出现语义视图按钮", async () => {
  mount();
  const block = makeBlock("mermaid", "flowchart LR\n A --> B");
  document.body.appendChild(block);
  await settle();
  assert.equal(block.querySelector(".md-plus-semantic-toggle"), null);
});

test("卸载时摘掉语义视图容器和属性", async () => {
  const effects = mount();
  const block = makeBlock("json", '{"a":1}');
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));
  assert.ok(block.querySelector(".md-plus-semantic-json"));

  effects[0]();
  assert.equal(document.querySelectorAll(".md-plus-semantic").length, 0);
  assert.equal(block.hasAttribute("data-md-plus-semantic"), false);
  assert.equal(block.hasAttribute("data-md-plus-semantic-manual"), false);
});

test("语义视图样式作用域和暗色变量都在", async () => {
  mount();
  await settle();
  const css = stylesheet();
  assert.match(css, /\[data-md-plus-semantic="on"\] > \[data-code-block-content\] pre\{display:none\}/);
  assert.match(css, /md-plus-icon-semantic/);
  assert.match(css, /body\[data-ds-dark-theme\] \.md-plus-semantic\{--md-plus-tbl-line:#2f2f2f/);
  assert.match(css, /\.md-plus-semantic-table td\{[^}]*text-align:center/);
  assert.match(css, /\.md-plus-semantic-number\{text-align:center/);
});

async function openView(lang, code) {
  mount();
  const block = makeBlock(lang, code);
  document.body.appendChild(block);
  await settle();
  click(block.querySelector(".md-plus-semantic-toggle"));
  return block.querySelector(".md-plus-semantic");
}

test("JSON 大数组按需展开，追加页保留已展开的子树及末项", async () => {
  const data = Array.from({ length: 201 }, (_, i) => [i, i + 1, i + 2]);
  const view = await openView("json", JSON.stringify(data));
  const list = view.querySelector(".md-plus-json-children");
  assert.equal(list.querySelectorAll(".md-plus-json-node").length, 100);
  click(list.querySelector(".md-plus-json-toggle"));
  const first = list.querySelector(".md-plus-json-number");
  assert.equal(first.textContent, "0");
  click(list.querySelector(".md-plus-semantic-more"));
  click(list.querySelector(".md-plus-semantic-more"));
  assert.equal(list.children.length, 201);
  assert.ok(first.isConnected);
  click(list.lastElementChild.querySelector(".md-plus-json-toggle"));
  assert.deepEqual([...list.lastElementChild.querySelectorAll(".md-plus-json-number")].map(n => n.textContent), ["200", "201", "202"]);
});

test("不规则 CSV 末行的宽度不放大首页，追加后保留空字段和数字列", async () => {
  const view = await openView("csv", "value\n" + "1\n".repeat(200) + "2" + ",".repeat(20) + "end");
  assert.equal(view.querySelectorAll("tbody td").length, 200);
  click(view.querySelector(".md-plus-semantic-more"));
  const row = view.querySelector("tbody").lastElementChild;
  assert.equal(row.cells.length, 21);
  assert.equal(row.cells[20].textContent, "end");
  assert.ok(row.cells[0].classList.contains("md-plus-semantic-number"));
  assert.equal(view.querySelectorAll(".md-plus-semantic-more").length, 0);
});

test("筛选日志追加后加载更多仍在最后，切换筛选重置页码", async () => {
  const view = await openView("log", "INFO start\n" + "ERROR x\n".repeat(2001));
  const body = view.querySelector(".md-plus-semantic-log-body");
  const buttons = view.querySelectorAll(".md-plus-semantic-actions button");
  click(buttons[1]);
  const more = body.querySelector(".md-plus-semantic-more");
  click(more);
  assert.equal(body.querySelectorAll(".md-plus-log-line").length, 2000);
  assert.ok(body.lastElementChild === more);
  click(more);
  assert.equal(body.lastElementChild.querySelector(".md-plus-log-number").textContent, "2002");
  assert.equal(body.querySelectorAll(".md-plus-semantic-more").length, 0);
  click(buttons[3]);
  assert.equal(body.children.length, 1);
  assert.equal(body.querySelector(".md-plus-log-number").textContent, "1");
});

test("长 diff 两种布局均分页，跨页配对、分段、行号和统计完整", async () => {
  const changes = ["@@ -1,1100 +1,1100 @@", ...Array(1100).fill("-old"), ...Array(1100).fill("+new"),
    "@@ -2000 +2000 @@", " tail"];
  const view = await openView("diff", changes.join("\n"));
  const body = view.querySelector(".md-plus-semantic-diff-body");
  const [unified, split] = view.querySelectorAll(".md-plus-semantic-actions button");
  const loadAll = () => {
    for (let i = 0; i < 6 && body.querySelector(".md-plus-semantic-more"); i++) click(body.querySelector(".md-plus-semantic-more"));
    assert.equal(body.querySelectorAll(".md-plus-semantic-more").length, 0);
  };
  assert.ok(body.querySelectorAll(".md-plus-diff-line").length <= 1000);
  assert.match(view.querySelector(".md-plus-diff-stat").textContent, /\+1100 −1100/);
  const first = body.querySelector(".md-plus-diff-line");
  click(unified);
  assert.ok(first.isConnected);
  loadAll();
  assert.equal(body.querySelectorAll(".md-plus-diff-line").length, 2201);
  click(split);
  assert.ok(body.querySelectorAll(".md-plus-semantic-more").length);
  loadAll();
  const rows = body.querySelectorAll(".md-plus-diff-split-row");
  assert.equal(rows.length, 1101);
  assert.equal(body.querySelectorAll(".md-plus-diff-hunk-header").length, 2);
  assert.deepEqual([...rows[1099].querySelectorAll(".md-plus-diff-num")].map(n => n.textContent), ["1100", "1100"]);
  assert.equal(rows[1100].querySelector(".md-plus-diff-text").textContent, "tail");
});

test("超宽 TSV 分页可续接表头和数据行，不丢字段也不留空页", async () => {
  const wide = "x\t".repeat(5000);
  const view = await openView("tsv", wide + "header\n" + wide + "last");
  const more = view.querySelector(".md-plus-semantic-more");
  const header = view.querySelector("thead tr");
  assert.equal(header.cells.length, 5000);
  click(more);
  assert.equal(header.cells[5000].textContent, "header");
  const row = view.querySelector("tbody tr");
  assert.equal(row.cells.length, 4999);
  click(more);
  assert.equal(row.cells[5000].textContent, "last");
  assert.equal(view.querySelectorAll("tr").length, 2);
  assert.equal(view.querySelectorAll(".md-plus-semantic-more").length, 0);
});

test("语义视图的语言改为普通代码时撤掉旧内容", async () => {
  const view = await openView("json", '{"before":42}');
  const block = view.closest(".md-code-block");
  block.querySelector("._infostring_x").textContent = "js";
  block.querySelector("pre code").textContent = "const after = 42";
  await settle();
  assert.equal(view.isConnected, false);
  assert.equal(block.hasAttribute("data-md-plus-semantic"), false);
  assert.equal(block.hasAttribute("data-md-plus-semantic-manual"), false);
});
