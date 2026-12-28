# Kribble IDE extensions

Editor extensions for [Kribble](https://getkribble.com) pages: markdown with tabs, steps, diagrams and charts.

| Folder | Editor |
| --- | --- |
| [`vscode/`](vscode/README.md) | VS Code |

## Overview

Each extension includes the Kribble engine and works without a Kribble server. The engine is a language server that provides error checking, completion and the rendered page. The extension connects it to the editor.

## Build

The engine is built in [`kribble-web`](https://github.com/getkribble/kribble-web). Clone it next to this repository, with the packages that its README names. Then:

```sh
cd kribble-web
node build.mjs engine # writes dist/engine

cd ../kribble-ide-extensions/vscode
pnpm install
node package.mjs ../../kribble-web/dist/engine # writes dist/kribble-vscode.vsix
```

Then, in `vscode/`:

| Command | Description |
| --- | --- |
| `code --install-extension dist/kribble-vscode.vsix --force` | Installs the extension |
| `node test/run.mjs <path of Code>` | Tests it in a VS Code with its own settings |

## Add an editor

The editor has to support the Language Server Protocol and panels that can display a web page.

1. Create a folder in this repository, with its own build and version.
2. Start `engine.mjs` with the argument `lsp` and connect the editor to it. This requires Node.js. Use the one that is included in the editor, as in the VS Code extension, or include the signed program from nodejs.org.
3. Style the text and display the live page, as the [language server documentation](https://github.com/getkribble/kribble-engine/blob/main/docs/language-server.md) describes.

Don't parse pages in the extension. Use the methods of the language server instead.

## Licence

[MIT](LICENSE)
