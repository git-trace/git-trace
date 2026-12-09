// Message cleaning and argument building for commits.
import { assert, test } from 'orca/testing'
import { cleanMessage, commitArgv } from './commit.args.ts'

test('cleanMessage trims text and treats non-text as empty', () => {
  assert.equal(cleanMessage('  fix: crash \n\n'), 'fix: crash')
  assert.equal(cleanMessage(undefined), '')
  assert.equal(cleanMessage(null), '')
  assert.equal(cleanMessage('   '), '')
})

test('commitArgv reads a message from stdin', () => {
  assert.deepEqual(commitArgv({}, true), ['commit', '--file=-'])
})

test('commitArgv puts the flags before the message source', () => {
  assert.deepEqual(commitArgv({ all: true, amend: true }, true), [
    'commit',
    '--all',
    '--amend',
    '--file=-',
  ])
})

test('an amend without a message keeps the old one', () => {
  assert.deepEqual(commitArgv({ amend: true }, false), ['commit', '--amend', '--no-edit'])
})
