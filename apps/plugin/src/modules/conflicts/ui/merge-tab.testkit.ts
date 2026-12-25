// A merge tab on a stand-in page and repository, for tests: which conflict the repository has, what a
// write leads to, and what the person presses and sees.
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'

export const REPO = '/work/app'
export const PATH = 'poem.txt'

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

export const refused = (): never => {
  throw new Error(`${PATH} changed after this tab read it, so nothing was written`)
}

let opened = 0

/** A request that fails, if any. */
type Failing = 'git.conflicts' | 'git.conflict' | null

/** A merge tab on a page of its own, showing the conflict of step 1. */
export const openTab = async (
  whole: false | 'binary' = false,
  mergeDraft?: object,
  broken: Failing = null,
  stamp: string | null = 'step 1',
) => {
  /** The repository: which conflict it has (null: none), and what a write leads to. */
  const repo = {
    stamp,
    write: (): unknown => ({ output: '' }),
    /** The writes still at work, when one takes longer than a request may. */
    jobs: [] as object[],
    /** Reading the conflict takes until this settles. */
    slowness: Promise.resolve() as Promise<unknown>,
    /** Every read of the list of conflicts, or of the conflict itself, fails. */
    broken,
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
    mergeDraft,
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
  page.find('.js-draft').hidden = true
  await import(`./merge-main.ts?tab=${opened++}`)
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
    draftStrip: () =>
      page.find('.js-draft').hidden ? '' : page.find('.js-draft_text').textContent,
    canCopyDraft: () => !page.find('.js-draft_copy').hidden,
    pressDraft: (s: string) => press('.js-draft', { '[data-s]': { s } }),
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
