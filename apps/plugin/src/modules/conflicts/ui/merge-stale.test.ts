// The merge tab when the conflict it was opened on is no longer the one in the repository: the rebase
// went on, or the file was edited or resolved elsewhere. What the person merged must not be lost.
import { assert, test } from 'orca/testing'
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'

const REPO = '/work/app'
const PATH = 'poem.txt'

const listed = {
  op: 'rebase',
  oursLabel: 'main',
  theirsLabel: 'topic',
  files: [{ path: PATH, code: 'UU', type: 'both modified' }],
}
const version = (text: string) => ({ sha: 'a'.repeat(40), text, parts: 1 })
const conflict = (stamp: string, theirs: string) => ({
  path: PATH,
  stamp,
  base: version('one\ntwo\n'),
  ours: version('one\nours\n'),
  theirs: version(`one\n${theirs}\n`),
  current: version('<<<<<<< ours\n'),
  whole: false,
  deleted: null,
  mode: '100644',
})

const refused = (): never => {
  throw new Error(`${PATH} changed after this tab read it, so nothing was written`)
}

let opened = 0

/** A merge tab on a page of its own, showing the conflict of step 1. */
const openTab = async (whole: false | 'binary' = false) => {
  /** The repository: which conflict it has (null: none), and what a write leads to. */
  const repo = {
    stamp: 'step 1' as string | null,
    write: (): unknown => ({ output: '' }),
    /** The writes still at work, when one takes longer than a request may. */
    jobs: [] as object[],
    /** Reading the conflict takes until this settles. */
    slowness: Promise.resolve() as Promise<unknown>,
    /** Every read of the list of conflicts, or of the conflict itself, fails. */
    broken: null as 'git.conflicts' | 'git.conflict' | null,
  }
  const failIfBroken = (name: string): void => {
    if (repo.broken === name) throw new Error('the worker is busy')
  }
  const read = (): unknown => {
    if (repo.stamp === null) throw new Error(`${PATH} is not in conflict`)
    return { ...conflict(repo.stamp, `theirs-${repo.stamp.replace(' ', '-')}`), whole }
  }
  const page = installFakePanel(({ name }) => {
    switch (name) {
      case 'git.conflicts':
        return repo.slowness.then(() => {
          failIfBroken(name)
          return repo.stamp === null ? { ...listed, files: [] } : listed
        })
      case 'git.conflict':
        return repo.slowness.then(() => {
          failIfBroken(name)
          return read()
        })
      case 'git.conflictStamp':
        return { stamp: repo.stamp }
      case 'git.action':
        return repo.write()
      case 'git.jobs':
        return { jobs: repo.jobs }
      default:
        return {}
    }
  })
  const { orca } = globalThis as unknown as { orca: object }
  Object.assign(orca, {
    document: {
      get: async () => ({
        content: { kind: 'text', text: JSON.stringify({ v: 1, repo: REPO, path: PATH }) },
      }),
    },
  })
  let focused = (): void => {}
  const onWindow = (type: string, listener: () => void): void => {
    if (type === 'focus') focused = listener
  }
  Object.assign(globalThis, { addEventListener: onWindow })
  const made: ReturnType<typeof page.find>[] = []
  const doc = document as unknown as { createElement: () => (typeof made)[number] }
  const { createElement } = doc
  doc.createElement = () => {
    made.push(createElement())
    return made[made.length - 1]
  }
  page.find('.js-stale').hidden = true
  await import(`./merge-main.ts?stale=${opened++}`)
  await page.settle()

  const press = async (root: string, at: Record<string, Record<string, string>>): Promise<void> => {
    page.find(root).fire('click', at)
    await page.settle()
  }
  return {
    repo,
    writes: () => page.requests.filter((r) => r.name === 'git.action').map((r) => r.input),
    card: () => page.find('#state').innerHTML,
    editorShown: () => !page.find('#editor').hidden,
    notice: () => (page.find('.js-stale').hidden ? '' : page.find('.js-stale_text').textContent),
    theirs: () => page.find('.p-merge').querySelector('[data-col="theirs"]')?.innerHTML ?? '',
    copied: () => copied,
    settle: page.settle,
    toasts: () => made.map((el) => el.innerHTML).join(''),
    takeOurs: () => press('.p-merge', { button: { take: 'ours', i: '1' } }),
    apply: () => press('.p-merge', { button: { m: 'apply' } }),
    acceptOurs: () => press('.p-merge', { button: { m: 'ours' } }),
    pressNotice: (s: string) => press('.js-stale', { '[data-s]': { s } }),
    pressCard: (s: string) => press('#state', { '[data-s]': { s } }),
    answerDialog: async (agree: boolean) => {
      const form = page.find('.p-modal').querySelector('form') as ReturnType<typeof page.find>
      if (agree) form.fire('submit')
      else form.querySelector('.js-cancel')?.fire('click')
      await page.settle()
    },
    comeToFront: async () => {
      focused()
      await page.settle()
    },
    repoChanged: async () => {
      page.emit('repo.changed', { repo: REPO })
      await page.settle()
    },
    jobEnds: async (state: 'done' | 'failed', text: string) => {
      repo.jobs = repo.jobs.map((job) => ({ ...job, state, text }))
      page.emit('jobs.changed', { jobs: repo.jobs })
      await page.settle()
    },
  }
}

let copied = ''
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { writeText: async (text: string) => void (copied = text) } },
})

test('Apply names the conflict that was on screen', async () => {
  const tab = await openTab()
  await tab.takeOurs()
  await tab.apply()
  assert.deepEqual(
    tab.writes().map((w) => [w.op, w.path, w.stamp]),
    [['writeResolved', PATH, 'step 1']],
  )
  assert.match(tab.card(), /is resolved/)
})

test('a refused Apply keeps the Result, offers a copy, and reloads when asked', async () => {
  const tab = await openTab()
  await tab.takeOurs()
  tab.repo.stamp = 'step 2'
  tab.repo.write = refused
  await tab.apply()
  assert.equal(tab.editorShown(), true)
  assert.match(tab.theirs(), /theirs-step-1/)
  assert.match(tab.notice(), /changed/)

  await tab.pressNotice('copy')
  assert.equal(tab.copied(), 'one\nours\n')

  // Reloading drops what was merged here, so it asks first.
  await tab.pressNotice('reload')
  await tab.answerDialog(false)
  assert.match(tab.theirs(), /theirs-step-1/)
  await tab.pressNotice('reload')
  await tab.answerDialog(true)
  assert.match(tab.theirs(), /theirs-step-2/)
  assert.equal(tab.notice(), '')

  tab.repo.write = () => ({ output: '' })
  await tab.takeOurs()
  await tab.apply()
  assert.equal(tab.writes().at(-1)?.stamp, 'step 2')
})

test('a conflict resolved elsewhere does not take unsaved work off the screen', async () => {
  const tab = await openTab()
  await tab.takeOurs()
  tab.repo.stamp = null
  await tab.repoChanged()
  assert.equal(tab.editorShown(), true)
  assert.match(tab.notice(), /resolved/)
  await tab.pressNotice('copy')
  assert.equal(tab.copied(), 'one\nours\n')
})

test('a tab nothing was done in follows the conflict by itself', async () => {
  const tab = await openTab()
  tab.repo.stamp = 'step 2'
  await tab.repoChanged()
  assert.equal(tab.editorShown(), true)
  assert.match(tab.theirs(), /theirs-step-2/)
  assert.equal(tab.notice(), '')
  tab.repo.stamp = null
  await tab.repoChanged()
  assert.match(tab.card(), /is not in conflict/)
})

test('work started while the new conflict is being read is kept', async () => {
  const tab = await openTab()
  tab.repo.stamp = 'step 2'
  let arrive = (): void => {}
  tab.repo.slowness = new Promise<void>((done) => (arrive = done))
  await tab.repoChanged()
  await tab.takeOurs()
  arrive()
  await tab.repoChanged()
  assert.match(tab.theirs(), /theirs-step-1/)
  assert.match(tab.notice(), /changed/)
})

for (const broken of ['git.conflicts', 'git.conflict'] as const) {
  test(`work started while a read that fails is under way is kept (${broken})`, async () => {
    const tab = await openTab()
    tab.repo.stamp = 'step 2'
    let arrive = (): void => {}
    tab.repo.slowness = new Promise<void>((done) => (arrive = done))
    await tab.repoChanged()
    await tab.takeOurs()
    tab.repo.broken = broken
    arrive()
    await tab.settle()
    assert.equal(tab.editorShown(), true)
    assert.match(tab.notice(), /changed/)
    await tab.pressNotice('copy')
    assert.equal(tab.copied(), 'one\nours\n')
  })

  test(`a Reload that fails drops nothing, and works later (${broken})`, async () => {
    const tab = await openTab()
    await tab.takeOurs()
    tab.repo.stamp = 'step 2'
    tab.repo.broken = broken
    await tab.repoChanged()
    await tab.pressNotice('reload')
    await tab.answerDialog(true)
    assert.match(tab.toasts(), /Could not read the conflict.*the worker is busy/s)
    assert.equal(tab.editorShown(), true)
    assert.match(tab.theirs(), /theirs-step-1/)
    assert.match(tab.notice(), /changed/)

    tab.repo.broken = null
    await tab.pressNotice('reload')
    await tab.answerDialog(true)
    assert.match(tab.theirs(), /theirs-step-2/)
    assert.equal(tab.notice(), '')
  })
}

test('a read that fails after a newer one has its answer changes nothing', async () => {
  const tab = await openTab()
  tab.repo.stamp = 'step 2'
  let arrive = (): void => {}
  tab.repo.slowness = new Promise<void>((done) => (arrive = done))
  await tab.repoChanged()
  tab.repo.stamp = 'step 3'
  tab.repo.slowness = Promise.resolve()
  await tab.repoChanged()
  tab.repo.broken = 'git.conflicts'
  arrive()
  await tab.repoChanged()
  assert.equal(tab.editorShown(), true)
  assert.match(tab.theirs(), /theirs-step-3/)
})

test('a tab without work says that the conflict could not be read, and tries again', async () => {
  const tab = await openTab()
  tab.repo.stamp = 'step 2'
  tab.repo.broken = 'git.conflicts'
  await tab.repoChanged()
  assert.match(tab.card(), /the worker is busy/)
  tab.repo.broken = null
  await tab.pressCard('reload')
  assert.equal(tab.editorShown(), true)
  assert.match(tab.theirs(), /theirs-step-2/)
})

test('the notice goes away when the file is back to what it was', async () => {
  const tab = await openTab()
  await tab.takeOurs()
  tab.repo.stamp = 'edited on disk'
  await tab.repoChanged()
  assert.match(tab.notice(), /changed/)
  tab.repo.stamp = 'step 1'
  await tab.repoChanged()
  assert.equal(tab.notice(), '')
})

test('taking a whole side names the conflict too, from the editor and from a card', async () => {
  const editor = await openTab()
  await editor.acceptOurs()
  assert.deepEqual(
    editor.writes().map((w) => [w.op, w.side, w.stamp]),
    [['resolveSide', 'ours', 'step 1']],
  )
  const card = await openTab('binary')
  assert.match(card.card(), /is binary/)
  await card.pressCard('theirs')
  assert.deepEqual(
    card.writes().map((w) => [w.op, w.side, w.stamp]),
    [['resolveSide', 'theirs', 'step 1']],
  )
})

test('an Apply that takes long keeps the Result on screen until git is done with it', async () => {
  for (const ending of ['done', 'failed'] as const) {
    const tab = await openTab()
    tab.repo.jobs = [{ id: 'job', repo: REPO, op: 'writeResolved', state: 'running', text: '' }]
    tab.repo.write = () => ({ output: 'To stop it, run in a terminal: kill -INT -7', job: 'job' })
    await tab.takeOurs()
    await tab.apply()
    assert.match(tab.toasts(), /still resolving the file[^]*kill -INT -7/)
    assert.equal(tab.editorShown(), true)
    await tab.jobEnds(ending, ending === 'done' ? '' : 'the filter failed')
    if (ending === 'done') assert.match(tab.card(), /is resolved/)
    else assert.match(tab.toasts(), /Could not save the Result[^]*the filter failed/)
    assert.equal(tab.editorShown(), ending === 'failed')
  }
})

for (const how of ['repoChanged', 'comeToFront'] as const) {
  test(`a file that conflicts again after Apply can be merged again (${how})`, async () => {
    const tab = await openTab()
    tab.repo.write = () => {
      tab.repo.stamp = null
      return { output: '' }
    }
    await tab.takeOurs()
    await tab.apply()
    await tab[how]()
    assert.match(tab.card(), /is resolved/, 'nothing new yet')

    tab.repo.stamp = 'step 2'
    await tab[how]()
    assert.equal(tab.editorShown(), true)
    assert.match(tab.theirs(), /theirs-step-2/)
    await tab.takeOurs()
    await tab.apply()
    assert.deepEqual(
      tab.writes().map((w) => w.stamp),
      ['step 1', 'step 2'],
    )
  })
}
