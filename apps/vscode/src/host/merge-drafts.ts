// Drafts of unfinished merges, in the extension's own storage: one file for each conflict, named by
// the tab's stub (repository and path) and the conflict's stamp, both hashed. The conflicted file itself is never touched here.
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

/** A draft and the file it is in. */
export type StoredDraft = { file: string; draft: string }

const hash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 32)

/** The conflict a draft was made for. */
export const stampOf = (draft: string): string =>
  String((JSON.parse(draft) as { stamp?: unknown }).stamp)

export const createMergeDrafts = (folder: string) => {
  const nameOf = (stub: string, stamp: string): string => `${hash(stub)}-${hash(stamp)}`

  /** The files of every draft of one stub, newest first. */
  const filesOf = async (stub: string): Promise<string[]> => {
    const names = await readdir(folder).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return []
      throw err
    })
    const own = names.filter((name) => name.startsWith(hash(stub)) && name.endsWith('.json'))
    const dated = await Promise.all(
      own.map(async (name) => {
        const file = path.join(folder, name)
        return { file, at: (await stat(file).catch(() => null))?.mtimeMs ?? 0 }
      }),
    )
    return dated.sort((a, b) => b.at - a.at).map(({ file }) => file)
  }

  return {
    /**
     * The draft of the conflict `stamp`, and the newest of the stub's others. One that cannot be read
     * is passed over, and `failure` says why.
     */
    find: async (stub: string, stamp: string | null) => {
      const found: { own: StoredDraft | null; aside: StoredDraft | null; failure: unknown } = {
        own: null,
        aside: null,
        failure: null,
      }
      const files = await filesOf(stub).catch((err: unknown) => {
        found.failure = err
        return []
      })
      for (const file of files) {
        const fits = stamp !== null && path.basename(file).startsWith(nameOf(stub, stamp))
        const place = fits && !found.own ? 'own' : 'aside'
        if (found[place]) continue
        try {
          const draft = await readDraftFile(file)
          if (draft === null) continue
          stampOf(draft)
          found[place] = { file, draft }
        } catch (err) {
          found.failure = err
        }
      }
      return found
    },
    /**
     * Writes `draft` in the place of `known`, what the tab stored last. A draft there that the tab does
     * not know is another window's merge of the same conflict: it stays, and this one gets its own file.
     */
    write: async (stub: string, draft: string, known: StoredDraft | null): Promise<StoredDraft> => {
      const name = path.join(folder, nameOf(stub, stampOf(draft)))
      const usual = known?.file.startsWith(name) ? known.file : `${name}.json`
      // One that cannot be read is not free either.
      const there = await readDraftFile(usual).catch(() => undefined)
      const free = there === null || (usual === known?.file && there === known.draft)
      const file = free ? usual : `${name}-${randomUUID()}.json`
      await writeDraftFile(file, draft)
      return { file, draft }
    },
    /** Removes a draft; one that another window saved in its place stays. */
    remove: async ({ file, draft }: StoredDraft): Promise<void> => {
      if ((await readDraftFile(file)) === draft) await rm(file, { force: true })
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
