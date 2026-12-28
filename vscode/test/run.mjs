// Tests the extension that package.mjs has written to dist/extension.
//
//   node test/run.mjs <path of Code> [folder for screenshots]
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const [codePath, screenshotFolder] = process.argv.slice(2)
const testFolder = import.meta.dirname
const pagesFolder = join(testFolder, 'pages')
const temporaryFolder = mkdtempSync(join(tmpdir(), 'pages-test-'))

function writeSettings() {
  const settingsFolder = join(temporaryFolder, 'data/User')
  const settings = {
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'extensions.autoCheckUpdates': false,
    'security.workspace.trust.enabled': false,
    'workbench.startupEditor': 'none',
    'editor.minimap.enabled': false,
    'editor.occurrencesHighlight': 'off',
    'workbench.colorTheme': 'Default Dark Modern',
    'git.openRepositoryInParentFolders': 'never',
    // Would move the page and the text during a click.
    'markdown.preview.scrollPreviewWithEditor': false,
    'markdown.preview.scrollEditorWithPreview': false,
  }
  mkdirSync(settingsFolder, { recursive: true })
  writeFileSync(join(settingsFolder, 'settings.json'), JSON.stringify(settings))
}

function startCode() {
  const env = { ...process.env, KRIBBLE_BLOCKS: join(testFolder, 'blocks') }
  delete env.ELECTRON_RUN_AS_NODE // set in VS Code's own terminal, starts Node instead
  return _electron.launch({
    executablePath: codePath,
    env,
    timeout: 30000,
    args: [
      pagesFolder,
      join(pagesFolder, 'quests.md'),
      `--extensionDevelopmentPath=${resolve(testFolder, '../dist/extension')}`,
      `--user-data-dir=${join(temporaryFolder, 'data')}`,
      `--extensions-dir=${join(temporaryFolder, 'extensions')}`,
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-workspace-trust',
      '--disable-gpu',
    ],
  })
}

let failureCount = 0

async function check(description, test) {
  try {
    await test()
    console.log('ok  ', description)
  } catch (error) {
    console.log(String(error.message).split('\n')[0])
    console.log('FAIL', description)
    failureCount++
  }
}

/** Hidden text is ignored. */
async function waitForText(line, expected) {
  const interval = 100
  let text
  for (let waited = 0; waited < 5000; waited += interval) {
    text = await line.evaluate((element) => element.innerText.replaceAll('\u00a0', ' ').trim())
    if (text === expected) return
    await line.page().waitForTimeout(interval)
  }
  throw new Error(`shows ${JSON.stringify(text)}, not ${JSON.stringify(expected)}`)
}

async function runChecks(window) {
  const editor = window.locator('.monaco-editor[data-uri$="quests.md"]')
  const lineWith = (text) => editor.locator('.view-line', { hasText: text }).first()
  await editor.waitFor({ timeout: 20000 })

  await check('markup is hidden', async () => {
    await waitForText(lineWith('A **bold'), 'A bold word, a soft one, code and a link.')
  })
  await check('and shown at the cursor', async () => {
    await lineWith('A **bold').click()
    await waitForText(lineWith('A **bold'), 'A **bold** word, *a soft one*, `code` and [a link](rewards.md).')
  })
  await check('the text of a diagram has colours', async () => {
    const line = lineWith('joins')
    const getColour = (text) => line.locator('span span', { hasText: text }).first().evaluate((span) => getComputedStyle(span).color)
    if ((await getColour('joins')) === (await getColour('Player'))) throw new Error('has one colour')
  })
  await check('a link to nothing is a problem', async () => {
    await editor.locator('.squiggly-warning').first().waitFor()
  })
  await check('a diagram shows as a picture', async () => {
    await lineWith('joins').hover({ position: { x: 60, y: 8 } })
    const picture = window.locator('.monaco-hover img[src^="data:image/svg"]')
    await picture.waitFor()
    const { height } = await picture.boundingBox()
    if (height > 250) throw new Error(`is ${height} pixels high, which a hover doesn't have`)
  })
  if (screenshotFolder) {
    await window.waitForTimeout(300) // the picture fades in
    await window.screenshot({ path: join(screenshotFolder, 'vscode.png') })
  }
  await check('and large beside its text, in the colours of the theme', async () => {
    await lineWith('joins').click()
    const picture = await waitForValue(() => editor.evaluate(findLargeDrawing))
    if (!picture.svg.includes('#e')) throw new Error('is not the dark one')
    if (picture.width < 100 || picture.height < 100) throw new Error(`is ${picture.width} by ${picture.height}`)
  })
  await check('blocks are completed', async () => {
    await lineWith('See [nothing').click()
    await window.keyboard.press('Control+End')
    await window.keyboard.type('\n:::', { delay: 40 })
    await window.locator('.suggest-widget .monaco-list-row', { hasText: 'steps' }).first().waitFor()
  })
}

/** Runs in VS Code. The drawing is behind the first line of its text. */
function findLargeDrawing(editor) {
  for (const element of editor.querySelectorAll('.view-line span span')) {
    const style = getComputedStyle(element, '::after')
    const address = /base64,([^"]+)/.exec(style.backgroundImage)?.[1]
    if (address) return { svg: atob(address), width: parseFloat(style.width), height: parseFloat(style.height) }
  }
  return undefined
}

async function waitForValue(read) {
  for (let i = 0; i < 50; i++) {
    const value = await read()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('is not there')
}

/** Opens a page, or runs a command when the text starts with ">". */
async function pick(window, text) {
  await window.keyboard.press('Control+p')
  await window.locator('.quick-input-widget input:focus').waitFor()
  await window.keyboard.type(text)
  await window.locator('.quick-input-list .monaco-list-row.focused', { hasText: text.replace('>', '') }).waitFor()
  await window.keyboard.press('Enter')
}

async function checkTables(window) {
  await pick(window, 'drawings.md')
  const editor = window.locator('.monaco-editor[data-uri$="drawings.md"]')
  await editor.waitFor()

  await check('the columns of a table line up', async () => {
    const isAligned = () => editor.evaluate((element) => {
      const rows = [...element.querySelectorAll('.view-line')].filter((line) => line.textContent.startsWith('|'))
      const edges = rows.map((row) => Math.round(row.querySelector('span').getBoundingClientRect().right))
      return rows.length === 5 && new Set(edges).size === 1
    })
    await waitForValue(isAligned)
  })
  await check('the background of code is only behind the code', async () => {
    const texts = await waitForValue(() => editor.evaluate((element) => {
      const spans = [...element.querySelectorAll('.view-line span span')]
      const withBackground = spans.filter((span) =>
        span.offsetWidth > 0 && getComputedStyle(span).backgroundColor !== 'rgba(0, 0, 0, 0)')
      return withBackground.length > 0 && withBackground.map((span) => span.textContent)
    }))
    const expected = ['config.yml', 'prefix', 'módosítás', 'a', 'prefix', '[Server]', 'en', 'x']
    if (texts.join() !== expected.join()) throw new Error(`is behind ${texts.join()}`)
  })
}

async function findPreview(window) {
  for (const frame of window.frames()) if (await frame.locator('.page-preview').count().catch(() => 0)) return frame
  return undefined
}

async function checkPreview(window) {
  await pick(window, 'quests.md')
  const editor = window.locator('.monaco-editor[data-uri$="quests.md"]')
  await editor.waitFor()
  await editor.locator('.view-line').first().click()
  await window.keyboard.press('Control+k')
  await window.keyboard.press('v')
  const page = await waitForValue(() => findPreview(window))

  await check("VS Code's preview has tabs that switch", async () => {
    await page.getByRole('tab', { name: 'Linux' }).click()
    await page.getByText('Use the package.').waitFor()
  })
  await check('it shows callouts, diagrams, pictures and coloured code', async () => {
    await page.locator('.callout', { hasText: 'Back up first.' }).waitFor()
    await page.locator('figure .on-dark svg').waitFor()
    await page.locator('pre [class^="code-"]').first().waitFor()
    const picture = page.locator('img[alt="A square"]')
    await picture.scrollIntoViewIfNeeded() // it loads when it is visible
    await waitForValue(() => picture.evaluate((image) => image.naturalWidth > 0))
    if (await page.locator('.code-block-copy-button:visible').count()) throw new Error('has a second copy button')
  })
  await check('it has the sizes of the web app', async () => {
    const sizes = await page.evaluate(() => {
      const getStyle = (selector) => getComputedStyle(document.querySelector(selector))
      return [getStyle('html').fontSize, getStyle('.page p').fontSize, getStyle('[role=tab]').fontSize].join()
    })
    if (sizes !== '14px,16px,11.9px') throw new Error(`has ${sizes}`)
  })
  await check('an added block has its styles and reacts to a click', async () => {
    const question = page.locator('.question button')
    const style = await question.evaluate((button) => getComputedStyle(button).textTransform)
    if (style !== 'uppercase') throw new Error('has no styles')
    await question.click()
    await page.getByText('Because of the dragon.').waitFor()
  })
  await check('it marks the line of the cursor', async () => {
    await editor.locator('.view-line', { hasText: 'Back up first.' }).first().click()
    await page.locator('.code-active-line', { hasText: 'Back up first.' }).waitFor()
  })
  await check('typing changes it, and keeps the chosen tab', async () => {
    await window.keyboard.press('End')
    await window.keyboard.type(' Really.', { delay: 30 })
    await page.getByText('Back up first. Really.').waitFor()
    await page.getByText('Use the package.').waitFor()
  })
  if (screenshotFolder) await window.screenshot({ path: join(screenshotFolder, 'vscode-preview.png') })
  await check('it follows the theme', async () => {
    const isDark = async () => {
      const newPage = await findPreview(window) // it can reload
      return newPage?.locator('.page-preview.dark').count().catch(() => undefined)
    }
    if (!(await isDark())) throw new Error('is light in a dark theme')
    await pick(window, '>Preferences: Toggle between Light/Dark Themes')
    await waitForValue(async () => (await isDark()) === 0)
    if (screenshotFolder) await window.screenshot({ path: join(screenshotFolder, 'vscode-preview-light.png') })
    await pick(window, '>Preferences: Toggle between Light/Dark Themes')
    await waitForValue(isDark)
  })
  await check('a link opens the other page in it', async () => {
    await waitForValue(async () => {
      const currentPage = await findPreview(window) // it can reload
      await currentPage?.getByText('a link').click({ timeout: 500 }).catch(() => {})
      return currentPage?.getByRole('heading', { name: 'Rewards' }).count().catch(() => 0)
    })
  })
}

writeSettings()
const code = await startCode()
let window
try {
  window = await code.firstWindow()
  window.setDefaultTimeout(8000)
  await runChecks(window)
  await checkTables(window)
  await checkPreview(window)
} catch (error) {
  if (screenshotFolder) await window?.screenshot({ path: join(screenshotFolder, 'vscode-failure.png') })
  throw error
} finally {
  await code.evaluate(({ app }) => app.exit(0)).catch(() => {}) // it may be gone before it answers
  await code.close().catch(() => {})
  // VS Code still uses the folder for a moment after its end.
  await rm(temporaryFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
process.exit(failureCount > 0 ? 1 : 0)
