// The frame shim in a page: the merge tab's unfinished work reaches the extension host after each
// step that changes it, and the question before a commit goes to it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import type { FrameMessage } from '@/shared/bridge.types.ts'

const SETTLED_MS = 150

test('the host hears of each new draft, and that there is none any more', async () => {
  const sent: FrameMessage[] = []
  const page = new EventTarget()
  const classList = { contains: () => true, toggle: () => true }
  const element = { classList, dataset: { surface: 'editor' } }
  Object.assign(globalThis, {
    window: page,
    document: { body: element, documentElement: element },
    MutationObserver: class {
      observe(): void {}
    },
    acquireVsCodeApi: () => ({ postMessage: (m: FrameMessage) => void sent.push(m) }),
  })
  await import('./orca-frame.shim.ts')
  type Draft = { find(stamp: string): Promise<unknown>; keep(read: () => unknown): void }
  const { orca } = page as unknown as {
    orca: {
      document: { get(): Promise<unknown> }
      mergeDraft: Draft
      beforeCommit(commit: object): Promise<unknown>
    }
  }
  const told = () => sent.flatMap((m) => (m.t === 'draft' ? [m.draft] : []))
  const answer = (value: unknown): void => {
    const id = sent.flatMap((m) => (m.t === 'call' ? [m.id] : [])).at(-1)
    const reply = { t: 'reply', id, ok: true, value }
    page.dispatchEvent(Object.assign(new Event('message'), { data: reply }))
  }

  let draft: unknown = null
  orca.mergeDraft.keep(() => draft)
  const found = orca.mergeDraft.find('step 1')
  answer({ own: '{"text":"kept"}', aside: null })
  assert.deepEqual(await found, { own: { text: 'kept' }, aside: null })
  draft = { text: 'kept' }
  page.dispatchEvent(new Event('click'))
  await pause(SETTLED_MS)
  assert.deepEqual(told(), [], 'the host has this one')

  draft = { text: 'more' }
  page.dispatchEvent(new Event('input'))
  page.dispatchEvent(new Event('input'))
  await pause(SETTLED_MS)
  assert.deepEqual(told(), ['{"text":"more"}'], 'told once')

  // The Result was written: the page learns it from the reply to its request.
  const applied = orca.document.get().then(() => (draft = null))
  answer(null)
  await applied
  await pause(SETTLED_MS)
  assert.deepEqual(told(), ['{"text":"more"}', null])

  // Work given up for another conflict: the host hears it before the question.
  draft = { text: 'last' }
  page.dispatchEvent(new Event('input'))
  await pause(SETTLED_MS)
  draft = null
  void orca.mergeDraft.find('step 2')
  assert.deepEqual(
    sent.slice(-2).map((m) => (m.t === 'draft' ? m.draft : m.t === 'call' && m.call.method)),
    [null, 'draft.find'],
  )

  const allowed = orca.beforeCommit({ repo: '/r', all: true })
  const asked = sent.at(-1)
  assert.deepEqual(asked?.t === 'call' && asked.call, {
    method: 'commit.before',
    commit: { repo: '/r', all: true },
  })
  answer(false)
  assert.equal(await allowed, false)
})
