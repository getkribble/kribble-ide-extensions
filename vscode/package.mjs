import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const engineFolder = process.argv[2] ?? join(import.meta.dirname, 'node_modules/@kribble/cli')
const isWindows = process.platform === 'win32'
const extensionFolder = join(import.meta.dirname, 'dist/extension')
const packageFile = join(import.meta.dirname, 'dist/kribble-vscode.vsix')

rmSync(extensionFolder, { recursive: true, force: true })
rmSync(packageFile, { force: true })
mkdirSync(extensionFolder, { recursive: true })
copyExtension()
packExtension()

function copyExtension() {
  const installFiles = ['pnpm-lock.yaml', 'pnpm-workspace.yaml']
  for (const file of ['extension.js', 'preview.js', 'icon.png', 'package.json', 'README.md', ...installFiles]) {
    copyFileSync(join(import.meta.dirname, file), join(extensionFolder, file))
  }
  copyFileSync(join(import.meta.dirname, '../LICENSE'), join(extensionFolder, 'LICENSE'))
  // Only Word documents and the live page need the rest of the engine. The preview has the fonts of the live page.
  for (const entry of ['bin', 'live-page/files', 'vscode-preview', 'editor-grammars', 'LICENSE', 'third-party-licenses.md']) {
    cpSync(join(engineFolder, entry), join(extensionFolder, 'engine', entry), { recursive: true })
  }

  // Real folders, because a package can't have pnpm's links.
  const options = ['--prod', '--frozen-lockfile', '--node-linker=hoisted']
  execFileSync('pnpm', ['install', ...options], { cwd: extensionFolder, stdio: 'inherit', shell: isWindows })
  for (const file of installFiles) rmSync(join(extensionFolder, file))
}

function packExtension() {
  const vsce = join(import.meta.dirname, 'node_modules/@vscode/vsce/vsce')
  execFileSync(process.execPath, [vsce, 'package', '--out', packageFile], { cwd: extensionFolder, stdio: 'inherit' })
}
