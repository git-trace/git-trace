// Registers the diff and image requests and the one that opens a diff tab.
import type { OrcaWorkerApi } from 'orca/worker'
import { openDiffTab } from '../../../core/worker/editor-stub.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { diff } from './diff.read.ts'
import { readImage } from './image-read.ts'

export const registerDiff = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.diff',
    safe((i) => diff(repoOf(i), i)),
  )
  orca.panels.handle(
    'diff.open',
    safe(async (i) => {
      const { tag, ...rest } = i
      const stub = {
        v: 1 as const,
        repo: repoOf(i),
        query: rest.query,
        status: rest.status,
        where: rest.where,
      }
      return { opened: await openDiffTab(orca, stub, String(tag).slice(0, 40)) }
    }),
  )
  orca.panels.handle(
    'git.image',
    safe((i) => readImage(repoOf(i), i.path, i.source)),
  )
}
