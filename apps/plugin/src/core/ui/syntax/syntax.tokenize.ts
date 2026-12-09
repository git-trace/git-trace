// Scans one line of source into tokens. A line's state (what a multi-line construct left open) goes
// in and the next line's comes out, so a text is highlighted line by line, in order, without ever
// holding it whole. Plain regex scanning: no parser, no dependencies.
import type { Language, LineResult, LineState, Token, TokenKind } from './syntax.types.ts'

/** Longer lines (minified bundles, data) are left uncoloured: scanning them costs more than it shows. */
export const MAX_LINE = 2000

/** Adds a token ending at end; a token of the same kind as the last one extends it. */
export const pushToken = (tokens: Token[], kind: TokenKind | null, end: number): void => {
  const last = tokens[tokens.length - 1]
  const start = last ? last.end : 0
  if (end <= start) return
  if (last && last.kind === kind) last.end = end
  else tokens.push({ kind, end })
}

export const plainResult = (text: string, state: LineState): LineResult => ({
  tokens: text ? [{ kind: null, end: text.length }] : [],
  state,
})

/** How far a block that is open at from runs on this line, and whether it ends there. */
const readClose = (close: RegExp, text: string, from: number): { end: number; closed: boolean } => {
  close.lastIndex = from
  const found = close.exec(text)
  if (!found) return { end: text.length, closed: false }
  return { end: from + found[0].length, closed: found[1] !== undefined }
}

const isBlank = (code: number): boolean => code === 32 || code === 9

/** Index of the first character after from that is not a space or tab. */
const skipBlanks = (text: string, from: number): number => {
  let at = from
  while (at < text.length && isBlank(text.charCodeAt(at))) at++
  return at
}

/** The last character before at that is not a space or tab; '' at the start of the line. */
const charBefore = (text: string, at: number): string => {
  let i = at - 1
  while (i >= 0 && isBlank(text.charCodeAt(i))) i--
  return i < 0 ? '' : text[i]
}

// One character at a time: a pattern a language puts first (a regex literal after "(") still gets its turn.
const PUNCTUATION = /[{}()[\];,.:<>=+\-*/%&|^!~?@\\]/y

const KEY_STARTS = new Set(['', '{', ',', '(', ';'])
const COMMAND_STARTS = new Set(['', ';', '|', '&', '(', '\x60'])
const CONSTANT = /^[A-Z][A-Z0-9_]+$/
const CAPITAL = /^[A-Z]/

/** What an identifier is, from the word itself and what stands around it. */
const classify = (
  lang: Language,
  text: string,
  start: number,
  end: number,
  prevWord: string,
): TokenKind | null => {
  const word = text.slice(start, end)
  const next = skipBlanks(text, end)
  const after = text[next] ?? ''
  const before = text[start - 1]
  const isMember =
    lang.member &&
    ((before === '.' && text[start - 2] !== '.') || (before === '>' && text[start - 2] === '-'))
  if (isMember) return after === '(' ? 'function' : 'property'
  if (lang.keywords.has(word)) return 'keyword'
  const follow = prevWord ? lang.after?.[prevWord] : undefined
  if (follow) return follow
  if (lang.types.has(word)) return 'type'
  if (after === '(') return 'function'
  if (lang.bang && after === '!' && '([{'.includes(text[next + 1] ?? ' ')) return 'function'
  const prior = charBefore(text, start)
  if (lang.command && COMMAND_STARTS.has(prior)) return 'function'
  if (lang.keyColon && KEY_STARTS.has(prior)) {
    const colon = after === '?' ? next + 1 : next
    if (text[colon] === ':' && text[colon + 1] !== ':') {
      const gap = text[colon + 1]
      if (lang.keyColon === 'loose' || gap === undefined || gap === ' ' || gap === '\t')
        return 'property'
    }
  }
  if (lang.caps && CAPITAL.test(word) && !CONSTANT.test(word)) return 'type'
  return null
}

export const tokenizeLine = (lang: Language, text: string, state: LineState = 0): LineResult => {
  if (text.length > MAX_LINE) return plainResult(text, state)
  if (lang.scan) return lang.scan(text, state)
  const len = text.length
  const tokens: Token[] = []
  let at = 0
  let open = 0
  let prevWord = ''

  if (state > 0 && lang.blocks[state - 1]) {
    const run = readClose(lang.blocks[state - 1].close, text, 0)
    // A block that does not end on this line takes the whole line, whatever the pattern left over.
    pushToken(tokens, lang.blocks[state - 1].kind, run.closed ? run.end : len)
    at = run.closed ? run.end : len
    open = run.closed ? 0 : state
  }

  while (at < len) {
    if (isBlank(text.charCodeAt(at))) {
      const stop = skipBlanks(text, at)
      pushToken(tokens, null, stop)
      at = stop
      continue
    }
    let stop = -1
    let kind: TokenKind | null = null

    for (let b = 0; b < lang.blocks.length && stop < 0; b++) {
      const block = lang.blocks[b]
      block.open.lastIndex = at
      const head = block.open.exec(text)
      if (!head) continue
      const run = readClose(block.close, text, at + head[0].length)
      kind = block.kind
      stop = run.closed ? run.end : len
      if (!run.closed) open = b + 1
    }
    if (stop < 0) {
      for (const rule of lang.rules) {
        rule.re.lastIndex = at
        const hit = rule.re.exec(text)
        if (hit && hit[0].length > 0) {
          kind = rule.kind
          stop = at + hit[0].length
          break
        }
      }
    }
    if (stop >= 0) prevWord = ''
    else {
      lang.word.lastIndex = at
      const hit = lang.word.exec(text)
      if (hit) {
        stop = at + hit[0].length
        kind = classify(lang, text, at, stop, prevWord)
        prevWord = hit[0]
      } else {
        // Punctuation, or one character nothing matches (an astral character comes as two halves
        // that merge below).
        PUNCTUATION.lastIndex = at
        kind = PUNCTUATION.test(text) ? 'punct' : null
        stop = at + 1
        prevWord = ''
      }
    }
    pushToken(tokens, kind, stop)
    at = stop
  }
  return { tokens, state: open }
}
