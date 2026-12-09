// Toasts, context menus, dialogs and the clipboard, shared by the panel and the merge editor.
import { $, closest, icon } from './dom.utils.ts'
import { esc } from './format.utils.ts'
import type { IconName } from '#src/core/ui/icons.constants.ts'

const layer = (cls: string): HTMLElement => {
  let el = document.querySelector<HTMLElement>(`.${cls}`)
  if (!el) {
    el = document.createElement('div')
    el.className = cls
    document.body.append(el)
  }
  return el
}

// Toasts ------------------------------------------------------------------------------------------

export type ToastKind = 'info' | 'warn' | 'error'

export const toast = (
  title: string,
  detail = '',
  o: { kind?: ToastKind; timeout?: number } = {},
): void => {
  const kind = o.kind ?? 'info'
  const box = layer('c-toasts')
  const el = document.createElement('div')
  el.className = `c-toast is-${kind}`
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  const ico: IconName = kind === 'info' ? 'check' : 'warn'
  el.innerHTML = `<span class="c-toast_ico">${icon(ico)}</span><div class="c-toast_body"><div class="c-toast_title">${esc(title)}</div>${
    detail ? `<pre class="c-toast_detail">${esc(detail)}</pre>` : ''
  }</div><button class="c-toast_x" title="Dismiss" aria-label="Dismiss">${icon('close')}</button>`
  const close = (): void => {
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), 160)
  }
  $('.c-toast_x', el).onclick = close
  box.append(el)
  setTimeout(close, o.timeout ?? (kind === 'error' ? 15_000 : 4000))
  while (box.children.length > 4) box.firstElementChild?.remove()
}

export const toastError = (title: string, err: unknown): void =>
  toast(title, String((err as Error)?.message ?? err), { kind: 'error' })

// Menus -------------------------------------------------------------------------------------------

export type MenuAction = {
  label: string
  run: () => unknown
  danger?: boolean
  disabled?: boolean
  /** Shown as the tooltip of a disabled item. */
  why?: string
}
export type MenuItem = MenuAction | '-' | { head: string }

let menuCleanup: (() => void) | null = null

export const hideMenu = (): void => {
  const menu = document.querySelector<HTMLElement>('.c-menu')
  if (menu) menu.hidden = true
  menuCleanup?.()
  menuCleanup = null
}

/** A context menu at the pointer (or under an element), with arrow-key navigation. */
export const showMenu = (
  ev: MouseEvent | { clientX: number; clientY: number },
  items: MenuItem[],
): void => {
  if (ev instanceof MouseEvent) {
    ev.preventDefault()
    ev.stopPropagation()
  }
  hideMenu()
  const menu = layer('c-menu')
  menu.setAttribute('role', 'menu')
  menu.innerHTML = items
    .map((it, i) => {
      if (it === '-') return '<div class="c-menu_sep" role="separator"></div>'
      if ('head' in it) return `<div class="c-menu_head">${esc(it.head)}</div>`
      const cls = [
        'c-menu_item',
        it.danger ? 'is-danger' : '',
        it.disabled ? 'is-disabled' : '',
      ].join(' ')
      const tip = it.disabled && it.why ? ` title="${esc(it.why)}"` : ''
      return `<div class="${cls}" data-i="${i}" role="menuitem" tabindex="-1"${it.disabled ? ' aria-disabled="true"' : ''}${tip}>${esc(it.label)}</div>`
    })
    .join('')
  menu.hidden = false
  const r = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(4, Math.min(ev.clientX, innerWidth - r.width - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(ev.clientY, innerHeight - r.height - 4))}px`
  const enabled = (): HTMLElement[] => [
    ...menu.querySelectorAll<HTMLElement>('.c-menu_item:not(.is-disabled)'),
  ]
  const runAt = (el: HTMLElement | null): void => {
    if (!el || el.classList.contains('is-disabled')) return
    hideMenu()
    void (items[Number(el.dataset.i)] as MenuAction).run()
  }
  menu.onclick = (e) => runAt(closest(e, '.c-menu_item'))
  const away = (e: MouseEvent): void => {
    if (!menu.contains(e.target as Node)) hideMenu()
  }
  const key = (e: KeyboardEvent): void => {
    const list = enabled()
    const at = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') hideMenu()
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
      next?.focus()
    } else if (e.key === 'Enter') runAt(list[at] ?? null)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  setTimeout(() => {
    document.addEventListener('mousedown', away, true)
    document.addEventListener('keydown', key, true)
    addEventListener('blur', hideMenu)
  })
  menuCleanup = () => {
    document.removeEventListener('mousedown', away, true)
    document.removeEventListener('keydown', key, true)
    removeEventListener('blur', hideMenu)
  }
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

/** Popovers (the switcher) register here so dialogs and menus close them first. */
export const onClosePopups = (fn: () => void): void => {
  popupClosers.add(fn)
}

export const closePopups = (): void => {
  hideMenu()
  for (const fn of popupClosers) fn()
}

const fieldHtml = (o: AskOptions): string => {
  const i = o.input
  if (!i) return ''
  const attrs = `class="c-field" spellcheck="false" placeholder="${esc(i.placeholder)}"`
  return i.multiline
    ? `<textarea rows="4" ${attrs}>${esc(i.value)}</textarea>`
    : `<input type="text" ${attrs} value="${esc(i.value)}" />`
}

const choicesHtml = (o: AskOptions): string =>
  o.choices
    ? `<div class="p-dialog_choices">${o.choices
        .map((c) => {
          const on = c.value === (o.choice ?? o.choices?.[0].value) ? 'checked' : ''
          const hint = c.hint ? `<small>${esc(c.hint)}</small>` : ''
          return `<label class="p-dialog_choice"><input type="radio" name="choice" value="${esc(c.value)}" ${on}/><span>${esc(c.label)}${hint}</span></label>`
        })
        .join('')}</div>`
    : ''

/** A small modal dialog. Resolves null when cancelled. */
export const ask = (o: AskOptions): Promise<AskResult | null> => {
  closePopups()
  return new Promise((resolve) => {
    const modal = layer('p-modal')
    const checkbox = o.checkbox
      ? `<label class="p-dialog_check"><input type="checkbox" class="js-check" ${o.checkbox.checked ? 'checked' : ''}/> ${esc(o.checkbox.label)}</label>`
      : ''
    const cancel =
      o.cancel === false
        ? ''
        : `<button type="button" class="c-btn js-cancel">${esc(o.cancel ?? 'Cancel')}</button>`
    modal.innerHTML = `<form class="p-dialog" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
      <h3 class="p-dialog_title">${esc(o.title)}</h3>${o.message ? `<p class="p-dialog_msg">${esc(o.message)}</p>` : ''}
      ${fieldHtml(o)}${choicesHtml(o)}${checkbox}
      <div class="p-dialog_buttons">${cancel}<button type="submit" class="c-btn ${o.danger ? 'is-danger' : 'is-primary'}">${esc(o.ok ?? 'OK')}</button></div></form>`
    modal.hidden = false
    const form = $<HTMLFormElement>('form', modal)
    const field = form.querySelector<HTMLInputElement | HTMLTextAreaElement>('.c-field')
    const done = (result: AskResult | null): void => {
      modal.hidden = true
      modal.innerHTML = ''
      document.removeEventListener('keydown', onKey, true)
      resolve(result)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      done(null)
    }
    document.addEventListener('keydown', onKey, true)
    form.onsubmit = (e) => {
      e.preventDefault()
      if (field && !o.input?.multiline && !o.input?.optional && !field.value.trim())
        return field.focus()
      done({
        value: field?.value.trim() ?? '',
        checked: !!form.querySelector<HTMLInputElement>('.js-check')?.checked,
        choice: form.querySelector<HTMLInputElement>('input[name=choice]:checked')?.value ?? '',
      })
    }
    form.querySelector('.js-cancel')?.addEventListener('click', () => done(null))
    modal.onmousedown = (e) => {
      if (e.target === modal) done(null)
    }
    setTimeout(() => {
      if (field) {
        field.focus()
        field.select()
      } else $('button[type=submit]', form).focus()
    })
  })
}

// Clipboard ---------------------------------------------------------------------------------------

export const copyText = async (text: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.append(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
  toast('Copied', text.length > 80 ? text.slice(0, 80) + '…' : text, { timeout: 1800 })
}
