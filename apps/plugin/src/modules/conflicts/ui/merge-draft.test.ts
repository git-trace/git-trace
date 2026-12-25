// A merge tab whose host keeps drafts: unfinished work comes back for the very conflict it was made
// for, and the draft of another one is only there to copy.
import { assert, test } from 'orca/testing'
import type { MergeWork } from './merge-draft.ts'
import { PATH, REPO, openTab } from './merge-tab.testkit.ts'

/** A host with the drafts `kept`, newest first; `now()` is what the tab would have it keep. */
const hostWith = (...kept: MergeWork[]) => {
  let current: () => MergeWork | null = () => null
  let saved = (): void => {}
  const asked: unknown[] = []
  let dropped = 0
  return {
    now: () => current(),
    save: () => saved(),
    asked,
    dropped: () => dropped,
    /** What the tab says it holds each time it asks for drafts. */
    api: {
      find: async (stamp: string | null) => {
        asked.push([stamp, current()?.stamp ?? null])
        return structuredClone({
          own: kept.find((d) => d.stamp === stamp) ?? null,
          aside: kept.find((d) => d.stamp !== stamp) ?? null,
        })
      },
      dropAside: async () => void dropped++,
      keep: (read: typeof current) => void (current = read),
      onSaved: (listener: () => void) => void (saved = listener),
    },
  }
}

/** The draft of a tab in which Yours was taken. */
const draftOfOurs = async (stamp = 'step 1'): Promise<MergeWork> => {
  const host = hostWith()
  const tab = await openTab(false, host.api, null, stamp)
  assert.equal(host.now(), null)
  await tab.takeOurs()
  return JSON.parse(JSON.stringify(host.now()))
}

test('a draft of the same conflict is merged on, and Apply writes it and lets it go', async () => {
  const draft = await draftOfOurs()
  assert.equal(draft.stamp, 'step 1')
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

for (const ending of ['done', 'failed'] as const)
  test(`the draft stays while git is still busy with an Apply that takes long (${ending})`, async () => {
    const host = hostWith()
    const tab = await openTab(false, host.api)
    await tab.takeOurs()
    const draft = host.now()
    host.save()
    tab.repo.jobs = [{ id: 'job', repo: REPO, op: 'writeResolved', state: 'running', text: '' }]
    tab.repo.write = () => ({ output: '', job: 'job' })
    await tab.apply()
    tab.repo.stamp = null
    await tab.repoChanged()
    assert.deepEqual(host.now(), draft)
    assert.match(tab.draftStrip(), /not written until/)

    await tab.jobEnds(ending, '')
    assert.deepEqual(host.now(), ending === 'done' ? null : draft)
  })

test('a draft of another conflict changes nothing in the tab: it is there to copy or discard', async () => {
  const draft = await draftOfOurs('step 0')
  const host = hostWith(draft)
  const tab = await openTab(false, host.api)
  assert.match(tab.draftStrip(), /another draft/)
  assert.equal(host.now(), null, 'nothing to save')
  await tab.pressDraft('copyDraft')
  assert.equal(tab.copied(), draft.text)

  await tab.takeOurs()
  assert.equal(host.now()?.stamp, 'step 1')
  assert.equal(host.dropped(), 0)
  void tab.pressDraft('discardDraft')
  await tab.settle()
  await tab.answerDialog(true)
  assert.equal(host.dropped(), 1)
  assert.equal(tab.draftStrip(), '')
  assert.equal(host.now()?.stamp, 'step 1', 'the work on screen stays')
})

test('a conflict that cannot be read leaves the drafts alone', async () => {
  const draft = await draftOfOurs()
  const host = hostWith(draft)
  const tab = await openTab(false, host.api, 'git.conflict')
  assert.ok(!tab.editorShown())
  assert.deepEqual([host.asked, host.now()], [[], null])
  tab.repo.broken = null
  await tab.repoChanged()
  assert.ok(tab.editorShown())
  assert.deepEqual(host.now(), draft)
})

test('a draft of a conflict resolved elsewhere can still be copied', async () => {
  const draft = await draftOfOurs()
  const tab = await openTab(false, hostWith(draft).api, null, null)
  assert.match(tab.card(), /is not in conflict/)
  assert.ok(tab.canCopyDraft())
})

test('the draft of another conflict leaves the screen with Apply, but the host keeps it', async () => {
  const host = hostWith(await draftOfOurs('step 0'))
  const tab = await openTab(false, host.api)
  await tab.takeOurs()
  await tab.apply()
  assert.match(tab.card(), /is resolved/)
  assert.equal(tab.draftStrip(), '')
  assert.equal(host.dropped(), 0)
})

test('work on the next conflict of a tab that was done is a draft again', async () => {
  const host = hostWith()
  const tab = await openTab(false, host.api)
  await tab.takeOurs()
  await tab.apply()
  assert.equal(host.now(), null)
  tab.repo.stamp = 'step 2'
  await tab.repoChanged()
  await tab.takeOurs()
  assert.equal(host.now()?.stamp, 'step 2')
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
  assert.deepEqual(host.asked.at(-1), ['step 1', null], 'given up before drafts are looked for')
  assert.equal(host.now(), null)
  assert.equal(tab.draftStrip(), '')
})

test('a draft that cannot be understood is left out', async () => {
  const host = hostWith({ v: 1, stamp: 'step 1' } as MergeWork)
  const tab = await openTab(false, host.api)
  assert.equal(host.now(), null)
  assert.ok(tab.editorShown())
})
