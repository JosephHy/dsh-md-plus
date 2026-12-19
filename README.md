# dsh-md-plus

给 DeepSeek Harness Web / Desktop 的 Markdown 阅读增强插件：重做代码块卡片、给 DSH 不认识的语言补语法高亮、给 JSON / CSV / 日志 / diff 代码块提供语义视图、自己渲染 mermaid 图形、重做表格样式并支持复制、图片点击放大，以及一个调整显示参数的设置面板。

[![dsh-md-plus 显示效果预览](https://josephhy.github.io/dsh-md-plus/docs/preview.png)](https://josephhy.github.io/dsh-md-plus/docs/showcase/)

## 功能

- **代码块**：统一成完整卡片，头部显示 `</>` 图标和语言名（无语言显示 `Plain text`），保留宿主原生的换行与复制按钮，并支持下载为文件；顶栏与卡片同色。
- **语义视图**：`json` 渲染成可折叠树，`csv` / `tsv` 渲染成表格，`log` 按级别着色并支持筛选，`diff` 支持单栏 / 并排；在代码块头部一键切换源码与语义视图，默认源码，也可在设置里改为默认语义视图。
- **Mermaid** 默认自动渲染。在右下角齿轮里把「Mermaid 渲染方式」改为「手动渲染」并保存，当前页面的图形会关闭，之后点击代码块上的「渲染图形」即可单独生成。两种模式下都能用「关闭图形」移除 SVG、回到源码，切换配色不会重新打开已关闭的图。
  支持复制图源、全屏查看（滚轮缩放、拖拽、双击适应、Esc 关闭）、四套配色，以及下载 SVG / PNG。
- **长内容折叠**：代码块、表格、图表超过阈值自动折叠，底部出现「展开 / 收起」，长日志和长表格不会撑满聊天。
- **表格**：浅色 / 深色两套样式，支持表内横向滚动；可按设置冻结前 N 行 / 前 M 列（默认冻结 1 行表头、0 列）；每张表上方右侧支持 CSV / TSV / Markdown / 富文本复制。
- **图片放大**：只在旧宿主没有原生预览按钮时兜底，点击图片打开暗色预览，Esc 或点遮罩关闭；新版 DSH 的原生预览、头像、图标、代码块和链接里的图片都不接管。
- **设置面板**：右下角齿轮可调 Mermaid 配色、渲染方式、图表默认视图、代码字号、表格冻结行数 / 列数和三类折叠阈值，也能一键全部展开 / 收起、导出 / 导入设置文件；阈值下方会注明按高度判断。设置存在 `localStorage`，界面文案跟随页面 `<html lang>` 切换中英文。

## 安装与卸载

```powershell
dsh plugin --profile desktop add dsh-md-plus      # 也可以用 github:JosephHy/dsh-md-plus
dsh plugin --profile desktop remove dsh-md-plus
```

## 开发

需要 Node.js ≥ 22.19。

```powershell
npm install       # 顺带跑 prepare → build
npm run build     # 产出 lib/ 下四个文件
npm run check     # 构建 + 语法检查 + 126 条测试（check 会先 build）
npm run release:dry # 维护者发版：先看 CHANGELOG 日期 + 提交 + tag + push 计划
npm run release   # 维护者发版：改 CHANGELOG 日期 + 提交 + 打 tag + 推送（tag 会触发 GitHub Actions 自动发 npm）
npm run preview   # 生成 preview.html（含真渲出来的 mermaid 图）
npm run shot      # 用 headless Chrome 把 preview.html 截成 docs/preview.png
npm run smoke     # 用本机 Chrome 验证 Mermaid 渲染和 PNG 导出（Chrome 路径可用 CHROME_PATH 覆盖）
```

`npm run preview` / `scripts/showcase.mjs` 需要读取 DSH 安装目录里的主题和前端资源；如果本机 DSH 是 `app.asar` 包，请先解包到目录，并把 `DSH_APP_DIR` 指向该目录。

## 已知限制

- 语义视图只按围栏语言触发（`json` / `csv` / `tsv` / `log` / `diff` / `patch`），不自动猜测没写语言的代码块；单块源码超过 512K 字符时不生成语义视图、显示「内容过大」提示，点代码块头部的语义视图按钮可切回源码。
- 当前按 DSH 0.2.2-rc.1 实测；头部语言名仍由宿主决定，不认识的围栏只显示占位文案「代码块」。插件会从宿主的 React fiber 里兜底读取真实语言，读不到时才退回正文嗅探；宿主改 React 结构后这条兜底可能失效。
- `DSH_LANGS` 是 DSH 语言表的快照（108 条）。宿主加语言后这份快照会落后，落后只会多一次无效处理，不会出现双份高亮。
- mermaid 12 的新图种（`usecase-beta`、`agentflow-beta`）标识符只认字母数字下划线，中文得写进标签：`actor Customer("用户")` 可以，`actor 用户` 会解析失败。
- 高亮约 6.4 MB、mermaid 约 5.0 MB，按需下载，第一次用到时多花约 100ms 解析。
- 依赖宿主 `.md-code-block`、`[data-code-block-content]`、`[data-code-block-banner]`、`data-streaming` 等钩子，以及 React fiber 里的 `lang`；DSH 改版后要同步调整 `src/client.js`。

目前只影响代码块（含语义视图）、mermaid、表格、正文图片和显示设置，不改 Markdown 的解析结果。

## 许可证

MIT，见 [LICENSE](./LICENSE)。
