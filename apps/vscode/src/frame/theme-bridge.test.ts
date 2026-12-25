// The theme bridge: the plugin's main colour has to stand out and its fields have to be readable in
// every VS Code theme.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const css = readFileSync(path.join(import.meta.dirname, 'theme-bridge.css'), 'utf8')

test('dark high contrast does not take its main colour from the black buttons', () => {
  const rule = /body\.vscode-high-contrast:not\(\.vscode-high-contrast-light\)\) \{([^}]*)\}/
  const body = rule.exec(css)?.[1] ?? ''
  assert.match(body, /--orca-primary: var\(--vscode-focusBorder\)/)
  assert.match(body, /--orca-primary-foreground: var\(--vscode-editor-background\)/)
})

test('fields take the colour of an input, not of its border', () => {
  // The plugin's styles use --orca-input only as the background of its fields.
  assert.match(css, /--orca-input: var\(--vscode-input-background, transparent\)/)
})
