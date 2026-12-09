// Stash titles and keys shown in the changes list.
import { assert, test } from 'orca/testing'
import { stashKey, stashTitle, stashTooltip } from './stash.format.ts'

const entry = (message: string) => ({
  ref: 'stash@{2}',
  sha: 'abc123',
  date: 1_700_000_000,
  message,
})

test('a user message loses only the branch prefix', () => {
  assert.equal(stashTitle(entry('On feature/x: try the cache')), 'try the cache')
})

test('an automatic message becomes WIP plus the commit subject', () => {
  assert.equal(stashTitle(entry('WIP on (no branch): 1a2b3c4 fix typo')), 'WIP: fix typo')
})

test('an empty message falls back to the ref', () => {
  assert.equal(stashTitle(entry('')), 'stash@{2}')
})

test('the key follows the commit and the tooltip starts with ref and message', () => {
  assert.equal(stashKey(entry('x')), 'stash:abc123')
  assert.ok(stashTooltip(entry('note')).startsWith('stash@{2}: note\n'))
})
