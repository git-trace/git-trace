// The todo list written from the dialog's steps: what each step becomes, and the plans that are refused.
import { assert, test } from 'orca/testing'
import { buildTodo, rewordLine } from './rebase.todo.ts'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)

test('steps become todo lines in the chosen order; a reword picks, then sets the message', () => {
  const todo = buildTodo(
    [
      { hash: C, action: 'pick' },
      { hash: A, action: 'reword', message: 'new subject' },
      { hash: B, action: 'fixup' },
    ],
    [A, B, C],
  )
  assert.equal(todo, `pick ${C}\npick ${A}\n${rewordLine('new subject')}\nfixup ${B}\n`)
})

test('a message becomes one quoted shell word per line, quotes and all', () => {
  assert.equal(
    rewordLine("it's done\r\n\nbody `x` $HOME"),
    "exec printf '%s\\n' 'it'\\''s done' '' 'body `x` $HOME' | git commit --amend --only --allow-empty --file=-",
  )
})

test('refuses plans that are not a reordering of the replayed commits', () => {
  const replayed = [A, B]
  const refused = [
    [{ hash: A, action: 'pick' }],
    [
      { hash: A, action: 'pick' },
      { hash: A, action: 'pick' },
    ],
    [
      { hash: A, action: 'pick' },
      { hash: C, action: 'pick' },
    ],
    [
      { hash: A, action: 'exec' },
      { hash: B, action: 'pick' },
    ],
    [
      { hash: A, action: 'drop' },
      { hash: B, action: 'squash' },
    ],
    [
      { hash: A, action: 'drop' },
      { hash: B, action: 'drop' },
    ],
    [
      { hash: A, action: 'reword', message: '  ' },
      { hash: B, action: 'pick' },
    ],
    'pick everything',
  ]
  for (const steps of refused) assert.throws(() => buildTodo(steps, replayed))
})
