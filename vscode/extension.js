const vscode = require('vscode')
const { LanguageClient, TransportKind } = require('vscode-languageclient/node')
const { createPreview } = require('./preview')

const pageSelector = { language: 'markdown', scheme: 'file' }

/** @type {LanguageClient} */
let client

/**
 * The engine's last answer for each page. A cell is everything between two pipes,
 * and the second row of a table has the dashes.
 * @typedef {{ from: number, to: number }} Cell
 * @typedef {{ kind: string, level: number, from: number, to: number }} SyntaxRange
 * @typedef {{ alignments: string[], rows: Cell[][] }} Table
 * @type {WeakMap<vscode.TextDocument, { stretches: SyntaxRange[], tables: Table[] }>}
 */
const readPages = new WeakMap()

// ---- styles ----

const mutedColour = new vscode.ThemeColor('descriptionForeground')
const linkColour = new vscode.ThemeColor('textLink.foreground')
const codeBackground = new vscode.ThemeColor('textCodeBlock.background')
const calloutBackground = new vscode.ThemeColor('textBlockQuote.background')

/**
 * VS Code has no setting for the size of text or for hiding it. It passes textDecoration on as CSS, so more properties
 * can follow it.
 */
function withCSS(css) {
  return { textDecoration: `none; ${css}` }
}

/**
 * VS Code counts characters to place backgrounds and underlines, which is wrong when some are hidden or larger. It
 * measures them instead when a style has a letter spacing.
 */
const MEASURED = { letterSpacing: '0px' }

/** Headings have a style for each level, and markup can be hidden. */
const styleOptions = {
  hidden: { ...MEASURED, ...withCSS('display: none') },
  markup: { color: mutedColour },
  heading1: { ...MEASURED, fontWeight: '700', ...withCSS('font-size: 1.35em') },
  heading2: { ...MEASURED, fontWeight: '700', ...withCSS('font-size: 1.2em') },
  heading3: { fontWeight: '700' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  strike: { textDecoration: 'line-through' },
  // Part of the text itself, because VS Code would draw the background from the hidden backtick on.
  code: withCSS('background: var(--vscode-textCodeBlock-background); border-radius: 3px'),
  'code-block': { backgroundColor: codeBackground, isWholeLine: true },
  link: { color: linkColour },
  quote: { color: mutedColour },
  callout: { backgroundColor: calloutBackground, isWholeLine: true },
  block: { isWholeLine: true, borderWidth: '0 0 0 2px', borderStyle: 'solid', borderColor: linkColour },
  'block-open': { color: mutedColour },
  'block-close': { color: mutedColour },
  'table-header': { fontWeight: '700' },
  'table-line': { color: mutedColour },
  'table-gap': {}, // each range has its own text
  drawing: {}, // each range has its own picture
}
const smallestHeadingStyle = 3

const decorations = {}
for (const [name, options] of Object.entries(styleOptions)) {
  decorations[name] = vscode.window.createTextEditorDecorationType(options)
}

function styleNameOf(syntaxRange) {
  if (syntaxRange.kind === 'part') return 'heading3'
  if (syntaxRange.kind === 'heading') return `heading${Math.min(syntaxRange.level, smallestHeadingStyle)}`
  return syntaxRange.kind
}

// ---- pages ----

async function updatePage(document) {
  if (document.languageId !== 'markdown') return

  await readPage(document)
  for (const editor of vscode.window.visibleTextEditors) {
    if (editor.document !== document) continue
    applyStyles(editor)
    await updateLargeDrawing(editor)
  }
}

async function readPage(document) {
  const requestedVersion = document.version
  const answer = await client.sendRequest('page/read', { textDocument: { uri: document.uri.toString() } })
  // When the page has changed in the meantime, a newer answer follows.
  if (document.version === requestedVersion) readPages.set(document, answer)
}

function applyStyles(editor) {
  const { document } = editor
  const page = readPages.get(document)
  if (!page) return

  const hidesMarkup = vscode.workspace.getConfiguration('pages').get('hideMarkup')
  const rangesByStyle = {}
  for (const name in decorations) rangesByStyle[name] = []

  for (const syntaxRange of page.stretches) {
    const range = toEditorRange(document, syntaxRange)
    const isHidden = syntaxRange.kind === 'markup' && hidesMarkup && !isOnCursorLine(editor, range)
    const styleName = isHidden ? 'hidden' : styleNameOf(syntaxRange)
    if (styleName !== 'drawing') rangesByStyle[styleName]?.push(range) // some kinds have no style
  }
  const hiddenMarkup = hidesMarkup ? page.stretches.filter(({ kind }) => kind === 'markup') : []
  for (const table of page.tables) styleTable(editor, table, hiddenMarkup, rangesByStyle)

  for (const name in decorations) {
    if (name !== 'drawing') editor.setDecorations(decorations[name], rangesByStyle[name])
  }
}

function toEditorRange(document, syntaxRange) {
  return new vscode.Range(document.positionAt(syntaxRange.from), document.positionAt(syntaxRange.to))
}

function isOnCursorLine(editor, range) {
  return editor.selections.some(
    (selection) => selection.start.line <= range.end.line && selection.end.line >= range.start.line,
  )
}

// ---- tables ----

/** Aligning a wider table would push its columns out of the window. */
const MAX_ALIGNED_WIDTH = 160

/**
 * Aligns the columns with spaces that are only shown. The row with the cursor shows its markup and may stick out,
 * because the other rows must not move.
 */
function styleTable(editor, table, hiddenMarkup, rangesByStyle) {
  const { document } = editor
  const toCell = (cell) => ({
    ...cell,
    range: toEditorRange(document, cell),
    width: measureText(document, cell, hiddenMarkup),
  })
  const rows = table.rows.map((row) => row.map(toCell))

  const columnWidths = []
  for (const row of rows) {
    if (row === rows[1]) continue // dashes are repeated as needed
    row.forEach(({ width }, column) => (columnWidths[column] = Math.max(columnWidths[column] ?? 0, width)))
  }
  const tableWidth = columnWidths.reduce((sum, width) => sum + width + 1, 1)
  const isAligned = tableWidth <= MAX_ALIGNED_WIDTH

  rows.forEach((row, rowIndex) => {
    if (row.length === 0) return
    if (rowIndex === 0) rangesByStyle['table-header'].push(...row.map(({ range }) => range))
    rangesByStyle['table-line'].push(...(rowIndex === 1 ? [getLine(document, row[0])] : getPipes(document, row)))
    if (!isAligned) return

    row.forEach((cell, column) => {
      const missing = columnWidths[column] - cell.width
      if (missing <= 0) return
      const gaps = rowIndex === 1
        ? [createDashes(document, cell, missing)]
        : createSpaces(cell, missing, table.alignments[column])
      rangesByStyle['table-gap'].push(...gaps)
    })
  })
}

/** In characters, without the hidden markup. Emoji and CJK count as two. */
function measureText(document, { from, to }, hiddenMarkup) {
  let text = document.getText(toEditorRange(document, { from, to }))
  const markup = hiddenMarkup.filter((range) => range.from >= from && range.to <= to)
  for (const range of markup.reverse()) text = text.slice(0, range.from - from) + text.slice(range.to - from)

  const characters = [...text.replace(/\p{M}|\u200d|\ufe0f/gu, '')]
  const wideCharacters = characters.filter((character) =>
    /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uff00-\uff60]/u.test(character))
  return characters.length + wideCharacters.length
}

function getLine(document, cell) {
  return document.lineAt(document.positionAt(cell.from)).range
}

function getPipes(document, row) {
  const line = getLine(document, row[0])
  const edges = [line.start, ...row.flatMap(({ range }) => [range.start, range.end]), line.end]
  const pipes = []
  for (let i = 0; i < edges.length; i += 2) pipes.push(new vscode.Range(edges[i], edges[i + 1]))
  return pipes
}

function createSpaces({ range }, count, alignment) {
  const countBefore = { right: count, center: Math.floor(count / 2) }[alignment] ?? 0
  return [createGap(range.start, ' '.repeat(countBefore)), createGap(range.end, ' '.repeat(count - countBefore))]
}

/** Adds the dashes behind the first one, so that a colon stays in place. */
function createDashes(document, { range }, count) {
  const firstDash = document.offsetAt(range.start) + document.getText(range).indexOf('-')
  return createGap(document.positionAt(firstDash + 1), '-'.repeat(count))
}

function createGap(position, text) {
  const contentText = text.replaceAll(' ', '\u00a0') // CSS collapses normal spaces
  return { range: new vscode.Range(position, position), renderOptions: { after: { contentText, color: mutedColour } } }
}

// ---- drawings ----

const SHOW_COMMAND = 'pages.showDrawing'

/**
 * VS Code gives a hover at least this size and scrolls what doesn't fit. The line below the picture and the edges take
 * some of it.
 */
const SMALLEST_HOVER = { width: 720, height: 250 }
const HOVER_SHARE_OF_EDITOR = 1 / 4
const HOVER_EDGES = 50

/** In pixels. */
const LARGE_DRAWING_PADDING = 12

/** For the side bar, line numbers and scroll bar. An extension can't read the width of the editor. */
const WIDTH_AROUND_TEXT = 420

async function provideHover(document, position) {
  const drawing = findDrawing(document, document.offsetAt(position))
  if (!drawing) return undefined
  const { svg, width, height } = await draw(document, drawing)
  if (!svg) return undefined

  const editor = vscode.window.visibleTextEditors.find((other) => other.document === document)
  const editorHeight = editor ? countVisibleLines(editor) * getLineHeight(document) : 0
  const maxHeight = Math.max(SMALLEST_HOVER.height, editorHeight * HOVER_SHARE_OF_EDITOR) - HOVER_EDGES
  const scale = Math.min(1, SMALLEST_HOVER.width / width, maxHeight / height)
  const size = `width=${Math.floor(width * scale)},height=${Math.floor(height * scale)}`
  const command = `command:${SHOW_COMMAND}?${encodeURIComponent(JSON.stringify([position.line]))}`
  const text = new vscode.MarkdownString(`![drawing](${toDataAddress(svg)}|${size})\n\n[Show it larger](${command})`)
  text.isTrusted = { enabledCommands: [SHOW_COMMAND] }
  return new vscode.Hover(text, toEditorRange(document, drawing))
}

/** Moves the cursor into the drawing, which makes updateLargeDrawing show it. */
async function showDrawing(line) {
  const editor = vscode.window.activeTextEditor
  if (!editor) return
  const position = editor.document.lineAt(line).range.end
  editor.selection = new vscode.Selection(position, position)
}

/**
 * Shows the drawing at the cursor beside its text, as large as fits. The CSS puts it on top of the text, because an
 * extension gets no other place in the editor.
 */
async function updateLargeDrawing(editor) {
  const { document } = editor
  const drawing = findDrawing(document, document.offsetAt(editor.selection.active))
  const picture = drawing && await draw(document, drawing)
  if (!picture?.svg) {
    editor.setDecorations(decorations.drawing, [])
    return
  }

  const range = toEditorRange(document, drawing)
  const firstVisibleLine = editor.visibleRanges[0].start.line
  const anchorLine = Math.max(range.start.line, firstVisibleLine)
  if (anchorLine > range.end.line) return // above the window

  const lineHeight = getLineHeight(document)
  const linesOfDrawing = document.getText(range).split('\n')
  const longestLine = Math.max(...linesOfDrawing.map((line) => line.length))
  const editorHeight = (countVisibleLines(editor) - 1) * lineHeight
  const edges = 2 * LARGE_DRAWING_PADDING
  const height = Math.min(picture.height + edges, editorHeight)
  const width = (height - edges) * (picture.width / picture.height) + edges
  // Near the end of the window, the drawing starts above the first line.
  const top = Math.min(0, editorHeight - height - (anchorLine - firstVisibleLine) * lineHeight)

  const css = `
    position: absolute; z-index: 1; box-sizing: border-box; pointer-events: none;
    top: ${top}px; left: ${longestLine + 4}ch; aspect-ratio: ${width} / ${height};
    width: min(${width}px, max(100vw - ${longestLine + 4}ch - ${WIDTH_AROUND_TEXT}px, 240px));
    border: 1px solid var(--vscode-editorHoverWidget-border); border-radius: 6px;
    background: url("${toDataAddress(picture.svg)}") center / contain no-repeat content-box,
      var(--vscode-editorHoverWidget-background);
    padding: ${LARGE_DRAWING_PADDING}px`
  const end = document.lineAt(anchorLine).range.end
  const renderOptions = { after: { contentText: '', ...withCSS(css.replace(/\s+/g, ' ')) } }
  editor.setDecorations(decorations.drawing, [{ range: new vscode.Range(end, end), renderOptions }])
}

function countVisibleLines(editor) {
  return editor.visibleRanges.reduce((sum, { start, end }) => sum + end.line - start.line + 1, 0)
}

/** In pixels. As in VS Code's settings, a small number is a multiple of the font size. */
function getLineHeight(document) {
  const { lineHeight, fontSize } = vscode.workspace.getConfiguration('editor', document)
  const usualFactor = process.platform === 'darwin' ? 1.5 : 1.35
  return Math.round(lineHeight >= 8 ? lineHeight : fontSize * (lineHeight || usualFactor))
}

function toDataAddress(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

function findDrawing(document, offset) {
  const syntaxRanges = readPages.get(document)?.stretches ?? []
  return syntaxRanges.find(({ kind, from, to }) => kind === 'drawing' && from <= offset && offset <= to)
}

function draw(document, drawing) {
  const { info, text } = parseCodeBlock(document.getText(toEditorRange(document, drawing)))
  return drawCode(info, text)
}

/** `info` is the text after the fence, such as "diagram class". */
function drawCode(info, text) {
  const [language, ...nameWords] = info.split(/\s+/)
  return client.sendRequest('page/draw', { language, name: nameWords.join(' '), text, theme: isDark() ? 'dark' : 'light' })
}

function isDark() {
  const { Dark, HighContrast } = vscode.ColorThemeKind
  return [Dark, HighContrast].includes(vscode.window.activeColorTheme.kind)
}

/** The source includes the fences. */
function parseCodeBlock(source) {
  const lines = source.split(/\r?\n/)
  const info = lines[0].replace(/^\s*[`~]+/, '').trim()
  return { info, text: lines.slice(1, -1).join('\n') }
}

// ---- the extension ----

exports.activate = async (context) => {
  // The engine bundled by package.mjs, or the configured one. It runs with VS Code's Node.
  const module = vscode.workspace.getConfiguration('pages').get('engine') || context.asAbsolutePath('engine/bin/engine.mjs')
  const server = { module, args: ['lsp'], transport: TransportKind.stdio }
  client = new LanguageClient('pages', 'Pages', server, { documentSelector: [pageSelector] })
  const [extendMarkdownIt] = await Promise.all([createPreview(context, isDark), client.start()])

  const { workspace, window, languages, commands } = vscode
  context.subscriptions.push(
    ...Object.values(decorations),
    workspace.onDidOpenTextDocument(updatePage),
    workspace.onDidChangeTextDocument((event) => updatePage(event.document)),
    workspace.onDidChangeConfiguration(() => window.visibleTextEditors.forEach(applyStyles)),
    window.onDidChangeTextEditorSelection((event) => {
      applyStyles(event.textEditor)
      updateLargeDrawing(event.textEditor)
    }),
    window.onDidChangeTextEditorVisibleRanges((event) => updateLargeDrawing(event.textEditor)),
    window.onDidChangeVisibleTextEditors((editors) => editors.forEach((editor) => updatePage(editor.document))),
    window.onDidChangeActiveColorTheme(() => window.visibleTextEditors.forEach(updateLargeDrawing)),
    languages.registerHoverProvider(pageSelector, { provideHover }),
    commands.registerCommand(SHOW_COMMAND, showDrawing),
  )
  await Promise.all(window.visibleTextEditors.map((editor) => updatePage(editor.document)))
  return { extendMarkdownIt }
}

exports.deactivate = () => client?.stop()
