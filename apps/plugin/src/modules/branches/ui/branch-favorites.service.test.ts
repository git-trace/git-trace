// Pinned branches in a storage that the panels of several windows share.
import { assert, test } from 'orca/testing'
import { state } from '../../../shell/panel.store.ts'
import { isFavorite, toggleFavorite } from './branch-favorites.service.ts'

test('pinning a branch keeps what another window pinned in its repository', async () => {
  let stored: unknown = { '/other': ['main'] }
  const storage = {
    get: async () => structuredClone(stored),
    set: async (_key: string, value: unknown) => void (stored = structuredClone(value)),
  }
  Object.assign(globalThis, { orca: { storage } })
  Object.assign(state, { repo: '/mine', favorites: { '/other': ['main'], '/mine': ['main'] } })

  // The window on /other pins one more branch after this panel read the storage.
  stored = { '/other': ['main', 'release'] }
  await toggleFavorite('dev')
  assert.deepEqual(stored, { '/other': ['main', 'release'], '/mine': ['main', 'dev'] })
  assert.equal(isFavorite('dev'), true)
})
