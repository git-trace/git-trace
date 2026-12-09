// The grammars of the languages that are data (patterns and word lists) for the one scanner in
// syntax.tokenize.ts. Markup and Markdown scan lines themselves and live in syntax.markup.ts.
import type { Block, Language, LineResult, Rule, TokenKind } from './syntax.types.ts'
import {
  C_KEYWORDS,
  C_TYPES,
  CPP_KEYWORDS,
  CPP_TYPES,
  CSHARP_KEYWORDS,
  CSHARP_TYPES,
  CSS_KEYWORDS,
  DATA_KEYWORDS,
  GO_KEYWORDS,
  GO_TYPES,
  JAVA_KEYWORDS,
  JAVA_TYPES,
  jsKeywords,
  jsTypes,
  KOTLIN_KEYWORDS,
  KOTLIN_TYPES,
  PYTHON_KEYWORDS,
  PYTHON_TYPES,
  RUST_KEYWORDS,
  RUST_TYPES,
  SHELL_KEYWORDS,
} from './syntax.keywords.ts'
import { plainResult } from './syntax.tokenize.ts'

const sticky = (re: RegExp): RegExp => new RegExp(re.source, re.flags + 'y')
const rule = (kind: TokenKind, re: RegExp): Rule => ({ kind, re: sticky(re) })
const block = (kind: TokenKind, open: RegExp, close: RegExp): Block => ({
  kind,
  open: sticky(open),
  close: sticky(close),
})

const EMPTY: ReadonlySet<string> = new Set()
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/u

const BLOCK_COMMENT = block('comment', /\/\*/, /.*?(\*\/)|.*/s)
const TRIPLE_DOUBLE = block('string', /[rRbBfFuU]{0,2}"""/, /.*?(""")|.*/s)
const TRIPLE_SINGLE = block('string', /[rRbBfFuU]{0,2}'''/, /.*?(''')|.*/s)
const BACKTICK_STRING = block('string', /\x60/, /(?:[^\x60\\]|\\[^])*(\x60)?/s)

const LINE_COMMENT = rule('comment', /\/\/.*/)
const HASH_COMMENT = rule('comment', /#.*/)
const DOUBLE_QUOTED = rule('string', /"(?:[^"\\]|\\[^])*"?/)
const SINGLE_QUOTED = rule('string', /'(?:[^'\\]|\\[^])*'?/)
const NUMBER = rule(
  'number',
  /0[xX][\da-fA-F_]+[a-zA-Z]*|0[bB][01_]+[a-zA-Z]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z%]*/,
)

export const javascript = (ts: boolean, jsx: boolean): Language => ({
  name: ts ? (jsx ? 'tsx' : 'typescript') : jsx ? 'jsx' : 'javascript',
  blocks: [BLOCK_COMMENT, BACKTICK_STRING],
  rules: [
    LINE_COMMENT,
    DOUBLE_QUOTED,
    SINGLE_QUOTED,
    // A regular expression literal: a slash where a value may begin.
    rule(
      'string',
      /(?<=(?:^|[=(,:;!&|?{}[]|=>|\breturn)\s*)\/(?![/*])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/,
    ),
    ...(jsx ? [rule('tag', /(?<=(?:^|[=(,?:&|{>]|\breturn)\s*)<\/?(?:[A-Za-z][\w.-]*)?/)] : []),
    rule('function', /@[\p{L}_$][\w$.]*/u),
    NUMBER,
  ],
  word: sticky(WORD),
  keywords: jsKeywords(ts),
  types: jsTypes(ts),
  after: {
    function: 'function',
    class: 'type',
    interface: 'type',
    enum: 'type',
    new: 'type',
    extends: 'type',
    implements: 'type',
    ...(ts ? { type: 'type' as const } : {}),
  },
  caps: true,
  member: true,
  keyColon: 'loose',
})

export const python = (): Language => ({
  name: 'python',
  blocks: [TRIPLE_DOUBLE, TRIPLE_SINGLE],
  rules: [
    HASH_COMMENT,
    rule('string', /[rRbBfFuU]{0,2}"(?:[^"\\]|\\[^])*"?/),
    rule('string', /[rRbBfFuU]{0,2}'(?:[^'\\]|\\[^])*'?/),
    rule('function', /(?<=^\s*)@[\w.]+/),
    NUMBER,
  ],
  word: sticky(WORD),
  keywords: PYTHON_KEYWORDS,
  types: PYTHON_TYPES,
  after: { def: 'function', class: 'type' },
  caps: true,
  member: true,
})

export const go = (): Language => ({
  name: 'go',
  blocks: [BLOCK_COMMENT, block('string', /\x60/, /.*?(\x60)|.*/s)],
  rules: [LINE_COMMENT, DOUBLE_QUOTED, SINGLE_QUOTED, NUMBER],
  word: sticky(WORD),
  keywords: GO_KEYWORDS,
  types: GO_TYPES,
  after: { func: 'function', type: 'type' },
  caps: true,
  member: true,
  keyColon: 'loose',
})

export const rust = (): Language => ({
  name: 'rust',
  blocks: [BLOCK_COMMENT],
  rules: [
    LINE_COMMENT,
    DOUBLE_QUOTED,
    rule('string', /'(?:\\[^']+|[^'\\])'/),
    rule('type', /'[A-Za-z_]\w*/),
    rule('type', /#!?\[[^\]]*\]?/),
    NUMBER,
  ],
  word: sticky(WORD),
  keywords: RUST_KEYWORDS,
  types: RUST_TYPES,
  after: {
    fn: 'function',
    struct: 'type',
    enum: 'type',
    trait: 'type',
    impl: 'type',
    type: 'type',
    mod: 'type',
  },
  caps: true,
  member: true,
  bang: true,
  keyColon: 'loose',
})

type CFamily = {
  name: string
  keywords: ReadonlySet<string>
  types: ReadonlySet<string>
  preprocessor?: boolean
  annotations?: boolean
  caps?: boolean
  after?: Record<string, TokenKind>
}

const cFamily = (o: CFamily): Language => ({
  name: o.name,
  blocks: [BLOCK_COMMENT, block('string', /"""/, /.*?(""")|.*/s)],
  rules: [
    LINE_COMMENT,
    DOUBLE_QUOTED,
    SINGLE_QUOTED,
    ...(o.preprocessor
      ? [rule('string', /(?<=^\s*#\s*include\s*)<[^>]*>?/), rule('keyword', /(?<=^\s*)#\s*[a-z]+/)]
      : []),
    ...(o.annotations ? [rule('function', /@[\p{L}_$][\w$.]*/u)] : []),
    NUMBER,
  ],
  word: sticky(WORD),
  keywords: o.keywords,
  types: o.types,
  after: o.after,
  caps: o.caps,
  member: true,
})

const TYPE_AFTER: Record<string, TokenKind> = {
  class: 'type',
  interface: 'type',
  struct: 'type',
  enum: 'type',
  new: 'type',
  extends: 'type',
  implements: 'type',
  namespace: 'type',
}

export const shell = (): Language => ({
  name: 'shell',
  blocks: [],
  rules: [
    rule('comment', /(?<![^\s;|&(])#.*/),
    DOUBLE_QUOTED,
    rule('string', /'[^']*'?/),
    rule('property', /\$(?:\{[^}]*\}?|\w+|[@#?*!$-])/),
    rule('attr', /(?<=\s)--?[A-Za-z][\w-]*/),
    rule('property', /[A-Za-z_]\w*(?==)/),
    NUMBER,
  ],
  word: sticky(/[A-Za-z_][\w-]*/),
  keywords: SHELL_KEYWORDS,
  types: EMPTY,
  after: {
    then: 'function',
    do: 'function',
    else: 'function',
    elif: 'function',
    if: 'function',
    while: 'function',
    until: 'function',
  },
  command: true,
})

export const css = (nested: boolean): Language => ({
  name: nested ? 'scss' : 'css',
  blocks: [BLOCK_COMMENT],
  rules: [
    ...(nested ? [LINE_COMMENT] : []),
    DOUBLE_QUOTED,
    SINGLE_QUOTED,
    rule('number', /#[\da-fA-F]{3,8}\b/),
    rule('type', /[.#][A-Za-z_][\w-]*/),
    NUMBER,
    rule('keyword', /@[\w-]+/),
    rule('keyword', /!\s*important/),
    rule('function', /::?[A-Za-z][\w-]*/),
  ],
  word: sticky(/-{0,2}[A-Za-z_][\w-]*|\$[\w-]+/),
  keywords: CSS_KEYWORDS,
  types: EMPTY,
  keyColon: 'spaced',
})

export const json = (): Language => ({
  name: 'json',
  blocks: [BLOCK_COMMENT],
  rules: [LINE_COMMENT, rule('property', /"(?:[^"\\]|\\[^])*"(?=\s*:)/), DOUBLE_QUOTED, NUMBER],
  word: sticky(/[A-Za-z_]\w*/),
  keywords: DATA_KEYWORDS,
  types: EMPTY,
})

export const yaml = (): Language => ({
  name: 'yaml',
  blocks: [],
  rules: [
    rule('comment', /(?<![^\s])#.*/),
    rule('property', /(?<=^\s*(?:-\s+)?)(?:"[^"]*"|'[^']*')(?=\s*:(?:\s|$))/),
    rule('property', /(?<=^\s*(?:-\s+)?)[^\s#:"'[\]{},&*!|>-][^#:]*?(?=\s*:(?:\s|$))/),
    DOUBLE_QUOTED,
    rule('string', /'[^']*'?/),
    rule('type', /[&*][\w-]+|!{1,2}[\w!-]*/),
    NUMBER,
  ],
  word: sticky(/[A-Za-z_][\w-]*/),
  keywords: DATA_KEYWORDS,
  types: EMPTY,
})

export const plain = (): Language => ({
  name: 'plain',
  scan: (text, state): LineResult => plainResult(text, state),
  blocks: [],
  rules: [],
  word: sticky(WORD),
  keywords: EMPTY,
  types: EMPTY,
})

export const java = (): Language =>
  cFamily({
    name: 'java',
    keywords: JAVA_KEYWORDS,
    types: JAVA_TYPES,
    annotations: true,
    caps: true,
    after: TYPE_AFTER,
  })

export const kotlin = (): Language =>
  cFamily({
    name: 'kotlin',
    keywords: KOTLIN_KEYWORDS,
    types: KOTLIN_TYPES,
    annotations: true,
    caps: true,
    after: { ...TYPE_AFTER, fun: 'function' },
  })

export const c = (): Language =>
  cFamily({
    name: 'c',
    keywords: C_KEYWORDS,
    types: C_TYPES,
    preprocessor: true,
    after: TYPE_AFTER,
  })

export const cpp = (): Language =>
  cFamily({
    name: 'cpp',
    keywords: CPP_KEYWORDS,
    types: CPP_TYPES,
    preprocessor: true,
    caps: true,
    after: TYPE_AFTER,
  })

export const csharp = (): Language =>
  cFamily({
    name: 'csharp',
    keywords: CSHARP_KEYWORDS,
    types: CSHARP_TYPES,
    preprocessor: true,
    caps: true,
    after: TYPE_AFTER,
  })
