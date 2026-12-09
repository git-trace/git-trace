// Commit box rules: hint, button captions, click planning and push-rejection detection.
import { assert, test } from 'orca/testing'
import {
  SUBJECT_LIMIT,
  buttonState,
  isPushRejection,
  planCommit,
  subjectHint,
  successCaption,
} from './commit-form.logic.ts'

test('subjectHint counts only the first line', () => {
  assert.deepEqual(subjectHint('feat: add\n\nlong body of text'), {
    text: '9/72',
    over: false,
    title: 'Subject line length',
  })
})

test('subjectHint is blank for an empty message and flags a long subject', () => {
  assert.equal(subjectHint('').text, '')
  const long = subjectHint('x'.repeat(SUBJECT_LIMIT + 1))
  assert.equal(long.over, true)
  assert.equal(long.text, '73/72')
  assert.equal(subjectHint('y'.repeat(SUBJECT_LIMIT)).over, false)
})

test('buttonState follows the staged count and amend', () => {
  assert.deepEqual(buttonState({ staged: 0, unstaged: 0 }, false), {
    disabled: true,
    commitLabel: 'Commit',
    pushLabel: 'Commit and push',
  })
  assert.deepEqual(buttonState({ staged: 3, unstaged: 1 }, false), {
    disabled: false,
    commitLabel: 'Commit 3 staged',
    pushLabel: 'Commit and push',
  })
  assert.deepEqual(buttonState({ staged: 0, unstaged: 0 }, true), {
    disabled: false,
    commitLabel: 'Amend commit',
    pushLabel: 'Amend and push',
  })
  assert.equal(buttonState({ staged: 0, unstaged: 2 }, false).disabled, false)
})

test('planCommit asks for a message first, then for what to commit', () => {
  const base = { text: 'msg', amend: false, staged: 0, unstaged: 0 }
  assert.equal(planCommit({ ...base, text: '' }), 'need-message')
  assert.equal(planCommit({ ...base, text: '', amend: true }), 'send')
  assert.equal(planCommit({ ...base, staged: 1 }), 'send')
  assert.equal(planCommit({ ...base, unstaged: 4 }), 'confirm-commit-all')
  assert.equal(planCommit(base), 'nothing-to-commit')
  assert.equal(planCommit({ ...base, amend: true }), 'send')
})

test('successCaption names the outcome', () => {
  assert.equal(successCaption(true, true), 'Committed and pushed')
  assert.equal(successCaption(false, true), 'Commit amended')
  assert.equal(successCaption(false, false), 'Committed')
})

test('isPushRejection reads the error code or the message prefix', () => {
  assert.equal(isPushRejection('push_failed', ''), true)
  assert.equal(isPushRejection('', 'Committed, but the push failed: rejected'), true)
  assert.equal(isPushRejection('', 'nothing to commit'), false)
})
