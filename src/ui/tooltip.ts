// Themed tooltips for every title in the page. On hover an element's title moves to data-tip, so
// the browser's plain tooltip never shows, and a bubble in Orca's colors appears after a short delay.
const DELAY_MS = 400
const GAP = 6

let tip: HTMLElement | null = null
let target: HTMLElement | null = null
let timer = 0

const bubble = (): HTMLElement => {
  if (!tip) {
    tip = document.createElement('div')
    tip.className = 'c-tip'
    tip.setAttribute('role', 'tooltip')
    document.body.append(tip)
  }
  return tip
}

const hide = (): void => {
  clearTimeout(timer)
  target = null
  tip?.classList.remove('is-on')
}

/** Moves the title (it may have been set again since) to data-tip; returns the text to show. */
const adopt = (el: HTMLElement): string => {
  const title = el.getAttribute('title')
  if (title !== null) {
    el.dataset.tip = title
    el.removeAttribute('title')
    // An icon-only control keeps a name for screen readers.
    if (!el.hasAttribute('aria-label') && !el.textContent?.trim())
      el.setAttribute('aria-label', title)
  }
  return el.dataset.tip ?? ''
}

/** Above the element, centred; below it when there is no room above; kept inside the window. */
const show = (el: HTMLElement, text: string): void => {
  const t = bubble()
  t.textContent = text
  t.style.transform = 'translate(-9999px, 0)'
  t.classList.add('is-on')
  const r = el.getBoundingClientRect()
  const { offsetWidth: w, offsetHeight: h } = t
  const above = r.top - h - GAP
  const top = above >= 4 ? above : Math.min(r.bottom + GAP, innerHeight - h - 4)
  const left = Math.min(Math.max(4, r.left + r.width / 2 - w / 2), innerWidth - w - 4)
  t.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
}

export const initTooltips = (): void => {
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[title], [data-tip]') ?? null
    if (el === target) return
    hide()
    const text = el ? adopt(el) : ''
    if (!el || !text.trim()) return
    target = el
    timer = setTimeout(() => {
      if (target === el && el.isConnected) show(el, el.dataset.tip ?? text)
    }, DELAY_MS)
  })
  for (const type of ['pointerdown', 'keydown', 'wheel', 'scroll'])
    addEventListener(type, hide, { capture: true, passive: true })
  document.documentElement.addEventListener('pointerleave', hide)
  addEventListener('blur', hide)
}
