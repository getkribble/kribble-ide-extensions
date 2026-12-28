export default {
  kind: 'text',
  name: 'question',
  toHtml({ text }, html) {
    const [question, answer] = text.trim().split('\n')
    return `<div class="question"><button class="question-title">${html.escape(question)}</button><p hidden>${html.escape(answer)}</p></div>`
  },
}
