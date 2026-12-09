// Line scanners for the two languages that are not a flat list of patterns: markup (HTML, XML, Vue,
// Svelte) with its tags, attributes and embedded script and style, and Markdown with its fences.
import type { Language, LineResult, LineState, Token, TokenKind } from './syntax.types.ts'
import { pushToken, tokenizeLine } from './syntax.tokenize.ts'

// Markup state: the low three bits are where the line starts, the rest the state of an embedded
// language (script, style) inside it.
const TEXT = 0
const COMMENT = 1
const TAG = 2
const DOUBLE = 3
const SINGLE = 4
const SCRIPT = 5
const STYLE = 6
const MODE_BITS = 3
const MODE_MASK = (1 << MODE_BITS) - 1

const TAG_OPEN = /<(\/?)([A-Za-z][\w:.-]*)/y
const DECLARATION = /<[!?][^>]*>?/y
const ATTRIBUTE = /[^\s=/>"']+/y
const BARE_VALUE = /[^\s>"']+/y
const END_SCRIPT = /<\/script/gi
const END_STYLE = /<\/style/gi

/** One line of markup. embed names the language of a script or style body. */
export const createMarkupScanner =
  (embed: (tag: 'script' | 'style') => Language) =>
  (text: string, state: LineState): LineResult => {
    const tokens: Token[] = []
    const len = text.length
    let mode = state & MODE_MASK
    let inner = state >> MODE_BITS
    let p = 0
    // The tag being opened on this line, so that its ">" can start an embedded body.
    let opening = ''
    let afterEquals = false
    const add = (kind: TokenKind | null, end: number): void => {
      pushToken(tokens, kind, end)
      p = Math.max(p, end)
    }

    while (p < len) {
      if (mode === COMMENT) {
        const stop = text.indexOf('-->', p)
        add('comment', stop < 0 ? len : stop + 3)
        if (stop >= 0) mode = TEXT
      } else if (mode === DOUBLE || mode === SINGLE) {
        const stop = text.indexOf(mode === DOUBLE ? '"' : "'", p)
        add('string', stop < 0 ? len : stop + 1)
        if (stop >= 0) mode = TAG
      } else if (mode === SCRIPT || mode === STYLE) {
        const ender = mode === SCRIPT ? END_SCRIPT : END_STYLE
        ender.lastIndex = p
        const found = ender.exec(text)
        const stop = found ? found.index : len
        const body = tokenizeLine(
          embed(mode === SCRIPT ? 'script' : 'style'),
          text.slice(p, stop),
          inner,
        )
        const base = p
        for (const t of body.tokens) add(t.kind, base + t.end)
        inner = body.state
        p = stop
        if (found) {
          mode = TEXT
          inner = 0
        }
      } else if (mode === TAG) {
        let ahead = p
        while (ahead < len && (text[ahead] === ' ' || text[ahead] === '\t')) ahead++
        add(null, ahead)
        if (ahead >= len) break
        const ch = text[ahead]
        if (text.startsWith('/>', ahead)) {
          add('punct', ahead + 2)
          mode = TEXT
        } else if (ch === '>') {
          add('punct', ahead + 1)
          mode = opening === 'script' ? SCRIPT : opening === 'style' ? STYLE : TEXT
          inner = 0
        } else if (ch === '=') {
          add('punct', ahead + 1)
          afterEquals = true
          continue
        } else if (ch === '"' || ch === "'") {
          const stop = text.indexOf(ch, ahead + 1)
          add('string', stop < 0 ? len : stop + 1)
          if (stop < 0) mode = ch === '"' ? DOUBLE : SINGLE
        } else {
          const re = afterEquals ? BARE_VALUE : ATTRIBUTE
          re.lastIndex = ahead
          const hit = re.exec(text)
          add(afterEquals ? 'string' : 'attr', hit ? ahead + hit[0].length : ahead + 1)
        }
        afterEquals = false
        if (mode === TEXT) opening = ''
      } else {
        const lt = text.indexOf('<', p)
        add(null, lt < 0 ? len : lt)
        if (lt < 0) break
        TAG_OPEN.lastIndex = lt
        DECLARATION.lastIndex = lt
        const tag = TAG_OPEN.exec(text)
        if (text.startsWith('<!--', lt)) {
          add('comment', lt + 4)
          mode = COMMENT
        } else if (tag) {
          add('punct', lt + 1 + tag[1].length)
          add('tag', lt + tag[0].length)
          opening = tag[1] ? '' : tag[2].toLowerCase()
          mode = TAG
        } else {
          const decl = DECLARATION.exec(text)
          add(decl ? 'keyword' : 'punct', decl ? lt + decl[0].length : lt + 1)
        }
      }
    }
    const embedded = mode === SCRIPT || mode === STYLE
    return { tokens, state: mode | ((embedded ? inner : 0) << MODE_BITS) }
  }

const FENCE = /^\s*(?:\x60{3,}|~{3,})/
const THEMATIC_BREAK = /^\s*([-*_])(?:\s*\1){2,}\s*$/
const HEADING = /^\s{0,3}#{1,6}(?:\s|$)/
const BLOCK_PREFIX = /^\s*(?:>\s?)*(?:(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)?/
// Groups: 1 code, 2 bold, 3 italic, 4 link text, 5 link target, 6 html tag, 7 bare address.
const INLINE =
  /(\x60+[^\x60]*\x60+)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|(?<!\w)_[^_\s][^_]*_(?!\w))|(!?\[[^\]]*\])(\([^)]*\))?|(<\/?[A-Za-z][^>]*>)|(https?:\/\/[^\s)>\]]+)/g
const INLINE_KINDS: (TokenKind | null)[] = [
  null,
  'string',
  'emph',
  'emph',
  'function',
  'string',
  'tag',
  'string',
]

/** One line of Markdown; state 1 is inside a fenced code block. */
export const scanMarkdown = (text: string, state: LineState): LineResult => {
  const len = text.length
  const tokens: Token[] = []
  if (FENCE.test(text)) {
    pushToken(tokens, 'punct', len)
    return { tokens, state: state ? 0 : 1 }
  }
  if (state) {
    pushToken(tokens, 'string', len)
    return { tokens, state }
  }
  if (HEADING.test(text)) {
    pushToken(tokens, 'heading', len)
    return { tokens, state: 0 }
  }
  if (THEMATIC_BREAK.test(text)) {
    pushToken(tokens, 'punct', len)
    return { tokens, state: 0 }
  }
  const prefix = BLOCK_PREFIX.exec(text)?.[0] ?? ''
  pushToken(tokens, prefix.trim() ? 'punct' : null, prefix.length)
  INLINE.lastIndex = prefix.length
  for (let hit = INLINE.exec(text); hit; hit = INLINE.exec(text)) {
    pushToken(tokens, null, hit.index)
    const group = hit.findIndex((part, i) => i > 0 && part !== undefined)
    // A link is its text and, when it has one, its target.
    const textEnd = hit.index + hit[group].length
    pushToken(tokens, INLINE_KINDS[group], textEnd)
    if (group === 4 && hit[5] !== undefined) pushToken(tokens, 'string', textEnd + hit[5].length)
  }
  pushToken(tokens, null, len)
  return { tokens, state: 0 }
}
