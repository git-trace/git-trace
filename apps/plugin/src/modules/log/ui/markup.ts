// Builds HTML strings for the log tab from a tag name, attributes and inner HTML, so every attribute
// value is escaped in one place and the pieces stay readable.
import { esc } from '../../../core/ui/format.utils.ts'

/** Attribute values: `true` writes a bare attribute, `undefined` and `false` leave it out. */
export type Attrs = Record<string, string | number | boolean | undefined>

const attrsText = (attrs: Attrs): string =>
  Object.entries(attrs)
    .map(([name, value]) => {
      if (value === undefined || value === false) return ''
      return value === true ? ` ${name}` : ` ${name}="${esc(value)}"`
    })
    .join('')

/** `<name attrs>inner</name>`; `inner` is trusted HTML, so escape text before passing it in. */
export const tag = (name: string, attrs: Attrs = {}, inner = ''): string =>
  `<${name}${attrsText(attrs)}>${inner}</${name}>`

/** A space-separated class list without the empty entries. */
export const classes = (...names: (string | false | undefined)[]): string =>
  names.filter(Boolean).join(' ')

/** The empty-state block: a bold title followed by a hint. */
export const emptyNotice = (title: string, hint: string, wrapper = true): string => {
  const text = `<strong>${title}</strong>${hint}`
  return wrapper ? tag('div', { class: 'c-empty' }, text) : text
}
