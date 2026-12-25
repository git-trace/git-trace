// The question before a commit, on real repositories: which unsaved files it is asked about, and what
// each answer puts in the commit.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { PlannedCommit } from '@/shared/bridge.types.ts'
import { loadOnVscode } from '../host-bundle.testkit.ts'

type Doc = { uri: { scheme: string; fsPath: string }; isDirty: boolean; save(): Promise<boolean> }
type Stage = (repo: string, paths: string[]) => Promise<unknown>
type Module = {
  createBeforeCommit: (stage: Stage) => (commit: PlannedCommit) => Promise<boolean>
}

const SAVE = 'Save and Commit'
const COMMIT = 'Commit without Saving'

/** What the editor has open, what the person answers and how the setting is. */
const editor = {
  docs: [] as Doc[],
  notebooks: [] as Doc[],
  answer: undefined as string | undefined,
  setting: undefined as string | undefined,
  asked: [] as string[],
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

const git = (repo: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })

/** Types `text` in a file without saving it. */
const type = (file: string, text: string, save = async () => true): Doc => {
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

const LINES = ['one', 'two', 'three', '']
const BASE = LINES.join('\n')

/** A repository with a.txt, b.txt and dir/c.txt committed; nothing is open in the editor. */
const startRepo = async (t: TestContext) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'git-trace-unsaved-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  Object.assign(editor, { docs: [], notebooks: [], asked: [], answer: undefined })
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

test('a file that is staged whole goes into the commit as it was saved', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'staged\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'staged\ntyped\n')
  assert.deepEqual(editor.asked, ['a.txt\n\nWithout saving, the commit leaves these changes out.'])
  assert.equal(r.status(), '')
})

test('a file staged in part is saved, and only the part that was staged is committed', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'ONE\ntwo\nthree\n')
  git(r.repo, 'add', 'a.txt')
  await writeFile(r.at('a.txt'), 'ONE\ntwo\nTHREE\n')
  type(r.at('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'ONE\ntwo\nthree\n')
  assert.equal(await readFile(r.at('a.txt'), 'utf8'), 'ONE\ntwo\nTHREE\ntyped\n')
  assert.deepEqual(r.staged, [])
  assert.match(editor.asked[0], /^a\.txt \(staged in part, .*either way\)$/)
})

test('committing without saving takes what is on disk and leaves the editor alone', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = COMMIT
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'staged\n')
  assert.equal(doc.isDirty, true)
})

test('cancelling changes nothing', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = undefined
  assert.equal(await r.commit(), false)
  assert.deepEqual([r.count(), r.status(), doc.isDirty, r.staged], [1, 'M  a.txt', true, []])
})

test('files that are not in the commit are not asked about', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  // Changed but not staged, not changed on disk, new, staged as deleted, and a merge tab's stub.
  await writeFile(r.at('b.txt'), 'not staged\n')
  type(r.at('b.txt'), 'typed\n')
  type(r.at('dir/new.txt'), 'typed\n')
  git(r.repo, 'rm', '-q', '--cached', 'dir/c.txt')
  type(r.at('dir/c.txt'), 'typed\n')
  type(r.at('a.txt'), 'draft\n').uri.scheme = 'git-trace'
  assert.equal(await r.ask(), true)
  assert.deepEqual(editor.asked, [])
})

test('committing every tracked change takes tracked files only', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'changed\n')
  await writeFile(r.at('.gitignore'), '*.log\n')
  type(r.at('a.txt'), 'changed\ntyped\n')
  // Without a change on disk: saved, it is one more tracked change.
  type(r.at('dir/c.txt'), 'typed\n')
  type(r.at('new.txt'), 'typed\n')
  type(r.at('debug.log'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit('--all'), true)
  assert.match(editor.asked[0], /^a\.txt\ndir\/c\.txt\n\n/)
  assert.equal(r.committed('a.txt'), 'changed\ntyped\n')
  assert.equal(r.committed('dir/c.txt'), 'typed\n')
  assert.equal(r.status(), '?? .gitignore')
  assert.deepEqual(r.staged, [])
})

test('an amend asks about what is staged, and not at all when it only changes the message', async (t) => {
  const r = await startRepo(t)
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit('--amend'), true)
  assert.deepEqual([editor.asked, r.committed('a.txt'), doc.isDirty], [[], BASE, true])

  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  assert.equal(await r.commit('--amend'), true)
  assert.deepEqual([r.committed('a.txt'), r.count()], ['typed\n', 1])
})

test('a merge commit takes what was typed in a resolved file', async (t) => {
  const r = await startRepo(t)
  git(r.repo, 'checkout', '-qb', 'other')
  await writeFile(r.at('a.txt'), 'theirs\n')
  await writeFile(r.at('b.txt'), 'theirs\n')
  git(r.repo, 'commit', '-qam', 'theirs')
  git(r.repo, 'checkout', '-q', 'main')
  await writeFile(r.at('a.txt'), 'ours\n')
  git(r.repo, 'commit', '-qam', 'ours')
  assert.throws(() => git(r.repo, 'merge', 'other'))
  await writeFile(r.at('a.txt'), 'both\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'both\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.deepEqual([r.committed('a.txt'), r.committed('b.txt')], ['both\ntyped\n', 'theirs\n'])
  assert.equal(git(r.repo, 'log', '-1', '--format=%P').trim().split(' ').length, 2)
})

test('nothing is staged or committed when a file cannot be saved', async (t) => {
  for (const save of [async () => false, () => Promise.reject(new Error('read-only'))]) {
    const r = await startRepo(t)
    for (const file of ['a.txt', 'b.txt']) await writeFile(r.at(file), 'staged\n')
    git(r.repo, 'add', '-A')
    type(r.at('a.txt'), 'typed\n')
    type(r.at('b.txt'), 'typed\n', save)
    editor.answer = SAVE
    await assert.rejects(r.commit(), /^Error: Could not save b\.txt\. /)
    assert.deepEqual([r.count(), r.staged, r.committed('a.txt')], [1, [], BASE])
  }
})

test('only files of the repository that commits count, however they were opened', async (t) => {
  const r = await startRepo(t)
  const nested = r.at('nested')
  const link = path.join(r.root, 'link')
  await symlink(r.repo, link)
  for (const repo of [path.join(r.root, 'second'), nested]) {
    git(r.root, 'init', '-q', repo)
    await writeFile(path.join(repo, 'a.txt'), 'staged\n')
    git(repo, 'add', 'a.txt')
    type(path.join(repo, 'a.txt'), 'typed\n')
  }
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(path.join(r.root, 'gone', 'a.txt'), 'typed\n')
  assert.equal(await r.ask(), true)
  assert.deepEqual(editor.asked, [])

  type(path.join(link, 'a.txt'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(editor.asked.length, 1)
  assert.equal(r.committed('a.txt'), 'typed\n')
  assert.equal(git(nested, 'show', ':a.txt'), 'staged\n')
})

test("the setting of VS Code's Git decides when to ask", async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'typed\n')
  editor.answer = COMMIT
  const asks = async (setting: string | undefined, all: boolean): Promise<boolean> => {
    editor.asked = []
    editor.setting = setting
    assert.equal(await r.ask(all), true)
    return editor.asked.length > 0
  }
  assert.deepEqual([await asks('always', false), await asks('always', true)], [true, true])
  assert.deepEqual([await asks('staged', false), await asks('staged', true)], [true, false])
  assert.deepEqual([await asks('never', false), await asks('never', true)], [false, false])
  // VS Code's Git extension is off, and its settings with it: ask, as its default is.
  assert.equal(await asks(undefined, false), true)
})

test('a notebook is a file too', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('n.ipynb'), '{}')
  git(r.repo, 'add', 'n.ipynb')
  editor.notebooks = [type(r.at('n.ipynb'), '{"cells":[]}')]
  editor.docs = []
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('n.ipynb'), '{"cells":[]}')
})
