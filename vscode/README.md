# Kribble for VS Code

This extension adds support for [Kribble](https://getkribble.com) pages to VS Code: markdown with tabs, steps, cards, diagrams and charts. It works with any folder of markdown files and doesn't require a Kribble server.

## Features

- **Preview:** The built-in Markdown preview displays pages as they appear in Kribble, including interactive tabs and full-screen diagrams.
- **Editor styles:** Headings are larger, table columns are aligned, and markup is hidden except on the current line.
- **Syntax highlighting** for diagrams and charts.
- **Error checking:** Syntax errors and broken links are underlined.
- **Completion:** Type `:::` to insert a block, or start a link to select a page.

## Preview

Press `Ctrl+Shift+V` to open the preview, or `Ctrl+K V` to open it next to the editor. On macOS, use `Cmd` instead of `Ctrl`.

Kribble pages don't support HTML, so HTML tags are displayed as text. For folders with markdown files that contain HTML, such as the readme of a repository, disable the setting `pages.preview`.

The preview isn't available in VS Code's visual *Markdown Editor*, which can't be extended with custom blocks.

## Settings

| Setting | Description |
| --- | --- |
| `pages.preview` | Display blocks in the Markdown preview. Enabled by default |
| `pages.hideMarkup` | Hide markup on all lines except the current one. Enabled by default |
| `pages.engine` | Path to a different version of the Kribble engine. By default, the included one is used |

## Custom blocks

If your Kribble server has custom blocks, you can install them with the [command line](https://github.com/getkribble/kribble-web/blob/main/docs/command-line.md). It requires Node.js.

```sh
npm install -g @kribble/cli
kribble blocks install https://kribble.example.com
```

Restart VS Code afterwards.

## Support

To report an error or suggest an improvement, open an issue on [GitHub](https://github.com/getkribble/kribble-ide-extensions/issues).
