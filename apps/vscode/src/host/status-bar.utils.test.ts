// Orca status bar fields on a VS Code item.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { barBackground, barText } from './status-bar.utils.ts'

test('known icons become codicons before the text', () => {
  assert.equal(barText({ icon: 'branch', text: 'main ↑1' }), '$(git-branch) main ↑1')
  assert.equal(barText({ icon: 'branch' }), '$(git-branch)')
  assert.equal(barText({ icon: 'rocket', text: 'main' }), 'main')
})

test('only warning and danger tones colour the item', () => {
  assert.equal(barBackground('warning'), 'statusBarItem.warningBackground')
  assert.equal(barBackground('danger'), 'statusBarItem.errorBackground')
  assert.equal(barBackground('accent'), null)
  assert.equal(barBackground(undefined), null)
})
