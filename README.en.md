# dsh-md-plus

[简体中文](./README.md) · [English](./README.en.md)

[![npm version](https://img.shields.io/npm/v/dsh-md-plus.svg)](https://www.npmjs.com/package/dsh-md-plus) · [MIT License](./LICENSE) · [Changelog](./CHANGELOG.md)

dsh-md-plus is a Markdown reading enhancement plugin for DeepSeek Harness (DSH) on the web and desktop. View JSON trees, filter logs, compare code changes, export Mermaid diagrams, or copy tables directly in chat. The plugin adjusts how content is displayed while preserving the original Markdown parsing results.

[Quick install](#quick-install) · [Features](#features) · [Usage](#usage) · [Compatibility and limitations](#compatibility-and-limitations) · [Uninstall](#uninstall) · [Development](#development)

## Preview

[View the full feature gallery](https://josephhy.github.io/dsh-md-plus/docs/showcase/)

<details>
<summary>Expand the full-length preview of code blocks, tables, and Mermaid diagrams</summary>

[![dsh-md-plus display preview](https://josephhy.github.io/dsh-md-plus/docs/preview.png)](https://josephhy.github.io/dsh-md-plus/docs/showcase/)

</details>

## Quick install

Run the following command in a terminal where `dsh` is available to install the plugin into the DSH desktop app's `desktop` profile. The npm package includes the built files. See [Compatibility and limitations](#compatibility-and-limitations) for version requirements.

```powershell
dsh plugin --profile desktop add dsh-md-plus
```

To install from GitHub, replace the package name at the end of the command with `github:JosephHy/dsh-md-plus`.

If the desktop app has pinned the version to `^0.6.0`, [uninstall the old version](#uninstall) before reinstalling to upgrade to `0.7.x`.

## Features

| Feature | What you can do in chat |
| --- | --- |
| Code blocks | Toggle line wrapping, copy source code, and download files. DSH handles highlighting for its built-in languages. The plugin adds highlighting for other supported languages it can identify. |
| Semantic views | Expand or collapse JSON trees, display CSV / TSV as tables, filter logs by level, and view diffs in unified or split mode. |
| Mermaid | Render automatically or manually, switch between four color themes, zoom, view fullscreen, copy diagram source, and export SVG / PNG. |
| Markdown tables | Scroll horizontally, freeze the first few rows or columns, and copy as CSV, TSV, Markdown, or rich text. |
| Long content folding | Automatically fold code blocks, tables, and diagrams that exceed the configured height. Expand or collapse them individually or in bulk. |
| Image zoom | On DSH versions without native image previews, click an image in the message body to enlarge it. Press Esc or click the overlay to close it. |
| Settings panel | Adjust the code font size, default views, Mermaid rendering mode and theme, frozen rows and columns, and fold thresholds. Export or import settings files. |

## Usage

Click the gear in the bottom-right corner of the chat page to open “Markdown+ settings”. The interface supports Chinese and English. Click “Save” after making changes to store your settings locally. To use the same configuration in another browser or on another device, use “Export settings”, then “Import settings” on the destination device.

### Switch between source and semantic views

Code blocks display source code by default. For blocks labeled `json`, `csv`, `tsv`, `log`, `diff`, or `patch`, click “Switch semantic view / source” at the top to see the corresponding view. For longer content, click “Show more” to continue reading.

To open semantic views by default, select “Semantic view first” under “Default semantic view”.

### View and export Mermaid diagrams

`mermaid` code blocks render automatically by default. Set “Mermaid rendering” to “Manual” and save to close the diagrams on the current page. Click “Render diagram” on a code block to render it individually, or “Close diagram” to return to the source. Closed diagrams stay closed when you switch themes.

Click “Fullscreen”, then use the mouse wheel to zoom, drag to pan, and double-click to fit the entire diagram. Press Esc to exit. The fullscreen toolbar provides “Download SVG” and “Download PNG”.

### Read long tables and code

- Tables freeze the first row by default, while columns scroll with the content. To keep row labels visible, set “Freeze columns” to `1`. Choose a copy format in the top-right corner of the table. TSV is an option when pasting into a spreadsheet.
- Under “Fold thresholds” in settings, set the height in pixels for code blocks, tables, and diagrams individually. Enter `0` to disable automatic folding for that content type. Use “Expand all” or “Collapse all” to adjust content across the current page.

## Compatibility and limitations

- The plugin declares support for DSH versions `>=0.2.1-rc.4 <0.4.0`. Its integration with the code block component in DSH `0.3.0-rc.3` has been verified in a browser, and style adaptations for 0.2.x are retained. Updates to DSH may require corresponding plugin changes.
- When a code block has no language label, or DSH provides no recognizable language information, the plugin can only try to detect Mermaid from the content. It cannot add highlighting or enable semantic views for other content.
- When the source of a single code block exceeds 512K (524,288) characters, the semantic view displays “Content is too large; view the source instead”. Click the toggle button at the top to return to the source.
- In Mermaid 12's `usecase-beta` and `agentflow-beta` diagrams, identifiers may contain only English letters, digits, and underscores. Put Chinese text in labels, for example `actor Customer("用户")`.
- Syntax highlighting and Mermaid components load on demand, so the first use may take a moment.
- If the browser cannot write rich text to the clipboard, tables are copied as plain text.
- When native image previews are available, DSH opens the images. The plugin's zoom feature applies only to images in the message body, excluding avatars, icons, and images inside code blocks or links.

## Uninstall

Run the following command to remove the plugin from the desktop app's `desktop` profile.

```powershell
dsh plugin --profile desktop remove dsh-md-plus
```

## Development

Development requires Node.js 22.19.0 or later. Run `npm install` in the repository root to install dependencies. The `prepare` script automatically builds `lib/`.

| Command | Purpose |
| --- | --- |
| `npm test` | Run host, client, semantic parser, and view tests using the existing build output. |
| `npm run build` | Regenerate the four files under `lib/`. |
| `npm run check` | Rebuild, check script syntax, and run tests. |
| `npm run smoke` | Rebuild and use Chrome to verify Mermaid rendering and PNG export. |

### Previews and screenshots

`scripts/preview.mjs` and `scripts/showcase.mjs` read theme and component styles from the DSH installation directory. If the app is packaged in `app.asar`, extract it first, then point `DSH_APP_DIR` to the app directory containing `node_modules`. Use `CHROME_PATH` to specify Chrome for previews, screenshots, and smoke tests.

- `npm run preview` builds first, then generates `preview.html` and `docs/preview.png`.
- `node scripts/preview.mjs` uses the existing `lib/` to generate `preview.html`. Then use `npm run shot` to capture the page as `docs/preview.png`.
- `node scripts/showcase.mjs` generates the interactive demo page at `docs/showcase.html`. The screenshot gallery's copy is maintained separately in `docs/showcase/index.html`.

### Publishing for maintainers only

Check the version in `package.json` and its corresponding “未发布” (unreleased) entry in the changelog, then use `npm run release:dry` to preview the release plan.

**`npm run release` writes the release date, commits all changes in the working tree (including `lib/`), creates a version tag, and pushes the current branch and tag.** Pushing a `v*` tag triggers GitHub Actions to publish the npm package.

## License and changelog

This project is licensed under the [MIT License](./LICENSE). See the [Changelog](./CHANGELOG.md) for features and fixes in each version.
