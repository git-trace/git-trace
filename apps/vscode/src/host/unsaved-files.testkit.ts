// For tests of the question before a commit: a stand-in for VS Code with files open in it, and a real
// repository in which commits are made as the panel makes them.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { TestContext } from 'node:test'
import type { PlannedCommit } from '@/shared/bridge.types.ts'
import { loadOnVscode } from '../host-bundle.testkit.ts'

type Doc = { uri: { scheme: string; fsPath: string }; isDirty: boolean; save(): Promise<boolean> }
type Stage = (repo: string, paths: string[]) => Promise<unknown>
type Module = {
  createBeforeCommit: (stage: Stage) => (commit: PlannedCommit) => Promise<boolean>
}

export const SAVE = 'Save and Commit'
export const COMMIT = 'Commit without Saving'

/** What the editor has open, what the person answers and how the setting is. */
export const editor = {
  docs: [] as Doc[],
  notebooks: [] as Doc[],
  answer: undefined as string | undefined,
  setting: undefined as unknown,
  asked: [] as string[],
  /** What happens elsewhere (a terminal, auto save) while the question is open. */
  meanwhile: async (): Promise<unknown> => undefined,
}

const fake = {
  Uri: { file: (fsPath: string) => ({ scheme: 'file', fsPath }) },
  window: {
    showWarningMessage: async (
      _text: string,
      { modal, detail }: { modal: boolean; detail: string },
      ...buttons: string[]
    ) => {
      assert.equal(modal, true)
      assert.deepEqual(buttons, [SAVE, COMMIT])
      editor.asked.push(detail)
      await editor.meanwhile()
      return editor.answer
    },
  },
  workspace: {
    get textDocuments() {
      return editor.docs
    },
    get notebookDocuments() {
      return editor.notebooks
    },
    getConfiguration: (section: string) => ({
      get: (key: string) => {
        assert.equal(`${section}.${key}`, 'git.promptToSaveFilesBeforeCommit')
        return editor.setting
      },
    }),
  },
}
const { createBeforeCommit } = await loadOnVscode<Module>('host/unsaved-files.ts', fake)

export const git = (repo: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })

/** Types `text` in a file without saving it. */
export const type = (file: string, text: string, save = async () => true): Doc => {
  const doc: Doc = {
    uri: { scheme: 'file', fsPath: file },
    isDirty: true,
    save: async () => {
      const saved = await save()
      if (saved) await writeFile(file, text)
      doc.isDirty = !saved
      return saved
    },
  }
  editor.docs.push(doc)
  return doc
}

export const BASE = 'one\ntwo\nthree\n'

/** A repository with a.txt, b.txt and dir/c.txt committed; nothing is open in the editor. */
export const startRepo = async (t: TestContext) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'git-trace-unsaved-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  Object.assign(editor, { docs: [], notebooks: [], asked: [], answer: undefined })
  editor.meanwhile = async () => undefined
  editor.setting = 'always'
  const repo = path.join(root, 'repo')
  await mkdir(path.join(repo, 'dir'), { recursive: true })
  git(repo, 'init', '-q', '-b', 'main')
  for (const file of ['a.txt', 'b.txt', 'dir/c.txt']) await writeFile(path.join(repo, file), BASE)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-qm', 'base')

  const staged: string[][] = []
  const ask = createBeforeCommit(async (where, paths) => {
    staged.push(paths)
    git(where, 'add', '--', ...paths)
  })
  return {
    root,
    repo,
    staged,
    at: (file: string) => path.join(repo, file),
    ask: (all = false) => ask({ repo, all }),
    /** Commits as the panel does, if the answer allows it. */
    commit: async (...flags: string[]): Promise<boolean> => {
      const may = await ask({ repo, all: flags.includes('--all') })
      if (may) git(repo, 'commit', '-qm', 'work', ...flags)
      return may
    },
    committed: (file: string) => git(repo, 'show', `HEAD:${file}`),
    status: () => git(repo, 'status', '--porcelain').trimEnd(),
    count: () => Number(git(repo, 'rev-list', '--count', 'HEAD')),
  }
}

export type Repo = Awaited<ReturnType<typeof startRepo>>
