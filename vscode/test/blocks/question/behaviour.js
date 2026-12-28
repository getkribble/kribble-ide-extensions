export default {
  handleClick(event) {
    const button = event.target.closest('.question button')
    if (!button) return false
    button.nextElementSibling.toggleAttribute('hidden')
    return true
  },
}
