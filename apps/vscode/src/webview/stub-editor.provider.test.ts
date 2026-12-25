// Git Trace's editor tabs as VS Code sees them: a merge tab with work in it counts as unsaved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type * as vscode from 'vscode'
import { FakeEmitter, loadOnVscode } from '../host-bundle.testkit.ts'

type Provider = vscode.CustomEditorProvider<vscode.CustomDocument>
type Message = { t: string; unsaved?: boolean }

const uri = { scheme: 'git-trace', query: '', path: '/f.txt (merge).gittrace' } as vscode.Uri

const openMergeTab = async () => {
  const providers = new Map<string, Provider>()
  const saves: unknown[] = []
  const messages = new FakeEmitter<Message>()
  const closed = new FakeEmitter<void>()
  const fake = {
    EventEmitter: FakeEmitter,
    Disposable: { from: () => ({ dispose: () => undefined }) },
    Uri: { joinPath: (base: object) => base },
    window: {
      registerCustomEditorProvider: (type: string, provider: Provider) => {
        providers.set(type, provider)
        return { dispose: () => undefined }
      },
    },
    workspace: {
      openTextDocument: async () => ({ getText: () => '{}' }),
      save: async (saved: unknown) => void saves.push(saved),
      fs: { readFile: async () => new TextEncoder().encode(PAGE) },
    },
  }
  const { registerStubEditors } = await loadOnVscode<{
    registerStubEditors: (context: object, bridge: object) => unknown
  }>('webview/stub-editor.provider.ts', fake)
  registerStubEditors({ extensionUri: uri }, { attach: () => ({ dispose: () => undefined }) })

  const provider = providers.get('gitTrace.merge')
  assert.ok(provider?.onDidChangeCustomDocument, 'the merge tab can be marked as unsaved')
  const token = {} as vscode.CancellationToken
  const document = await provider.openCustomDocument(uri, {} as never, token)
  const changes: unknown[] = []
  provider.onDidChangeCustomDocument((e: { document: unknown }) => void changes.push(e.document))
  const webview = {
    onDidReceiveMessage: messages.event,
    asWebviewUri: () => 'https://w/dist',
    cspSource: 'https://w',
  }
  const panel = { webview, onDidDispose: closed.event } as unknown as vscode.WebviewPanel
  await provider.resolveCustomEditor(document, panel, token)
  return { provider, document, changes, saves, messages, token }
}

const PAGE =
  '<link href="./assets/styles/merge.css" rel="stylesheet" />' +
  '<script src="./modules/conflicts/ui/merge-main.ts" type="module"></script>'

test('merged work marks the tab as unsaved, and a plain save does not pass for Apply', async () => {
  const { provider, document, changes, messages, token } = await openMergeTab()
  await provider.saveCustomDocument(document, token)
  messages.fire({ t: 'unsaved', unsaved: true })
  messages.fire({ t: 'unsaved', unsaved: true })
  assert.deepEqual(changes, [document])
  await assert.rejects(async () => provider.saveCustomDocument(document, token), /Use Apply/)
  await assert.rejects(
    async () => provider.backupCustomDocument(document, {} as never, token),
    /Use Apply/,
  )
})

test('the tab is clean again once the page has nothing left to lose', async () => {
  const { provider, document, saves, messages, token } = await openMergeTab()
  messages.fire({ t: 'unsaved', unsaved: true })
  messages.fire({ t: 'unsaved', unsaved: false })
  assert.deepEqual(saves, [uri])
  await provider.saveCustomDocument(document, token)
})
