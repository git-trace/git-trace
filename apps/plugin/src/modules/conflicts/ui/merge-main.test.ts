// What the merge tab says when it cannot show or save a conflict, on a stand-in document.
import { assert, test } from 'orca/testing'
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'

const REPO = '/work/app'
const PATH = 'big.txt'

const listed = {
  op: 'merge',
  oursLabel: 'main',
  theirsLabel: 'topic',
  files: [{ path: PATH, code: 'UU', type: 'both modified' }],
}
const whole = (text: string) => ({ sha: 'a'.repeat(40), text, parts: 1 })
const conflict = {
  path: PATH,
  base: whole('one\ntwo\n'),
  ours: whole('one\nours\n'),
  theirs: whole('one\nours\n'),
  current: whole('one\nours\n'),
  whole: false,
  deleted: null,
  mode: '100644',
}

type Answer = () => unknown
const answers: Record<string, Answer> = {}
const refuse =
  (message: string): Answer =>
  () => {
    throw new Error(message)
  }

const page = installFakePanel(({ name }) => (answers[name] ?? refuse(`no answer for ${name}`))())
Object.assign((globalThis as unknown as { orca: object }).orca, {
  document: {
    get: async () => ({
      content: { kind: 'text', text: JSON.stringify({ v: 1, repo: REPO, path: PATH }) },
    }),
  },
})

/** Loads the entry again: it reads its stub and the conflict as soon as it is imported. */
let opened = 0
const openTab = async (): Promise<string> => {
  page.requests.length = 0
  page.find('#state').innerHTML = ''
  await import(`./merge-main.ts?tab=${opened++}`)
  await page.settle()
  return page.find('#state').innerHTML
}

test('a conflict that cannot be read says why, not that it was resolved', async () => {
  answers['git.conflicts'] = () => listed
  answers['git.conflict'] = refuse('git.conflict answered with more than 1 MiB')
  const card = await openTab()
  assert.match(card, /Could not read the conflict/)
  assert.match(card, /answered with more than 1 MiB/)
  assert.ok(!card.includes('is not in conflict'))
})

test('a file that left the conflict list is said to be resolved', async () => {
  answers['git.conflicts'] = () => ({ ...listed, files: [] })
  answers['git.conflict'] = refuse(`${PATH} is not in conflict`)
  assert.match(await openTab(), /is not in conflict/)
})

test('a Result that could not be saved stays in the editor, and Apply works again', async () => {
  answers['git.conflicts'] = () => listed
  answers['git.conflict'] = () => conflict
  answers['git.action'] = refuse('index.lock exists')
  assert.equal(await openTab(), '')
  assert.equal(page.find('#editor').hidden, false)
  const apply = (): void => page.find('.p-merge').fire('click', { button: { m: 'apply' } })
  const saves = () => page.requests.filter((r) => r.name === 'git.action').length

  // A second press while the first is still being saved is not a second save.
  apply()
  apply()
  await page.settle()
  assert.equal(saves(), 1)
  assert.equal(page.find('#editor').hidden, false)

  answers['git.action'] = () => ({ message: '' })
  answers['git.conflicts'] = () => ({ ...listed, files: [] })
  apply()
  await page.settle()
  assert.equal(saves(), 2)
  assert.match(page.find('#state').innerHTML, /is resolved/)
})
