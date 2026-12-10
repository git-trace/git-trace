// Every page of the plugin turns into a webview page: bundled files, frame shim first, CSP, names.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { toWebviewHtml } from './html-template.utils.ts'

const pluginSrc = path.resolve(import.meta.dirname, '..', '..', '..', 'plugin', 'src')
const page = { base: 'https://w/dist', cspSource: 'https://w', nonce: 'abc', hostName: 'VS Code' }

for (const [name, css, script] of [
  ['panel', 'main', 'panel-main'],
  ['merge', 'merge', 'merge-main'],
  ['diff', 'diff', 'diff-main'],
  ['blame', 'blame', 'blame-main'],
]) {
  test(`${name}.html loads the bundled files after the frame shim`, () => {
    const html = toWebviewHtml(readFileSync(path.join(pluginSrc, `${name}.html`), 'utf8'), {
      ...page,
      surface: name === 'panel' ? 'panel' : 'editor',
    })
    const shim = html.indexOf('<script nonce="abc" src="https://w/dist/orca-frame.js"></script>')
    const bundle = html.indexOf(
      `<script nonce="abc" src="https://w/dist/${script}.js" type="module">`,
    )
    assert.ok(shim > 0 && bundle > shim)
    const ownCss = html.indexOf(`<link href="https://w/dist/${css}.css" rel="stylesheet" />`)
    assert.ok(ownCss > 0 && html.indexOf('theme-bridge.css') > ownCss)
    assert.match(html, /content="default-src 'none'; [^"]*script-src 'nonce-abc'"/)
    assert.doesNotMatch(html, /\.ts"|\.\/assets/)
  })
}

test('the panel names VS Code where it named Orca, across line breaks too', () => {
  const html = toWebviewHtml(readFileSync(path.join(pluginSrc, 'panel.html'), 'utf8'), {
    ...page,
    surface: 'panel',
  })
  assert.doesNotMatch(html, /in\s+Orca/)
  assert.match(html, /also opens it in VS Code/)
  assert.match(html, /<html lang="en" data-surface="panel">/)
})

test('a page without the expected tags is refused', () => {
  assert.throws(() => toWebviewHtml('<html lang="en"></html>', { ...page, surface: 'editor' }))
})
