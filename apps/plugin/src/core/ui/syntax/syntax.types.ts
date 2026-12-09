// Shapes of the syntax highlighter: token kinds, language definitions and the scanner contract.

/** What a stretch of a line is; null (plain text) is left unwrapped in the HTML. */
export type TokenKind =
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'type'
  | 'function'
  | 'property'
  | 'punct'
  | 'tag'
  | 'attr'
  | 'heading'
  | 'emph'

/** Tokens of one line are contiguous: a token runs from the end of the previous one to its own end. */
export type Token = { kind: TokenKind | null; end: number }

/**
 * What a line leaves open for the next: 0 is nothing, any other value is a language's own code (a
 * block comment, a template string, a fenced block, a tag still open). A small integer, so a state
 * per line costs next to nothing.
 */
export type LineState = number

export type LineResult = { tokens: Token[]; state: LineState }

/** A single-line pattern: sticky, so it matches exactly at the scan position. */
export type Rule = { kind: TokenKind; re: RegExp }

/**
 * A construct that can run over several lines (block comment, template string, triple quote).
 * open is sticky; close is sticky too, must always match (possibly empty) and captures the
 * terminator in group 1 when the construct ends on this line.
 */
export type Block = { kind: TokenKind; open: RegExp; close: RegExp }

export type Language = {
  name: string
  /** Scans a whole line itself (markup, markdown, plain text); the fields below then go unused. */
  scan?: (text: string, state: LineState) => LineResult
  blocks: Block[]
  rules: Rule[]
  /** Shape of an identifier, sticky. */
  word: RegExp
  keywords: ReadonlySet<string>
  types: ReadonlySet<string>
  /** A word right after the given word has this kind (class Foo, def run). */
  after?: Record<string, TokenKind>
  /** Capitalised words are types (not ALL_CAPS constants). */
  caps?: boolean
  /** A word after "." is a property, or a function when called. */
  member?: boolean
  /** A word before ":" at the start of an entry is a key; spaced needs a blank after the colon. */
  keyColon?: 'loose' | 'spaced'
  /** A word before "!" and an opening bracket is a macro call. */
  bang?: boolean
  /** A word where a shell command starts is a function. */
  command?: boolean
}
