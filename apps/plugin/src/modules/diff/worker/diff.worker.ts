// Registers the requests that read a diff or an image and the one that opens a diff tab.
import type { OrcaWorkerApi } from 'orca/worker'
import { openDiffTab } from '../../../core/worker/editor-stub.ts'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { diff } from './diff.read.ts'
import { readImage } from './image-read.ts'

export const registerDiff = (orca: OrcaWorkerApi): void => {
  orca.panels.handle(
    'git.diff',
    safe(async (req) => diff(repoOf(req), req)),
  )
  orca.panels.handle(
    'diff.open',
    safe(async (req) => {
      const { query, status, where, tag } = req
      const stub = { v: 1 as const, repo: repoOf(req), query, status, where }
      return { opened: await openDiffTab(orca, stub, String(tag).slice(0, 40)) }
    }),
  )
  orca.panels.handle(
    'git.image',
    safe(async (req) => readImage(repoOf(req), req.path, req.source)),
  )
}
