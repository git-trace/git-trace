// Turns tokens into escaped HTML spans and offers the cheap way to colour a long list of lines: a
// highlighter that scans lines in order, remembers the state before each, and renders only the lines
// asked for, caching their HTML.
import { esc } from '../format.utils.ts'
import type { Language, LineState, Token, TokenKind } from './syntax.types.ts'
import { plainResult, tokenizeLine } from './syntax.tokenize.ts'

/** CSS class of each token kind; the colours are in assets/styles/components/_c-syntax.css. */
export const TOKEN_CLASSES: Record<TokenKind, string> = {
  keyword: 'c-syn_kw',
  string: 'c-syn_str',
  number: 'c-syn_num',
  comment: 'c-syn_com',
  type: 'c-syn_ty',
  function: 'c-syn_fn',
  property: 'c-syn_prop',
  punct: 'c-syn_pun',
  tag: 'c-syn_tag',
  attr: 'c-syn_attr',
  heading: 'c-syn_head',
  emph: 'c-syn_em',
}

/**
 * HTML of one line from its tokens. A mark [from, to) wraps that stretch of the text in <mark>,
 * across token borders, which is how a diff shows the changed part of a line over its colours.
 */
export const tokensToHtml = (
  text: string,
  tokens: Token[],
  mark?: readonly [number, number],
): string => {
  let html = ''
  let marked = false
  const emit = (kind: TokenKind | null, from: number, to: number): void => {
    if (mark) {
      const inside = from >= mark[0] && from < mark[1]
      if (inside !== marked) {
        html += inside ? '<mark>' : '</mark>'
        marked = inside
      }
    }
    const part = esc(text.slice(from, to))
    html += kind ? '<span class="' + TOKEN_CLASSES[kind] + '">' + part + '</span>' : part
  }
  let from = 0
  for (const token of tokens) {
    let start = from
    if (mark) {
      for (const cut of mark) {
        if (cut > start && cut < token.end) {
          emit(token.kind, start, cut)
          start = cut
        }
      }
    }
    emit(token.kind, start, token.end)
    from = token.end
  }
  return marked ? html + '</mark>' : html
}

/** One line of source as HTML, and the state it leaves for the next line. */
export const highlightLine = (
  lang: Language,
  text: string,
  state: LineState = 0,
): { html: string; state: LineState } => {
  const result = tokenizeLine(lang, text, state)
  return { html: tokensToHtml(text, result.tokens), state: result.state }
}

/** A whole text as one HTML string per line, state carried from line to line. */
export const highlightText = (lang: Language, text: string): string[] => {
  let state: LineState = 0
  return text.split('\n').map((line) => {
    const out = highlightLine(lang, line.endsWith('\r') ? line.slice(0, -1) : line, state)
    state = out.state
    return out.html
  })
}

/** Rows past this many are shown uncoloured: reaching them would mean scanning everything before. */
export const MAX_ROWS = 30_000

/**
 * What a row holds. side says which version of the file the line belongs to when rows mix two
 * (a diff: 'old' for removed lines, 'new' for added ones, none for a line both share), so that a
 * block comment opened in one version does not colour the other.
 */
export type RowInput = { text: string; lang: Language; side?: 'old' | 'new' }

export type LineHighlighter = {
  /** HTML of row i; null when the row holds no code. With a mark, the HTML is not cached. */
  html: (i: number, mark?: readonly [number, number]) => string | null
}

/**
 * Colours rows lazily. rowAt(i) gives the code of row i, or null for a row that is not code
 * (a diff hunk header), which also ends every open construct. Rows are scanned in order; the scan
 * stops at the row asked for, so a screenful at the top of a huge file costs a screenful. The state
 * before every scanned row is kept, so rows scrolled back to render without scanning again, and
 * their HTML is cached.
 */
export const createLineHighlighter = (
  count: number,
  rowAt: (i: number) => RowInput | null,
): LineHighlighter => {
  const stateBefore = new Int32Array(count)
  const cache = new Array<string | undefined>(count)
  // State after the scanned rows, for the new and the old version of the text.
  const open: [LineState, LineState] = [0, 0]
  let scanned = 0

  const sideOf = (row: RowInput): 0 | 1 => (row.side === 'old' ? 1 : 0)

  const settle = (row: RowInput | null, i: number, state: LineState): void => {
    if (!row) {
      open[0] = 0
      open[1] = 0
    } else if (row.side) open[sideOf(row)] = state
    else {
      open[0] = state
      open[1] = state
    }
    scanned = i + 1
  }

  // Scans the rows before i that have not been, keeping only their states.
  const scanTo = (i: number): void => {
    for (let at = scanned; at < i; at++) {
      const row = rowAt(at)
      if (!row) {
        settle(null, at, 0)
        continue
      }
      stateBefore[at] = open[sideOf(row)]
      settle(row, at, tokenizeLine(row.lang, row.text, stateBefore[at]).state)
    }
  }

  return {
    html: (i, mark) => {
      if (i < 0 || i >= count) return null
      const row = rowAt(i)
      if (!row) return null
      if (i >= MAX_ROWS) return esc(row.text)
      const cached = mark ? undefined : cache[i]
      if (cached !== undefined) return cached
      scanTo(i)
      const frontier = i === scanned
      if (frontier) stateBefore[i] = open[sideOf(row)]
      const result = tokenizeLine(row.lang, row.text, stateBefore[i])
      if (frontier) settle(row, i, result.state)
      const html = tokensToHtml(row.text, result.tokens, mark)
      if (!mark) cache[i] = html
      return html
    },
  }
}

/** Plain text as HTML, for languages that carry no colours and for rows the highlighter skips. */
export const plainHtml = (text: string): string => tokensToHtml(text, plainResult(text, 0).tokens)
