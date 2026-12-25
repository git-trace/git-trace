// Everything that floats above the panel: toasts, the context menu, modal dialogs and the clipboard.
// Shared by the panel and the editor tabs.
import { $, closest, icon } from './dom.utils.ts'
import { esc } from './format.utils.ts'
import type { IconName } from '#src/core/ui/icons.constants.ts'

/** The container <div class="cls"> in the body, created on first use. */
const layer = (cls: string): HTMLElement => {
  const existing = document.querySelector<HTMLElement>(`.${cls}`)
  if (existing) return existing
  const made = document.createElement('div')
  made.className = cls
  document.body.append(made)
  return made
}

/** Listens on the document in the capture phase; the result removes the listener again. */
const listenCapture = <K extends keyof DocumentEventMap>(
  type: K,
  handler: (e: DocumentEventMap[K]) => void,
): (() => void) => {
  document.addEventListener(type, handler, true)
  return () => document.removeEventListener(type, handler, true)
}

const stopEvent = (e: Event): void => {
  e.preventDefault()
  e.stopPropagation()
}

// Toasts ------------------------------------------------------------------------------------------

export type ToastKind = 'info' | 'warn' | 'error'

const TOAST_LIMIT = 4
const TOAST_FADE_MS = 160
const TOAST_LIFETIME_MS: Record<ToastKind, number> = { info: 4000, warn: 4000, error: 15_000 }

const toastMarkup = (title: string, detail: string, kind: ToastKind): string => {
  const glyph: IconName = kind === 'info' ? 'check' : 'warn'
  const detailBlock = detail ? `<pre class="c-toast_detail">${esc(detail)}</pre>` : ''
  return [
    `<span class="c-toast_ico">${icon(glyph)}</span>`,
    `<div class="c-toast_body"><div class="c-toast_title">${esc(title)}</div>${detailBlock}</div>`,
    `<button class="c-toast_x" title="Dismiss" aria-label="Dismiss">${icon('close')}</button>`,
  ].join('')
}

/** A short message in the corner; errors stay longer and are announced as alerts. */
export const toast = (
  title: string,
  detail = '',
  opts: { kind?: ToastKind; timeout?: number } = {},
): void => {
  const kind = opts.kind ?? 'info'
  const stack = layer('c-toasts')
  const card = document.createElement('div')
  card.className = `c-toast is-${kind}`
  card.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  card.innerHTML = toastMarkup(title, detail, kind)
  const dismiss = (): void => {
    card.classList.add('is-leaving')
    setTimeout(() => card.remove(), TOAST_FADE_MS)
  }
  $('.c-toast_x', card).onclick = dismiss
  stack.append(card)
  setTimeout(dismiss, opts.timeout ?? TOAST_LIFETIME_MS[kind])
  // Keep the stack short: the oldest toasts go first.
  while (stack.children.length > TOAST_LIMIT) stack.firstElementChild?.remove()
}

export const toastError = (title: string, err: unknown): void =>
  toast(title, String((err as Error)?.message ?? err), { kind: 'error' })

// Context menu ------------------------------------------------------------------------------------

export type MenuAction = {
  label: string
  run: () => unknown
  danger?: boolean
  disabled?: boolean
  /** Shown as the tooltip of a disabled item. */
  why?: string
}
export type MenuItem = MenuAction | '-' | { head: string }

let disposeMenu: (() => void) | null = null

export const hideMenu = (): void => {
  const open = document.querySelector<HTMLElement>('.c-menu')
  if (open) open.hidden = true
  disposeMenu?.()
  disposeMenu = null
}

const menuRowMarkup = (item: MenuItem, index: number): string => {
  if (item === '-') return '<div class="c-menu_sep" role="separator"></div>'
  if ('head' in item) return `<div class="c-menu_head">${esc(item.head)}</div>`
  const classes = ['c-menu_item', item.danger && 'is-danger', item.disabled && 'is-disabled']
  const attrs = [
    `class="${classes.filter(Boolean).join(' ')}"`,
    `data-i="${index}"`,
    'role="menuitem"',
    'tabindex="-1"',
    item.disabled ? 'aria-disabled="true"' : '',
    item.disabled && item.why ? `title="${esc(item.why)}"` : '',
  ]
  return `<div ${attrs.filter(Boolean).join(' ')}>${esc(item.label)}</div>`
}

/** Keeps a box of the given size inside the window with a 4px margin. */
const keepInside = (at: number, size: number, limit: number): number =>
  Math.max(4, Math.min(at, limit - size - 4))

/** A context menu at the pointer (or under an element) that can be driven with the keyboard. */
export const showMenu = (
  ev: MouseEvent | { clientX: number; clientY: number },
  items: MenuItem[],
): void => {
  if (ev instanceof MouseEvent) stopEvent(ev)
  hideMenu()
  const box = layer('c-menu')
  box.setAttribute('role', 'menu')
  box.innerHTML = items.map(menuRowMarkup).join('')
  box.hidden = false
  const size = box.getBoundingClientRect()
  box.style.left = `${keepInside(ev.clientX, size.width, innerWidth)}px`
  box.style.top = `${keepInside(ev.clientY, size.height, innerHeight)}px`

  const rows = (): HTMLElement[] =>
    Array.from(box.querySelectorAll<HTMLElement>('.c-menu_item:not(.is-disabled)'))
  const choose = (row: HTMLElement | null): void => {
    if (!row || row.classList.contains('is-disabled')) return
    hideMenu()
    const picked = items[Number(row.dataset.i)] as MenuAction
    void picked.run()
  }
  box.onclick = (e) => choose(closest(e, '.c-menu_item'))

  const onOutside = (e: MouseEvent): void => {
    if (!box.contains(e.target as Node)) hideMenu()
  }
  const onKey = (e: KeyboardEvent): void => {
    const enabled = rows()
    const current = enabled.indexOf(document.activeElement as HTMLElement)
    switch (e.key) {
      case 'Escape':
        hideMenu()
        break
      case 'ArrowDown':
      case 'ArrowUp': {
        const direction = e.key === 'ArrowUp' ? -1 : 1
        enabled[(current + direction + enabled.length) % enabled.length]?.focus()
        break
      }
      case 'Enter':
        choose(enabled[current] ?? null)
        break
      default:
        return
    }
    stopEvent(e)
  }
  // Listeners start after the click that opened the menu has finished bubbling.
  setTimeout(() => {
    const unlisten = [listenCapture('mousedown', onOutside), listenCapture('keydown', onKey)]
    addEventListener('blur', hideMenu)
    disposeMenu = () => {
      unlisten.forEach((off) => off())
      removeEventListener('blur', hideMenu)
    }
  })
}

// Dialogs -----------------------------------------------------------------------------------------

export type AskOptions = {
  title: string
  message?: string
  input?: { value?: string; placeholder?: string; multiline?: boolean; optional?: boolean }
  checkbox?: { label: string; checked?: boolean }
  choices?: { value: string; label: string; hint?: string }[]
  choice?: string
  ok?: string
  danger?: boolean
  cancel?: string | false
}
export type AskResult = { value: string; checked: boolean; choice: string }

const popupClosers = new Set<() => void>()

/** A popover (the workspace switcher) registers here so that menus and dialogs can close it. */
export const onClosePopups = (fn: () => void): void => {
  popupClosers.add(fn)
}

export const closePopups = (): void => {
  hideMenu()
  popupClosers.forEach((close) => close())
}

const inputMarkup = (input: AskOptions['input']): string => {
  if (!input) return ''
  const common = `class="c-field" spellcheck="false" placeholder="${esc(input.placeholder)}"`
  if (input.multiline) return `<textarea rows="4" ${common}>${esc(input.value)}</textarea>`
  return `<input type="text" ${common} value="${esc(input.value)}" />`
}

const hintMarkup = (hint?: string): string => (hint ? `<small>${esc(hint)}</small>` : '')

const choicesMarkup = ({ choices, choice }: AskOptions): string => {
  if (!choices) return ''
  const selected = choice ?? choices[0].value
  const rows = choices.map((c) => {
    const radio = ['<input type="radio" name="choice"', `value="${esc(c.value)}"`]
    if (c.value === selected) radio.push('checked')
    const caption = `<span>${esc(c.label)}${hintMarkup(c.hint)}</span>`
    return `<label class="p-dialog_choice">${radio.join(' ')}/>${caption}</label>`
  })
  return `<div class="p-dialog_choices">${rows.join('')}</div>`
}

const dialogMarkup = (o: AskOptions): string => {
  const message = o.message ? `<p class="p-dialog_msg">${esc(o.message)}</p>` : ''
  const check = o.checkbox
    ? `<label class="p-dialog_check"><input type="checkbox" class="js-check" ${o.checkbox.checked ? 'checked' : ''}/> ${esc(o.checkbox.label)}</label>`
    : ''
  const cancelButton =
    o.cancel === false
      ? ''
      : `<button type="button" class="c-btn js-cancel">${esc(o.cancel ?? 'Cancel')}</button>`
  const okButton = `<button type="submit" class="c-btn ${o.danger ? 'is-danger' : 'is-primary'}">${esc(o.ok ?? 'OK')}</button>`
  return [
    `<form class="p-dialog" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">`,
    `<h3 class="p-dialog_title">${esc(o.title)}</h3>${message}`,
    inputMarkup(o.input) + choicesMarkup(o) + check,
    `<div class="p-dialog_buttons">${cancelButton}${okButton}</div></form>`,
  ].join('\n')
}

let cancelOpenDialog: (() => void) | null = null

/** Cancels the dialog on screen, if any: what it asks about is no longer what the panel shows. */
export const cancelDialog = (): void => cancelOpenDialog?.()

/** A small modal dialog; resolves null when it is cancelled. */
export const ask = async (o: AskOptions): Promise<AskResult | null> => {
  closePopups()
  cancelDialog()
  return await new Promise<AskResult | null>((settle) => {
    const backdrop = layer('p-modal')
    backdrop.innerHTML = dialogMarkup(o)
    backdrop.hidden = false
    const form = $<HTMLFormElement>('form', backdrop)
    const field = form.querySelector<HTMLInputElement | HTMLTextAreaElement>('.c-field')

    const stopKeys = listenCapture('keydown', (e) => {
      if (e.key !== 'Escape') return
      stopEvent(e)
      close(null)
    })
    const close = (result: AskResult | null): void => {
      cancelOpenDialog = null
      backdrop.hidden = true
      backdrop.innerHTML = ''
      stopKeys()
      settle(result)
    }
    cancelOpenDialog = () => close(null)

    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const mustFill = field && !o.input?.multiline && !o.input?.optional
      if (mustFill && !field.value.trim()) return field.focus()
      close({
        value: field ? field.value.trim() : '',
        checked: form.querySelector<HTMLInputElement>('.js-check')?.checked === true,
        choice: form.querySelector<HTMLInputElement>('input[name=choice]:checked')?.value ?? '',
      })
    })
    form.querySelector('.js-cancel')?.addEventListener('click', () => close(null))
    backdrop.onmousedown = (e) => {
      if (e.target === backdrop) close(null)
    }
    setTimeout(() => {
      if (!field) return $('button[type=submit]', form).focus()
      field.focus()
      field.select()
    })
  })
}

// Clipboard ---------------------------------------------------------------------------------------

const COPY_PREVIEW_CHARS = 80
const COPY_COMMAND = 'copy'

/** Copy through a hidden textarea, for hosts where the async clipboard API is refused. */
const copyViaTextarea = (text: string): void => {
  const scratch = document.createElement('textarea')
  scratch.value = text
  scratch.style.cssText = 'position:fixed;opacity:0'
  document.body.append(scratch)
  scratch.select()
  document.execCommand(COPY_COMMAND)
  scratch.remove()
}

export const copyText = async (text: string): Promise<void> => {
  try {
    const { clipboard } = navigator
    await clipboard.writeText(text)
  } catch {
    copyViaTextarea(text)
  }
  const shown = text.length > COPY_PREVIEW_CHARS ? `${text.slice(0, COPY_PREVIEW_CHARS)}…` : text
  toast('Copied', shown, { timeout: 1800 })
}
