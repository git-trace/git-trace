// Remembers the language a visitor picks, so the first-visit redirect to /vi does not undo it, and
// keeps the current section anchor when switching language.
import { LOCALE_KEY } from '@/constants/site.constants'

export const initLocaleLinks = (): void => {
  document.querySelectorAll<HTMLAnchorElement>('a[data-locale]').forEach((link) => {
    link.addEventListener('click', () => {
      try {
        localStorage.setItem(LOCALE_KEY, link.dataset.locale ?? '')
      } catch {
        // Storage blocked: the link still works, the choice is just not remembered.
      }
      if (location.hash) link.href = `${link.href.split('#')[0]}${location.hash}`
    })
  })
}
