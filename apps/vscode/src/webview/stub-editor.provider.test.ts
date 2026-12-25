// Git Trace's editor tabs as VS Code sees them: a merge tab with work in it counts as unsaved, and
// saving it keeps the work as a draft that the tab finds again.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import type * as vscode from 'vscode'
import { FakeEmitter, loadOnVscode } from '../host-bundle.testkit.ts'

type Provider = vscode.CustomEditorProvider<vscode.CustomDocument>
type Drafts = {
  find(stamp: string | null): Promise<{ own: string | null; aside: string | null }>
  dropAside(): Promise<void>
}
type Tab = { text(): string; drafts: Drafts }

/** The page's work after `n` steps in the conflict `stamp`. */
const work = (n: number, stamp = '1'): string => JSON.stringify({ stamp, n })

const uri = { scheme: 'git-trace', query: '', path: '/f.txt (merge).gittrace' } as vscode.Uri
const token = {} as vscode.CancellationToken
const fileUri = (fsPath: string) => ({ fsPath, toString: () => fsPath }) as vscode.Uri

const PAGE =
  '<link href="./assets/styles/merge.css" rel="stylesheet" />' +
  '<script src="./modules/conflicts/ui/merge-main.ts" type="module"></script>'

/** Git Trace in a VS Code with storage of its own; `open` opens the merge tab of f.txt. */
const startVscode = async (t: TestContext) => {
  const storage = await mkdtemp(path.join(tmpdir(), 'git-trace-drafts-'))
  t.after(() => rm(storage, { recursive: true, force: true }))
  const providers = new Map<string, Provider>()
  const saves: unknown[] = []
  const notes: string[] = []
  const warnings: string[] = []
  const tabs: Tab[] = []
  /** The conflict f.txt has now; undefined: git cannot tell. */
  const repo = { stamp: '1' as string | null | undefined }
  const fake = {
    EventEmitter: FakeEmitter,
    Disposable: { from: () => ({ dispose: () => undefined }) },
    Uri: {
      joinPath: (base: vscode.Uri, ...parts: string[]) => fileUri(path.join(base.fsPath, ...parts)),
      parse: fileUri,
    },
    window: {
      registerCustomEditorProvider: (type: string, provider: Provider) => {
        providers.set(type, provider)
        return { dispose: () => undefined }
      },
      showWarningMessage: async (text: string) => void warnings.push(text),
      showInformationMessage: async (text: string) => void notes.push(text),
    },
    workspace: {
      openTextDocument: async () => ({ getText: () => '{"v":1,"repo":"/r","path":"f.txt"}' }),
      save: async (saved: unknown) => void saves.push(saved),
      fs: {
        readFile: async () => new TextEncoder().encode(PAGE),
        delete: (file: vscode.Uri) => rm(file.fsPath),
      },
    },
  }
  const { registerStubEditors } = await loadOnVscode<{
    registerStubEditors: (context: object, bridge: object) => unknown
  }>('webview/stub-editor.provider.ts', fake)
  registerStubEditors(
    { extensionUri: fileUri('/ext'), globalStorageUri: fileUri(storage) },
    {
      attach: (_channel: object, _surface: string, _id: string, tab: Tab) => {
        tabs.push(tab)
        return { dispose: () => undefined }
      },
      request: async (name: string, input: unknown) => {
        assert.deepEqual([name, input], ['git.conflictStamp', { repo: '/r', path: 'f.txt' }])
        if (repo.stamp === undefined) throw new Error('git failed')
        return repo
      },
    },
  )
  const provider = providers.get('gitTrace.merge')
  assert.ok(provider?.onDidChangeCustomDocument, 'the merge tab can be marked as unsaved')
  const changes: unknown[] = []
  provider.onDidChangeCustomDocument((e: { document: unknown }) => void changes.push(e.document))

  const open = async (backupId?: string) => {
    const messages = new FakeEmitter<object>()
    const closed = new FakeEmitter<void>()
    const posted: { name?: string }[] = []
    const pages: string[] = []
    const webview = {
      onDidReceiveMessage: messages.event,
      postMessage: async (m: object) => void posted.push(m),
      asWebviewUri: () => 'https://w/dist',
      cspSource: 'https://w',
      set html(page: string) {
        pages.push(page)
      },
    }
    const document = await provider.openCustomDocument(
      uri,
      { backupId, untitledDocumentData: undefined },
      token,
    )
    const panel = { webview, onDidDispose: closed.event } as unknown as vscode.WebviewPanel
    await provider.resolveCustomEditor(document, panel, token)
    const { drafts } = tabs[tabs.length - 1]
    return {
      document,
      posted,
      pages,
      tell: (draft: string | null) => messages.fire({ t: 'draft', draft }),
      /** The page shows a conflict: it asks for the draft to go on with. */
      load: async (stamp: string | null = '1') => (await drafts.find(stamp)).own,
      drafts,
      close: async () => {
        closed.fire()
        document.dispose()
        await pause(0)
      },
    }
  }
  const kept = () => readdir(path.join(storage, 'merge-drafts')).catch(() => [])
  return { provider, repo, changes, saves, notes, warnings, storage, open, kept }
}

test('saving a merge tab keeps its work, and the tab opened again has it', async (t) => {
  const { provider, changes, notes, open, kept } = await startVscode(t)
  const tab = await open()
  assert.equal(await tab.load(), null)
  tab.tell(work(1))
  assert.deepEqual(changes, [tab.document])
  await provider.saveCustomDocument(tab.document, token)
  assert.deepEqual(
    tab.posted.map((m) => m.name),
    ['draft.saved'],
  )
  assert.equal((await kept()).length, 1)
  await tab.close()
  assert.match(notes.join(), /f\.txt is not resolved yet/)
  assert.equal(await (await open()).load(), work(1))
})

test('work told while a draft is being written is saved too', async (t) => {
  const { provider, open } = await startVscode(t)
  const tab = await open()
  tab.tell(work(1))
  const saving = provider.saveCustomDocument(tab.document, token)
  tab.tell(work(2))
  await saving
  await tab.close()
  assert.equal(await (await open()).load(), work(2))
})

test('the draft goes once the merge is applied or discarded, in a tab that is clean too', async (t) => {
  const { provider, saves, notes, open, kept } = await startVscode(t)
  const tab = await open()
  tab.tell(work(1))
  await provider.saveCustomDocument(tab.document, token)
  tab.tell(null)
  assert.deepEqual(saves, [uri], 'a save turns the tab clean')
  for (let i = 0; i < 100 && (await kept()).length; i++) await pause(10)
  assert.deepEqual(await kept(), [])
  await provider.saveCustomDocument(tab.document, token)
  await tab.close()
  assert.deepEqual([notes, await kept()], [[], []])
})

test('a page that VS Code loads again goes on with work that was not saved', async (t) => {
  const { open } = await startVscode(t)
  const tab = await open()
  await tab.load()
  tab.tell(work(1))
  assert.equal(await tab.load(), work(1))
})

test('a draft that cannot be read is left alone, and the tab opens with a warning', async (t) => {
  const { provider, warnings, storage, open, kept } = await startVscode(t)
  const first = await open()
  await first.load()
  first.tell(work(1))
  await provider.saveCustomDocument(first.document, token)
  const file = path.join(storage, 'merge-drafts', (await kept())[0])
  await writeFile(file, 'half a dra')

  const tab = await open()
  assert.equal(await tab.load(), null)
  assert.match(warnings.join(), /f\.txt could not be read/)
  tab.tell(work(2))
  await provider.saveCustomDocument(tab.document, token)
  assert.equal(await readFile(file, 'utf8'), 'half a dra')
  assert.equal(await (await open()).load(), work(2))
})

test('storage or a backup that cannot be read does not keep the tab from opening', async (t) => {
  const { warnings, storage, open } = await startVscode(t)
  await writeFile(path.join(storage, 'merge-drafts'), 'not a folder')
  await mkdir(path.join(storage, 'backup'))
  const tab = await open(path.join(storage, 'backup'))
  assert.equal(warnings.length, 1)
  assert.equal(await tab.load(), null)
  assert.equal(warnings.length, 2)
})

for (const [now, stamp, note] of [
  ['resolved in a terminal', null, /^f\.txt was resolved or changed/],
  ['in another conflict', '2', /^f\.txt was resolved or changed/],
  ['in a repository git cannot read', undefined, /^Your merge of f\.txt is kept as a draft\.$/],
] as const)
  test(`closing the tab of a file ${now} does not ask for Apply`, async (t) => {
    const { provider, repo, notes, open } = await startVscode(t)
    const tab = await open()
    await tab.load()
    tab.tell(work(1))
    await provider.saveCustomDocument(tab.document, token)
    repo.stamp = stamp
    await tab.close()
    assert.equal(notes.length, 1)
    assert.match(notes[0], note)
  })

test('a rebase that stops again leaves the draft of the step before alone', async (t) => {
  const { provider, changes, open, kept } = await startVscode(t)
  const first = await open()
  await first.load('1')
  first.tell(work(1, '1'))
  await provider.saveCustomDocument(first.document, token)
  await first.close()
  changes.length = 0

  const later = await open()
  assert.deepEqual(await later.drafts.find('2'), { own: null, aside: work(1, '1') })
  assert.deepEqual(changes, [], 'a tab just opened has nothing to save')
  later.tell(work(1, '2'))
  await provider.saveCustomDocument(later.document, token)
  assert.equal((await kept()).length, 2)
  await later.close()
  assert.equal(await (await open()).load('1'), work(1, '1'))
  assert.equal(await (await open()).load('2'), work(1, '2'))
})

test('a merge saved in one window does not replace that of another', async (t) => {
  const { provider, open } = await startVscode(t)
  const [mine, theirs] = [await open(), await open()]
  await mine.load()
  await theirs.load()
  for (const [tab, n] of [
    [mine, 1],
    [theirs, 2],
  ] as const) {
    tab.tell(work(n))
    await provider.saveCustomDocument(tab.document, token)
  }
  const { own, aside } = await (await open()).drafts.find('1')
  assert.deepEqual([own, aside].sort(), [work(1), work(2)])
})

test('unsaved work for a conflict that is no longer there gets a draft of its own', async (t) => {
  const { saves, open } = await startVscode(t)
  const tab = await open()
  await tab.load('1')
  tab.tell(work(1, '1'))
  assert.deepEqual(await tab.drafts.find('2'), { own: null, aside: work(1, '1') })
  assert.deepEqual(saves, [uri], 'the tab has nothing unsaved any more')
  await tab.drafts.dropAside()
  assert.deepEqual(await tab.drafts.find('2'), { own: null, aside: null })
})

test('unsaved work comes back from the backup of a window that was closed', async (t) => {
  const { provider, storage, open, kept } = await startVscode(t)
  const tab = await open()
  tab.tell(work(1))
  const destination = fileUri(path.join(storage, 'backups', 'one'))
  const backup = await provider.backupCustomDocument(tab.document, { destination }, token)
  assert.deepEqual(await kept(), [])
  assert.equal(await (await open(backup.id)).load(), work(1))
})

test('Save As does not pass for Apply', async (t) => {
  const { provider, open } = await startVscode(t)
  const { document } = await open()
  await assert.rejects(async () => provider.saveCustomDocumentAs(document, uri, token), /Use Apply/)
})

test('Revert loads the page again with what was saved last, and later work counts again', async (t) => {
  const { provider, changes, open } = await startVscode(t)
  const tab = await open()
  await tab.load()
  tab.tell(work(1))
  await provider.saveCustomDocument(tab.document, token)
  tab.tell(work(2))
  await provider.revertCustomDocument(tab.document, token)
  assert.equal(tab.pages.length, 2)
  tab.tell(work(3))
  assert.equal(changes.length, 2, 'the page that is going away no longer counts')
  assert.equal(await tab.load(), work(1))
  tab.tell(work(2))
  assert.equal(changes.length, 3)
})
