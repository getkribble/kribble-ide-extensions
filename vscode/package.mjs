import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const [engineFolder] = process.argv.slice(2)
if (!engineFolder) throw new Error('usage: node package.mjs <folder of the engine>, such as ../../kribble-web/dist/engine')

const isWindows = process.platform === 'win32'
const extensionFolder = join(import.meta.dirname, 'dist/extension')
const packageFile = join(import.meta.dirname, 'dist/kribble-vscode.vsix')

rmSync(extensionFolder, { recursive: true, force: true })
rmSync(packageFile, { force: true })
mkdirSync(extensionFolder, { recursive: true })
copyExtension()
packExtension()

function copyExtension() {
  for (const file of ['extension.js', 'preview.js', 'icon.png', 'package.json', 'pnpm-lock.yaml', 'README.md']) {
    copyFileSync(join(import.meta.dirname, file), join(extensionFolder, file))
  }
  copyFileSync(join(import.meta.dirname, '../LICENSE'), join(extensionFolder, 'LICENSE'))
  // Only Word documents and the live page need the rest of the engine. The preview has the fonts of the live page.
  for (const entry of ['bin', 'live-page/files', 'vscode-preview', 'editor-grammars', 'LICENSE', 'third-party-licenses.md']) {
    cpSync(join(engineFolder, entry), join(extensionFolder, 'engine', entry), { recursive: true })
  }

  // Real folders, because a package can't have pnpm's links.
  const options = ['--prod', '--frozen-lockfile', '--ignore-workspace', '--node-linker=hoisted']
  execFileSync('pnpm', ['install', ...options], { cwd: extensionFolder, stdio: 'inherit', shell: isWindows })
  rmSync(join(extensionFolder, 'pnpm-lock.yaml'))
}

function packExtension() {
  const vsce = join(import.meta.dirname, 'node_modules/@vscode/vsce/vsce')
  execFileSync(process.execPath, [vsce, 'package', '--out', packageFile], { cwd: extensionFolder, stdio: 'inherit' })
}
