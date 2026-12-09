// Tests of the highlighter: token kinds per language, state carried across lines, HTML escaping and
// the lazy line highlighter used by the virtual lists.
import { assert, test } from 'orca/testing'
import { languageFor } from './syntax.languages.ts'
import {
  createLineHighlighter,
  highlightLine,
  highlightText,
  type RowInput,
  tokensToHtml,
} from './syntax.render.ts'
import { MAX_LINE, tokenizeLine } from './syntax.tokenize.ts'
import type { Language } from './syntax.types.ts'

const TICK = '\x60'

/** The kind of each piece of a line, as [kind, text] pairs. */
const pieces = (lang: Language, text: string, state = 0): [string | null, string][] => {
  let from = 0
  return tokenizeLine(lang, text, state).tokens.map((t) => {
    const piece: [string | null, string] = [t.kind, text.slice(from, t.end)]
    from = t.end
    return piece
  })
}
const kindOf = (
  lang: Language,
  text: string,
  piece: string,
  state = 0,
): string | null | undefined =>
  pieces(lang, text, state).find(([, s]) => s.trim() === piece.trim())?.[0]

const spans = (html: string, cls: string): string[] =>
  [...html.matchAll(new RegExp('<span class="' + cls + '">(.*?)</span>', 'g'))].map((m) => m[1])

test('the language comes from the file name', () => {
  assert.equal(languageFor('src/app/main.ts').name, 'typescript')
  assert.equal(languageFor('a/B.TSX').name, 'tsx')
  assert.equal(languageFor('x.jsx').name, 'jsx')
  assert.equal(languageFor('lib/util.mjs').name, 'javascript')
  assert.equal(languageFor('theme.scss').name, 'scss')
  assert.equal(languageFor('App.vue').name, 'markup')
  assert.equal(languageFor('crates/x/lib.rs').name, 'rust')
  assert.equal(languageFor('Dockerfile').name, 'shell')
  assert.equal(languageFor('README.md').name, 'markdown')
  assert.equal(languageFor('LICENSE').name, 'plain')
  assert.equal(languageFor('archive.tar.zst').name, 'plain')
})

test('typescript: keywords, strings, numbers, types, functions, properties, comments', () => {
  const ts = languageFor('a.ts')
  const line = 'export const total: Money = add(items.length, 42, "usd") // sum'
  assert.equal(kindOf(ts, line, 'export'), 'keyword')
  assert.equal(kindOf(ts, line, 'const'), 'keyword')
  assert.equal(kindOf(ts, line, 'Money'), 'type')
  assert.equal(kindOf(ts, line, 'add'), 'function')
  assert.equal(kindOf(ts, line, 'length'), 'property')
  assert.equal(kindOf(ts, line, '42'), 'number')
  assert.equal(kindOf(ts, line, '"usd"'), 'string')
  assert.equal(kindOf(ts, line, '// sum'), 'comment')
  assert.equal(kindOf(ts, line, 'total'), null)
})

test('typescript: declared names, keys, constants, regular expressions', () => {
  const ts = languageFor('a.ts')
  assert.equal(kindOf(ts, 'interface Shape {', 'Shape'), 'type')
  assert.equal(kindOf(ts, 'function run() {', 'run'), 'function')
  assert.equal(kindOf(ts, 'const a = new Widget(2)', 'Widget'), 'type')
  assert.equal(kindOf(ts, '  name: string,', 'name'), 'property')
  assert.equal(kindOf(ts, '  name: string,', 'string'), 'type')
  assert.equal(kindOf(ts, 'return MAX_SIZE', 'MAX_SIZE'), null)
  // A ternary is not an object key.
  assert.equal(kindOf(ts, 'const v = ok ? left : right', 'left'), null)
  assert.equal(kindOf(ts, 'const r = /ab+c/gi.test(x)', '/ab+c/gi'), 'string')
  assert.equal(kindOf(ts, 'const q = a / b / c', '/'), 'punct')
  assert.equal(kindOf(ts, 'const ok = (s) => /^0+$/.test(s)', '/^0+$/'), 'string')
})

test('a block comment carries across lines until it closes', () => {
  const ts = languageFor('a.ts')
  const first = tokenizeLine(ts, 'const a = 1 /* start', 0)
  assert.notEqual(first.state, 0)
  const mid = tokenizeLine(ts, ' * const not = "code"', first.state)
  assert.deepEqual(
    mid.tokens.map((t) => t.kind),
    ['comment'],
  )
  assert.equal(mid.state, first.state)
  const last = pieces(ts, ' end */ let b', mid.state)
  assert.deepEqual(last[0], ['comment', ' end */'])
  assert.equal(kindOf(ts, ' end */ let b', 'let', mid.state), 'keyword')
  assert.equal(tokenizeLine(ts, ' end */ let b', mid.state).state, 0)
})

test('a template string and a python docstring carry across lines', () => {
  const ts = languageFor('a.ts')
  const open = tokenizeLine(ts, 'const t = ' + TICK + 'a \x24{b}', 0)
  assert.notEqual(open.state, 0)
  const inside = pieces(ts, 'if (x) return "still text"', open.state)
  assert.deepEqual(inside, [['string', 'if (x) return "still text"']])
  const close = tokenizeLine(ts, 'end' + TICK + ' + 1', open.state)
  assert.equal(close.state, 0)
  assert.equal(close.tokens[0].kind, 'string')

  const py = languageFor('a.py')
  const doc = tokenizeLine(py, '    """Summary of def', 0)
  assert.notEqual(doc.state, 0)
  assert.equal(kindOf(py, 'for x in y: pass """ done', 'for', doc.state), undefined)
  assert.equal(pieces(py, 'for x in y: pass """ done', doc.state)[0][0], 'string')
  assert.equal(tokenizeLine(py, 'text """ x = 1', doc.state).state, 0)
  assert.equal(kindOf(py, 'text """ x = 1', 'x', doc.state), null)
  // A one-line triple string opens nothing.
  assert.equal(tokenizeLine(py, 'x = """one"""', 0).state, 0)
})

test('an unclosed single-line string ends with its line', () => {
  const ts = languageFor('a.ts')
  const out = tokenizeLine(ts, 'const s = "oops', 0)
  assert.equal(out.state, 0)
  assert.equal(kindOf(ts, 'const s = "oops', '"oops'), 'string')
})

test('html escapes < > & and both quotes inside strings, comments and code', () => {
  const ts = languageFor('a.ts')
  const out = highlightLine(ts, 'x = "<a href=\'u\'>&" // <b> & "q"', 0).html
  assert.ok(!out.includes('<a href'))
  assert.ok(!out.includes('<b>'))
  assert.ok(out.includes('&lt;a href=&#39;u&#39;&gt;&amp;'))
  assert.ok(out.includes('&lt;b&gt; &amp; &quot;q&quot;'))
  assert.ok(out.includes('<span class="c-syn_str">'))
  assert.equal(
    highlightLine(languageFor('x.unknown'), '<script>"&"</script>').html,
    '&lt;script&gt;&quot;&amp;&quot;&lt;/script&gt;',
  )
})

test('json: keys differ from string values', () => {
  const json = languageFor('a.json')
  const line = '  "name": "git-trace", "n": -1.5e3, "ok": true, "x": null'
  assert.equal(kindOf(json, line, '"name"'), 'property')
  assert.equal(kindOf(json, line, '"git-trace"'), 'string')
  assert.equal(kindOf(json, line, '1.5e3'), 'number')
  assert.equal(kindOf(json, line, 'true'), 'keyword')
  assert.equal(kindOf(json, line, 'null'), 'keyword')
})

test('css: properties, selectors, colours, units, at-rules and comments across lines', () => {
  const css = languageFor('a.css')
  assert.equal(kindOf(css, '  background-color: #1a2b3c;', 'background-color'), 'property')
  assert.equal(kindOf(css, '  background-color: #1a2b3c;', '#1a2b3c'), 'number')
  assert.equal(kindOf(css, '  margin: 0 12px;', '12px'), 'number')
  assert.equal(kindOf(css, '.card:hover > #main {', '.card'), 'type')
  assert.equal(kindOf(css, '.card:hover > #main {', ':hover'), 'function')
  assert.equal(kindOf(css, '@media (min-width: 600px) {', '@media'), 'keyword')
  assert.equal(kindOf(css, '  width: calc(100% - 2px);', 'calc'), 'function')
  assert.equal(kindOf(css, '  --accent: red;', '--accent'), 'property')
  const open = tokenizeLine(css, '/* a: b', 0)
  assert.deepEqual(pieces(css, 'color: red */', open.state)[0], ['comment', 'color: red */'])
  assert.equal(kindOf(languageFor('a.scss'), '// note', '// note'), 'comment')
})

test('markup: tags, attributes, values, comments across lines, script and style bodies', () => {
  const html = languageFor('a.html')
  const line = '<a class="nav" href=x data-n=\'1\'>Home</a>'
  assert.equal(kindOf(html, line, 'a'), 'tag')
  assert.equal(kindOf(html, line, 'class'), 'attr')
  assert.equal(kindOf(html, line, '"nav"'), 'string')
  assert.equal(kindOf(html, line, 'x'), 'string')
  assert.equal(kindOf(html, line, 'Home'), null)
  assert.equal(kindOf(html, '<!DOCTYPE html>', '<!DOCTYPE html>'), 'keyword')

  const open = tokenizeLine(html, '<!-- one <b>', 0)
  assert.notEqual(open.state, 0)
  const closed = tokenizeLine(html, 'two --> <i>', open.state)
  assert.equal(closed.state, 0)
  assert.deepEqual(pieces(html, 'two --> <i>', open.state)[0], ['comment', 'two -->'])

  // A tag that stays open across lines keeps colouring attributes, and so does a quoted value.
  const tag = tokenizeLine(html, '<input type="te', 0)
  assert.notEqual(tag.state, 0)
  const rest = pieces(html, 'xt" disabled>', tag.state)
  assert.deepEqual(rest[0], ['string', 'xt"'])
  assert.equal(kindOf(html, 'xt" disabled>', 'disabled', tag.state), 'attr')

  const vue = languageFor('a.vue')
  const script = tokenizeLine(vue, '<script lang="ts">', 0)
  assert.notEqual(script.state, 0)
  assert.equal(kindOf(vue, 'const n: number = 1', 'const', script.state), 'keyword')
  assert.equal(kindOf(vue, 'const n: number = 1', '1', script.state), 'number')
  // A comment inside the script carries on the embedded language's own state.
  const comment = tokenizeLine(vue, '/* x', script.state)
  assert.equal(kindOf(vue, 'y */ const', 'const', comment.state), 'keyword')
  assert.equal(pieces(vue, 'y */ const', comment.state)[0][0], 'comment')
  assert.equal(tokenizeLine(vue, '</script>', script.state).state, 0)
  assert.equal(kindOf(vue, 'const n', 'const n', 0), null)
  const style = tokenizeLine(vue, '<style>', 0).state
  assert.equal(kindOf(vue, '  color: red;', 'color', style), 'property')
})

test('markdown: headings, fenced blocks across lines, inline code, emphasis and links', () => {
  const md = languageFor('a.md')
  assert.deepEqual(pieces(md, '## Install', 0), [['heading', '## Install']])
  const fence = tokenizeLine(md, '~~~sh', 0)
  assert.notEqual(fence.state, 0)
  assert.deepEqual(pieces(md, '# not a heading', fence.state), [['string', '# not a heading']])
  assert.equal(tokenizeLine(md, '~~~', fence.state).state, 0)
  const code = TICK + 'git log' + TICK
  const line = '- use ' + code + ' and **bold** or [docs](http://x.io)'
  assert.equal(kindOf(md, line, '- '), 'punct')
  assert.equal(kindOf(md, line, code), 'string')
  assert.equal(kindOf(md, line, '**bold**'), 'emph')
  assert.equal(kindOf(md, line, '[docs]'), 'function')
  assert.equal(kindOf(md, line, '(http://x.io)'), 'string')
  assert.equal(kindOf(md, 'snake_case_name stays plain', 'snake_case_name stays plain'), null)
})

test('yaml: keys, values, anchors and comments', () => {
  const yaml = languageFor('a.yml')
  assert.equal(kindOf(yaml, 'name: git-trace # app', 'name'), 'property')
  assert.equal(kindOf(yaml, 'name: git-trace # app', '# app'), 'comment')
  assert.equal(kindOf(yaml, '  - port: 8080', 'port'), 'property')
  assert.equal(kindOf(yaml, '  - port: 8080', '8080'), 'number')
  assert.equal(kindOf(yaml, 'on: true', 'true'), 'keyword')
  assert.equal(kindOf(yaml, 'url: http://x.io/a', 'url'), 'property')
  assert.equal(kindOf(yaml, 'base: &base', '&base'), 'type')
  assert.equal(kindOf(yaml, '  - plain item', 'plain item'), null)
})

test('shell: variables, flags, commands, assignments and comments', () => {
  const sh = languageFor('run.sh')
  const line = 'FOO=1 git commit --amend "$HOME/x" # done'
  assert.equal(kindOf(sh, line, 'FOO'), 'property')
  assert.equal(kindOf(sh, line, '--amend'), 'attr')
  assert.equal(kindOf(sh, line, '"$HOME/x"'), 'string')
  assert.equal(kindOf(sh, line, '# done'), 'comment')
  assert.equal(kindOf(sh, 'echo $HOME and \x24{#items[@]}', '$HOME'), 'property')
  assert.equal(kindOf(sh, 'echo $HOME and \x24{#items[@]}', '\x24{#items[@]}'), 'property')
  assert.equal(kindOf(sh, 'if grep -q x f; then', 'grep'), 'function')
  assert.equal(kindOf(sh, 'if grep -q x f; then', 'if'), 'keyword')
})

test('go, rust, python, java, c, c++, c#, kotlin basics', () => {
  const goLang = languageFor('a.go')
  assert.equal(kindOf(goLang, 'func (s *Server) Start() error {', 'Start'), 'function')
  assert.equal(kindOf(goLang, 'func (s *Server) Start() error {', 'error'), 'type')
  assert.notEqual(tokenizeLine(goLang, 'q := ' + TICK + 'select', 0).state, 0)

  const rust = languageFor('a.rs')
  const sig = "fn get<'a>(v: &'a str) -> Option<u8> {"
  assert.equal(kindOf(rust, 'println!("{}", x);', 'println'), 'function')
  assert.equal(kindOf(rust, sig, 'get'), 'function')
  assert.equal(kindOf(rust, sig, "'a"), 'type')
  assert.equal(kindOf(rust, '#[derive(Debug)]', '#[derive(Debug)]'), 'type')
  assert.equal(kindOf(rust, "let c = 'x';", "'x'"), 'string')

  const py = languageFor('a.py')
  assert.equal(kindOf(py, 'def load(path: str) -> None:', 'load'), 'function')
  assert.equal(kindOf(py, 'def load(path: str) -> None:', 'None'), 'keyword')
  assert.equal(kindOf(py, 'class Repo(Base):', 'Repo'), 'type')
  assert.equal(kindOf(py, 'x = f"a{b}" # c', 'f"a{b}"'), 'string')
  assert.equal(kindOf(py, '@app.route("/")', '@app.route'), 'function')

  const java = languageFor('A.java')
  assert.equal(kindOf(java, '@Override public int size() {', '@Override'), 'function')
  assert.equal(kindOf(java, '@Override public int size() {', 'int'), 'type')
  assert.equal(kindOf(languageFor('a.c'), '#include <stdio.h>', '#include'), 'keyword')
  assert.equal(kindOf(languageFor('a.c'), '#include <stdio.h>', '<stdio.h>'), 'string')
  assert.equal(kindOf(languageFor('a.cpp'), 'std::vector<int> v;', 'vector'), 'type')
  assert.equal(kindOf(languageFor('a.cs'), 'public async Task Run() {', 'Task'), 'type')
  assert.equal(kindOf(languageFor('a.kt'), 'fun main(args: Array<String>) {', 'main'), 'function')
})

test('jsx: a tag after "(" or "return" is a tag; a comparison is not', () => {
  const tsx = languageFor('a.tsx')
  assert.equal(kindOf(tsx, 'return <Panel title="x">{y}</Panel>', '<Panel'), 'tag')
  assert.equal(kindOf(tsx, 'if (a < b && c > d) go()', '<'), 'punct')
  assert.equal(kindOf(tsx, 'const s = useState("x")', 'useState'), 'function')
})

test('lines past the limit stay uncoloured and keep the state', () => {
  const ts = languageFor('a.ts')
  const long = 'const a = "' + 'x'.repeat(MAX_LINE) + '"'
  const out = tokenizeLine(ts, long, 0)
  assert.deepEqual(out.tokens, [{ kind: null, end: long.length }])
  assert.equal(tokenizeLine(ts, long, 1).state, 1)
})

test('highlightText splits lines, drops carriage returns and carries state', () => {
  const html = highlightText(languageFor('a.ts'), '/* a\r\nb */ let c\r\n')
  assert.equal(html.length, 3)
  assert.ok(html[0].includes('c-syn_com'))
  assert.ok(html[1].startsWith('<span class="c-syn_com">b */</span>'))
  assert.ok(html[1].includes('<span class="c-syn_kw">let</span>'))
  assert.ok(!html[0].includes('\r'))
})

test('the line highlighter gives the same html in any order of asking', () => {
  const ts = languageFor('a.ts')
  const lines = [
    '/* open',
    'still',
    '*/ const a = 1',
    'const t = ' + TICK + 'x',
    'y' + TICK + ' + 2',
  ]
  const rows = (i: number): RowInput => ({ text: lines[i], lang: ts })
  const expected = highlightText(ts, lines.join('\n'))
  const jumpy = createLineHighlighter(lines.length, rows)
  for (const i of [4, 1, 3, 0, 2]) assert.equal(jumpy.html(i), expected[i])
  const again = createLineHighlighter(lines.length, rows)
  for (let i = 0; i < lines.length; i++) assert.equal(again.html(i), expected[i])
  assert.equal(again.html(99), null)
})

test('a diff keeps the old and the new text apart and resets at a hunk', () => {
  const ts = languageFor('a.ts')
  // A comment opens in an added line; the removed line belongs to the old text, which never saw it.
  const rows: (RowInput | null)[] = [
    null,
    { text: 'const a = 1', lang: ts },
    { text: '/* added', lang: ts, side: 'new' },
    { text: 'const gone = 1', lang: ts, side: 'old' },
    { text: 'const kept = 2', lang: ts, side: 'new' },
    null,
    { text: 'const fresh = 3', lang: ts },
  ]
  const hl = createLineHighlighter(rows.length, (i) => rows[i])
  assert.equal(hl.html(0), null)
  assert.ok(hl.html(3)?.includes('c-syn_kw'))
  assert.ok(hl.html(4)?.includes('c-syn_com'))
  assert.ok(!hl.html(4)?.includes('c-syn_kw'))
  assert.ok(hl.html(6)?.includes('c-syn_kw'))
})

test('a mark wraps the changed span over the token colours with balanced tags', () => {
  const ts = languageFor('a.ts')
  const text = 'call("abc", 12)'
  const tokens = tokenizeLine(ts, text, 0).tokens
  const html = tokensToHtml(text, tokens, [6, 10])
  assert.ok(html.includes('<mark>'))
  assert.equal(html.match(/<mark>/g)?.length, html.match(/<\/mark>/g)?.length)
  assert.equal(html.replace(/<[^>]*>/g, ''), text.replace(/"/g, '&quot;'))
  const hl = createLineHighlighter(1, () => ({ text, lang: ts }))
  assert.equal(hl.html(0, [6, 10]), html)
  // A mark running to the end of the line closes too.
  assert.ok(tokensToHtml(text, tokens, [10, text.length]).endsWith('</mark>'))
  // The string is cut where the mark starts, so it is two spans.
  assert.equal(spans(html, 'c-syn_str').length, 2)
})
