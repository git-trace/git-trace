// The frame shim in a page: what the page's `beforeunload` guard answers reaches the extension host,
// since VS Code itself never fires that event for a webview.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import type { FrameMessage } from '@/shared/bridge.types.ts'

const SETTLED_MS = 150

test('the host hears when the page starts and stops having work to lose', async () => {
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
  const unsaved = () => sent.flatMap((m) => (m.t === 'unsaved' ? [m.unsaved] : []))

  let dirty = false
  page.addEventListener('beforeunload', (e) => {
    if (dirty) e.preventDefault()
  })
  page.dispatchEvent(new Event('click'))
  await pause(SETTLED_MS)
  assert.deepEqual(unsaved(), [], 'nothing to lose yet')

  dirty = true
  page.dispatchEvent(new Event('input'))
  page.dispatchEvent(new Event('input'))
  await pause(SETTLED_MS)
  assert.deepEqual(unsaved(), [true], 'told once')

  // The Result was saved: the page learns it from the reply to its request.
  const { orca } = page as unknown as { orca: { document: { get(): Promise<unknown> } } }
  const saved = orca.document.get().then(() => (dirty = false))
  const id = sent.flatMap((m) => (m.t === 'call' ? [m.id] : [])).at(-1)
  const reply = { t: 'reply', id, ok: true, value: null }
  page.dispatchEvent(Object.assign(new Event('message'), { data: reply }))
  await saved
  await pause(SETTLED_MS)
  assert.deepEqual(unsaved(), [true, false])
})
