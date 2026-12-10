// The extension declares the same commands, settings and editor tabs as orca-plugin.json, so the
// two hosts never drift apart.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { STUB_EDITORS, VSCODE_ONLY_SETTINGS } from './constants/extension.constants.ts'

const appDir = path.resolve(import.meta.dirname, '..')
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const orca = read(path.resolve(appDir, '..', 'plugin', 'orca-plugin.json')).contributes
const vscode = read(path.join(appDir, 'package.json')).contributes

test('every Orca command is a VS Code command with the same title', () => {
  assert.deepEqual(
    vscode.commands.map((c: { command: string; category: string; title: string }) => [
      c.command,
      `${c.category}: ${c.title}`,
    ]),
    orca.commands.map((c: { id: string; title: string }) => [c.id, c.title]),
  )
})

test('every Orca setting is a gitTrace.* setting with the same type, default and choices', () => {
  const props = vscode.configuration.properties
  const shared = Object.keys(props).filter(
    (key) => !VSCODE_ONLY_SETTINGS.includes(key.slice('gitTrace.'.length)),
  )
  assert.deepEqual(
    shared,
    orca.settings.map((s: { key: string }) => `gitTrace.${s.key}`),
  )
  for (const s of orca.settings) {
    const p = props[`gitTrace.${s.key}`]
    assert.deepEqual(
      [p.type, p.default, p.enum, p.minimum, p.maximum],
      [s.type, s.default, s.enum, s.minimum, s.maximum],
      s.key,
    )
  }
})

test('settings only VS Code has are declared there and unknown to Orca', () => {
  for (const key of VSCODE_ONLY_SETTINGS) {
    assert.ok(vscode.configuration.properties[`gitTrace.${key}`], key)
    assert.ok(!orca.settings.some((s: { key: string }) => s.key === key), key)
  }
})

test('every Orca editor tab opens the same files in VS Code', () => {
  const declared = vscode.customEditors.map(
    (e: { viewType: string; selector: { filenamePattern: string }[] }) => [
      e.viewType,
      e.selector.map((s) => s.filenamePattern),
    ],
  )
  assert.deepEqual(
    declared,
    orca.customEditors.map((e: { id: string; extensions: string[] }) => [
      `gitTrace.${e.id}`,
      e.extensions.map((x) => `*${x}`),
    ]),
  )
  assert.deepEqual(
    STUB_EDITORS.map((e) => [e.viewType, `*${e.ext}`]),
    declared.map(([type, [pattern]]: [string, string[]]) => [type, pattern]),
  )
})
