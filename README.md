# dsh-md-plus

[简体中文](./README.md) · [English](./README.en.md)

[![npm 版本](https://img.shields.io/npm/v/dsh-md-plus.svg)](https://www.npmjs.com/package/dsh-md-plus) · [MIT 许可证](./LICENSE) · [更新日志](./CHANGELOG.md)

dsh-md-plus 是 DeepSeek Harness（DSH）Web 和桌面端的 Markdown 阅读增强插件。你可以在聊天中查看 JSON 树、筛选日志、对比代码差异、导出 Mermaid 图或复制表格。插件只调整显示方式，保留原有 Markdown 解析结果。

[快速安装](#快速安装) · [功能一览](#功能一览) · [使用指南](#使用指南) · [兼容性与限制](#兼容性与限制) · [卸载](#卸载) · [开发指南](#开发指南)

## 效果预览

[查看完整功能图集](https://josephhy.github.io/dsh-md-plus/docs/showcase/)

<details>
<summary>展开预览长图，查看代码块、表格和 Mermaid 图</summary>

[![dsh-md-plus 显示效果预览](https://josephhy.github.io/dsh-md-plus/docs/preview.png)](https://josephhy.github.io/dsh-md-plus/docs/showcase/)

</details>

## 快速安装

请在能运行 `dsh` 的终端中执行以下命令，将插件安装到 DSH 桌面端的 `desktop` 配置。npm 包已包含构建产物，版本要求见[兼容性与限制](#兼容性与限制)。

```powershell
dsh plugin --profile desktop add dsh-md-plus
```

从 GitHub 安装时，把命令末尾的包名换成 `github:JosephHy/dsh-md-plus`。

如果桌面端将版本锁定在 `^0.6.0`，升级到 `0.7.x` 时需先[卸载旧版](#卸载)，再重新安装。

## 功能一览

| 功能 | 在聊天中可以做什么 |
| --- | --- |
| 代码块 | 切换自动换行、复制源码、下载文件。DSH 负责内置语言的高亮，插件为能识别且支持的其他语言补充高亮。 |
| 语义视图 | 展开或折叠 JSON 树，将 CSV / TSV 显示为表格，按级别筛选日志，单栏或并排查看 Diff。 |
| Mermaid | 自动或手动渲染，切换四套配色，缩放、全屏查看、复制图源，导出 SVG / PNG。 |
| Markdown 表格 | 横向滚动，冻结前几行或前几列，复制为 CSV、TSV、Markdown 或富文本。 |
| 长内容折叠 | 代码块、表格、图表超过设定高度后自动折叠，可单独或批量展开、收起。 |
| 图片放大 | 在缺少原生图片预览的 DSH 版本中，点击正文图片放大，按 Esc 或点击遮罩关闭。 |
| 设置面板 | 调整代码字号、默认视图、Mermaid 渲染方式与配色、冻结行列和折叠高度，导出或导入设置文件。 |

## 使用指南

点击聊天页右下角的齿轮打开「Markdown+ 设置」。界面支持中文和英文。修改后点击「保存」，设置保存在本地。要在其他浏览器或设备上沿用配置，可先「导出设置」，再到目标设备「导入设置」。

### 切换源码与语义视图

代码块默认显示源码。对于标注了 `json`、`csv`、`tsv`、`log`、`diff` 或 `patch` 的代码块，点击顶部的「切换语义视图 / 源码」即可查看对应视图。内容较长时，点击「显示更多」继续阅读。

要默认打开语义视图，请在「语义视图默认显示」中选择「语义视图优先」。

### 查看和导出 Mermaid 图

`mermaid` 代码块默认自动渲染。将「Mermaid 渲染方式」改为「手动渲染」并保存后，当前页面的图形会关闭。点击某个代码块上的「渲染图形」即可单独生成，点击「关闭图形」可回到源码。切换配色时，已关闭的图形会保持关闭。

点击「全屏查看」后，用滚轮缩放、拖动平移、双击适应整图，按 Esc 退出。全屏工具栏提供「下载 SVG」和「下载 PNG」。

### 阅读长表格和代码

- 表格默认冻结首行，列随内容滚动。需要保留行名时，将「冻结列数」设为 `1`。在表格右上角选择复制格式，粘贴到电子表格时可选 TSV。
- 在设置的「长内容折叠阈值」中分别设置代码块、表格和图表的高度（像素），填 `0` 可关闭对应的自动折叠。用「全部展开」或「全部收起」批量调整当前页面。

## 兼容性与限制

- 插件声明的 DSH 版本范围为 `>=0.2.1-rc.4 <0.4.0`。已在浏览器中验证 DSH `0.3.0-rc.3` 的代码块组件，并保留对 0.2.x 的样式适配。DSH 改版后可能需要同步适配。
- 代码块缺少语言标记，或 DSH 未提供可识别的语言信息时，插件只能尝试根据正文识别 Mermaid，其他内容无法补充高亮或启用语义视图。
- 单个代码块的源码超过 512K（524,288）个字符时，语义视图会提示「内容过大，建议直接查看源码」。点击顶部的切换按钮即可返回源码。
- Mermaid 12 的 `usecase-beta` 和 `agentflow-beta` 图中，标识符只能使用英文字母、数字和下划线。中文请放在标签里，例如 `actor Customer("用户")`。
- 语法高亮和 Mermaid 组件按需加载，首次使用可能稍有延迟。
- 浏览器无法写入富文本剪贴板时，表格会按纯文本复制。
- 已有原生图片预览时由 DSH 打开图片。插件的放大功能仅适用于正文图片，头像、图标、代码块和链接中的图片除外。

## 卸载

运行以下命令从桌面端的 `desktop` 配置移除插件。

```powershell
dsh plugin --profile desktop remove dsh-md-plus
```

## 开发指南

开发需要 Node.js 22.19.0 或更高版本。在仓库根目录运行 `npm install` 安装依赖，`prepare` 会自动构建 `lib/`。

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行宿主、客户端、语义解析和视图测试，使用现有构建产物。 |
| `npm run build` | 重新生成 `lib/` 下的四个文件。 |
| `npm run check` | 重新构建，检查脚本语法并运行测试。 |
| `npm run smoke` | 重新构建，用 Chrome 验证 Mermaid 渲染与 PNG 导出。 |

### 预览与截图

`scripts/preview.mjs` 和 `scripts/showcase.mjs` 从 DSH 安装目录读取主题与组件样式。若应用打包在 `app.asar` 中，请先解包，将 `DSH_APP_DIR` 指向包含 `node_modules` 的应用目录。预览、截图和冒烟测试可通过 `CHROME_PATH` 指定 Chrome。

- `npm run preview` 先构建，再生成 `preview.html` 和 `docs/preview.png`。
- `node scripts/preview.mjs` 使用现有 `lib/` 生成 `preview.html`，随后用 `npm run shot` 将页面截为 `docs/preview.png`。
- `node scripts/showcase.mjs` 生成交互演示页 `docs/showcase.html`。截图图集的文案在 `docs/showcase/index.html` 中单独维护。

### 仅供维护者发布

先核对 `package.json` 版本和更新日志中对应的「未发布」条目，用 `npm run release:dry` 预览发布计划。

**`npm run release` 会写入发布日期，提交工作区的所有变动（包括 `lib/`），创建版本标签并推送当前分支和标签。** 推送 `v*` 标签会触发 GitHub Actions 发布 npm 包。

## 许可证与更新日志

项目采用 [MIT 许可证](./LICENSE)。各版本的功能和修复见[更新日志](./CHANGELOG.md)。
