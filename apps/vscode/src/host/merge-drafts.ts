// Drafts of unfinished merges, in the extension's own storage: one file for each merge tab, named by a
// hash of the tab's stub (repository and path). The conflicted file itself is never touched here.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** A draft nobody came back to for this long is thrown away. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

/** Written beside and renamed, so a crash leaves the old draft or the new one, never half of one. */
export const writeDraftFile = async (file: string, draft: string): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true })
  const beside = `${file}.${randomUUID()}.tmp`
  try {
    // The draft holds source code: only the person may read it.
    await writeFile(beside, draft, { mode: 0o600 })
    await rename(beside, file)
  } catch (err) {
    await rm(beside, { force: true })
    throw err
  }
}

export const readDraftFile = async (file: string): Promise<string | null> => {
  try {
    return await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export const createMergeDrafts = (folder: string) => {
  const fileOf = (stub: string): string =>
    path.join(folder, `${createHash('sha256').update(stub).digest('hex')}.json`)

  return {
    read: (stub: string): Promise<string | null> => readDraftFile(fileOf(stub)),
    write: (stub: string, draft: string): Promise<void> => writeDraftFile(fileOf(stub), draft),
    /** Removes the draft `known`; one that another window saved since stays. */
    remove: async (stub: string, known: string): Promise<void> => {
      const file = fileOf(stub)
      if ((await readDraftFile(file)) === known) await rm(file, { force: true })
    },
    /** Removes the drafts, and leftovers of a crash, that are too old. */
    sweep: async (now = Date.now()): Promise<void> => {
      const names = await readdir(folder).catch(() => [])
      for (const name of names) {
        const file = path.join(folder, name)
        const info = await stat(file).catch(() => null)
        if (info && now - info.mtimeMs > MAX_AGE_MS) await rm(file, { force: true })
      }
    },
  }
}

export type MergeDrafts = ReturnType<typeof createMergeDrafts>
