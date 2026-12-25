// Pinned branches in a storage that the panels of several windows share.
import { assert, test } from 'orca/testing'
import { state } from '../../../shell/panel.store.ts'
import { isFavorite, toggleFavorite } from './branch-favorites.service.ts'

let stored: unknown = null
const storage = {
  get: async () => structuredClone(stored),
  set: async (_key: string, value: unknown) => void (stored = structuredClone(value)),
}
Object.assign(globalThis, { orca: { storage } })

/** A panel that read `lists` when it opened, on the repository /mine. */
const openPanel = (lists: Record<string, string[]>): void => {
  stored = lists
  Object.assign(state, { repo: '/mine', favorites: structuredClone(lists) })
}

test('pinning a branch keeps what another window pinned in its repository', async () => {
  openPanel({ '/other': ['main'], '/mine': ['main'] })
  stored = { '/other': ['main', 'release'], '/mine': ['main'] }
  await toggleFavorite('dev')
  assert.deepEqual(stored, { '/other': ['main', 'release'], '/mine': ['main', 'dev'] })
  assert.equal(isFavorite('dev'), true)
})

test('pins that two windows change in one repository are all kept', async () => {
  openPanel({ '/mine': ['main', 'old'] })
  stored = { '/mine': ['main', 'old', 'release'] }
  await toggleFavorite('dev')
  await toggleFavorite('old')
  assert.deepEqual(stored, { '/mine': ['main', 'release', 'dev'] })
  assert.equal(isFavorite('release'), true)
})

test('a branch the other window pinned already is not pinned twice, nor unpinned', async () => {
  openPanel({ '/mine': ['main'] })
  stored = { '/mine': ['main', 'dev'] }
  await toggleFavorite('dev')
  assert.deepEqual(stored, { '/mine': ['main', 'dev'] })
})

test('two pins in quick succession are both saved', async () => {
  openPanel({ '/mine': ['main'] })
  await Promise.all([toggleFavorite('dev'), toggleFavorite('release')])
  assert.deepEqual(stored, { '/mine': ['main', 'dev', 'release'] })
})
