const { pathToFileURL } = require('node:url')
const vscode = require('vscode')

/** Returns the function that VS Code calls with the renderer of its Markdown preview. */
exports.createPreview = async (context, isDark) => {
  const address = pathToFileURL(context.asAbsolutePath('engine/bin/vscode-preview.mjs')).href
  const { loadBlocks, loadColours, renderPreview } = await import(address)
  await loadBlocks()

  // The renderer can't wait for the colours of code, so they are loaded before VS Code calls it.
  const { workspace } = vscode
  const loadColoursOf = (document) => document.languageId === 'markdown' && loadColours(document.getText())
  await Promise.all(workspace.textDocuments.map(loadColoursOf))
  context.subscriptions.push(
    workspace.onDidOpenTextDocument(loadColoursOf),
    workspace.onDidChangeTextDocument((event) => loadColoursOf(event.document)),
  )

  return (markdownIt) => {
    // The renderer only gets the tokens, so they have to bring the text.
    const texts = new WeakMap()
    const { parse } = markdownIt
    markdownIt.parse = (text, environment) => {
      const tokens = parse.call(markdownIt, text, environment)
      texts.set(tokens, text)
      return tokens
    }

    const { renderer } = markdownIt
    const { render } = renderer
    renderer.render = (tokens, options, environment) => {
      const { currentDocument: uri, resourceProvider } = environment ?? {}
      const text = texts.get(tokens)
      // Other extensions also use the renderer, for texts that aren't pages.
      const isPage = text !== undefined && uri && resourceProvider
      if (!isPage || !workspace.getConfiguration('pages', uri).get('preview')) {
        return render.call(renderer, tokens, options, environment)
      }

      const workspaceFolder = workspace.getWorkspaceFolder(uri)?.uri
      const folder = workspaceFolder ?? vscode.Uri.joinPath(uri, '..')
      return renderPreview(text, {
        path: uri.path.slice(folder.path.length).replace(/^\//, ''),
        filePrefix: `${resourceProvider.asWebviewUri(folder)}/`,
        linkPrefix: workspaceFolder ? '/' : '', // from the open folder, or from the page
        isDark: isDark(),
      })
    }
    return markdownIt
  }
}
