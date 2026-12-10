// Copy buttons next to shell commands: copies the command and says so on the button for a moment.
const DONE_MS = 1600

export const initCopyButtons = (): void => {
  document.querySelectorAll<HTMLButtonElement>('button[data-copy]').forEach((button) => {
    const label = button.textContent ?? ''
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy ?? '')
        button.textContent = button.dataset.copied ?? label
        button.classList.add('is-done')
        setTimeout(() => {
          button.textContent = label
          button.classList.remove('is-done')
        }, DONE_MS)
      } catch {
        // Clipboard refused (insecure origin or denied): the command stays selectable in the block.
      }
    })
  })
}
