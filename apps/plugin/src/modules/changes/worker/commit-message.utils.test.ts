// The commit message prompt and the cleanup of an agent's answer.
import { assert, test } from 'orca/testing'
import { MAX_DIFF_CHARS, buildCommitPrompt, cleanCommitMessage } from './commit-message.utils.ts'

test('the prompt carries the recent subjects, the stat and the diff', () => {
  const prompt = buildCommitPrompt({
    subjects: ['feat(log): page the graph', 'fix: keep the drawer open'],
    stat: ' a.ts | 2 +-\n',
    diff: 'diff --git a/a.ts b/a.ts\n-old\n+new\n',
  })
  assert.match(
    prompt,
    /Recent commit subjects:\nfeat\(log\): page the graph\nfix: keep the drawer open\n/,
  )
  assert.match(prompt, /Files changed:\n a\.ts \| 2 \+-\n/)
  assert.ok(prompt.endsWith('-old\n+new'))
})

test('a first commit has no subjects and a long diff is cut', () => {
  const prompt = buildCommitPrompt({
    subjects: [],
    stat: '',
    diff: 'x'.repeat(MAX_DIFF_CHARS + 10),
  })
  assert.match(prompt, /\(none: this is the first commit\)/)
  assert.ok(prompt.endsWith('[the rest of the diff is left out]'))
  assert.ok(!prompt.includes('x'.repeat(MAX_DIFF_CHARS + 1)))
})

test('cleanCommitMessage drops fences, labels, quotes and extra blank lines', () => {
  assert.equal(cleanCommitMessage('```text\nfeat: add x\n\nwhy  \n```'), 'feat: add x\n\nwhy')
  assert.equal(cleanCommitMessage('Commit message: fix: y'), 'fix: y')
  assert.equal(cleanCommitMessage('"fix: quoted"'), 'fix: quoted')
  assert.equal(cleanCommitMessage('feat: a\n\n\n\nbody'), 'feat: a\n\nbody')
  assert.equal(cleanCommitMessage('  plain subject  \n'), 'plain subject')
})
