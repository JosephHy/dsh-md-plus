import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const modules = [
  process.env.DSH_APP_DIR,
  "D:/develops/DSH Desktop/resources/app",
  "D:/develops/DSH Desktop Beta/resources/app",
]
  .filter(Boolean)
  .map((dir) => join(dir, "node_modules/@deepseek-ai"))
  .find((dir) => existsSync(join(dir, "dsh-client-ui-theme/lib/client.js")));
if (!modules) throw new Error("找不到 DSH 应用目录，请用 DSH_APP_DIR 指定解包目录");

// DSH 0.3 的静态 CSS 模块
function bundledStyles(source, files) {
  return [...source.matchAll(/"(src\/[^"]+\.css)":\{text:context=>`([^`]*)`/g)]
    .filter(([, path]) => files.includes(path.split("/").at(-1)))
    .map(([, , text]) => text)
    .join("\n");
}

function legacyTheme(source) {
  const out = [];
  for (const match of source.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    if (!match[1].includes("--dsw-alias-")) continue;
    try {
      out.push(JSON.parse(match[0]));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return out.join("\n");
}

function legacyStyles() {
  const dir = join(modules, "dsh-web-frontend/dist/assets");
  const name = readdirSync(dir).find((file) => file.startsWith("index-") && file.endsWith(".css"));
  if (!name) throw new Error(`在 ${dir} 里找不到 index-*.css`);
  return readFileSync(join(dir, name), "utf8");
}

const theme = readFileSync(join(modules, "dsh-client-ui-theme/lib/client.js"), "utf8");
const primitives = join(modules, "dsh-client-ui-primitives/lib/client.js");
const componentCss = existsSync(primitives)
  ? bundledStyles(readFileSync(primitives, "utf8"), ["CodeBlock.module.css", "CodeCard.module.css", "MarkdownText.module.css"])
  : "";
const css = componentCss || legacyStyles();

const tokens = bundledStyles(theme, ["base.css", "design-platform.css", "gradient-shadow-text.css", "shiki.css"]);
export const themeCss = tokens.includes("--dsw-alias-") ? tokens : legacyTheme(theme);
if (!themeCss.includes("--dsw-alias-")) throw new Error("未找到 DSH 主题变量");
export const shellCss = componentCss || (css.match(/[^{}]+\{[^{}]*\}/g) ?? [])
  .filter((rule) => /md-code-block|md-table-wide|_(block|banner|bannerWrap|infostring|action|copyButton|content|plain|numbered|line|markdown|tableScroll|tableFill|linkIcon|image|imageAlt|fileMention)_[a-z0-9]+_\d+/.test(rule))
  .join("\n");

const classes = new Map();
const pattern = componentCss
  ? /\.(?<hash>[\w-]+)_(?<name>[A-Za-z]+)\b/g
  : /\._(?<name>[A-Za-z]+)_(?<hash>[a-z0-9]+)_\d+/g;
for (const match of css.matchAll(pattern)) {
  const { hash, name } = match.groups;
  if (!classes.has(hash)) classes.set(hash, new Map());
  classes.get(hash).set(name, match[0].slice(1));
}

function classModule(required) {
  const found = [...classes.values()].find((mod) => required.every((name) => mod.has(name)));
  if (!found) throw new Error(`当前 DSH 样式表里找不到含 ${required.join(" / ")} 的模块`);
  return found;
}

export const CB = classModule(["block", "bannerWrap", "copyButton", "content", "plain"]);
export const TB = classModule(["header", "heading", "language", "actions"]);
export const MD = classModule(["markdown", "tableScroll"]);
