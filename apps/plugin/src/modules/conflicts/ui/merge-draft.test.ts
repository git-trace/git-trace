// A merge tab whose host keeps drafts: unfinished work comes back for the very conflict it was made
// for, and is only there to copy once the conflict is another one.
import { assert, test } from 'orca/testing'
import type { MergeDraft } from './merge-draft.ts'
import { PATH, openTab } from './merge-tab.testkit.ts'

/** A host holding `draft`; `now()` is what the tab would have it keep. */
const hostWith = (draft: unknown = null) => {
  let current: () => MergeDraft | null = () => null
  let saved = (): void => {}
  return {
    now: () => current(),
    save: () => saved(),
    api: {
      read: async () => structuredClone(draft),
      keep: (read: typeof current) => void (current = read),
      onSaved: (listener: () => void) => void (saved = listener),
    },
  }
}

/** The draft of a tab in which Yours was taken. */
const draftOfOurs = async (): Promise<MergeDraft> => {
  const host = hostWith()
  const tab = await openTab(false, host.api)
  assert.equal(host.now(), null)
  await tab.takeOurs()
  return JSON.parse(JSON.stringify(host.now()))
}

test('a draft of the same conflict is merged on, and Apply writes it and lets it go', async () => {
  const draft = await draftOfOurs()
  assert.equal(draft.work.stamp, 'step 1')
  const host = hostWith(draft)
  const tab = await openTab(false, host.api)
  assert.match(tab.draftStrip(), /not written until you press Apply/)
  assert.equal(tab.canCopyDraft(), false)
  assert.deepEqual(host.now(), draft)

  await tab.apply()
  assert.deepEqual(
    tab.writes().map((w) => [w.op, w.path, w.stamp]),
    [['writeResolved', PATH, 'step 1']],
  )
  assert.equal(host.now(), null)
  assert.equal(tab.draftStrip(), '')
})

test('a draft of an earlier conflict is not merged in: it can be copied, then discarded', async () => {
  const draft = await draftOfOurs()
  const host = hostWith({ ...draft, work: { ...draft.work, stamp: 'step 0' } })
  const tab = await openTab(false, host.api)
  assert.match(tab.draftStrip(), /earlier conflict/)
  assert.equal(host.now()?.work.stamp, 'step 0')
  await tab.pressDraft('copyDraft')
  assert.equal(tab.copied(), draft.work.text)

  await tab.takeOurs()
  assert.deepEqual([host.now()?.work.stamp, host.now()?.aside?.stamp], ['step 1', 'step 0'])
  void tab.pressDraft('discardDraft')
  await tab.settle()
  await tab.answerDialog(true)
  assert.deepEqual([host.now()?.work.stamp, host.now()?.aside], ['step 1', null])
})

test('a draft outlives a conflict that cannot be read', async () => {
  const draft = await draftOfOurs()
  const host = hostWith(draft)
  const tab = await openTab(false, host.api, 'git.conflict')
  assert.ok(!tab.editorShown())
  assert.deepEqual(host.now(), draft)
  tab.repo.broken = null
  await tab.repoChanged()
  assert.ok(tab.editorShown())
  assert.match(tab.draftStrip(), /kept as a draft/)
})

test('a draft of a conflict resolved elsewhere can still be copied', async () => {
  const draft = await draftOfOurs()
  const tab = await openTab(false, hostWith(draft).api, null, null)
  assert.match(tab.card(), /is not in conflict/)
  assert.ok(tab.canCopyDraft())
})

test('a saved merge says that the file is not written, and can be discarded', async () => {
  const host = hostWith()
  const tab = await openTab(false, host.api)
  await tab.takeOurs()
  assert.equal(tab.draftStrip(), '')
  host.save()
  assert.match(tab.draftStrip(), /kept as a draft/)
  void tab.pressDraft('discardDraft')
  await tab.settle()
  await tab.answerDialog(true)
  assert.equal(host.now(), null)
  assert.equal(tab.draftStrip(), '')
})

test('a draft that cannot be understood is left out', async () => {
  const host = hostWith({ v: 1, work: { stamp: 'step 1' } })
  const tab = await openTab(false, host.api)
  assert.equal(host.now(), null)
  assert.ok(tab.editorShown())
})
