// The merge tab: a custom editor VS Code marks as unsaved while it holds merged work. Saving the tab
// keeps that work as a draft in the extension's storage, so tasks, auto save and closing go on, and
// the tab finds it again. Only the page's own Apply writes the Result: it checks for open conflicts
// and that the file is still the one that was read, which a plain Save cannot.
import * as vscode from 'vscode'
import { createMergeDrafts, readDraftFile, writeDraftFile } from '@/host/merge-drafts.ts'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import type { FrameMessage, HostMessage } from '@/shared/bridge.types.ts'
import { showPage } from './webview-page.ts'

type MergeDocument = vscode.CustomDocument & {
  /** The stub: which file of which repository is merged. */
  text: string
  /** The page's unfinished work, as it last told; null when there is none. */
  draft: string | null
  /** The draft that is in storage. */
  stored: string | null
  webview: vscode.Webview | null
  /** The page is being loaded again: what the one before still says no longer counts. */
  reloading: boolean
}

const USE_APPLY = 'Use Apply in the merge tab to save the Result.'
const SAVED: HostMessage = { t: 'event', scope: 'frame', name: 'draft.saved', payload: null }

const fileOf = (stub: string): string => {
  try {
    return String((JSON.parse(stub) as { path: unknown }).path)
  } catch {
    return 'The file'
  }
}

export const registerMergeEditor = (
  context: vscode.ExtensionContext,
  bridge: PanelBridge,
  viewType: string,
): vscode.Disposable => {
  const changed = new vscode.EventEmitter<vscode.CustomDocumentContentChangeEvent<MergeDocument>>()
  const drafts = createMergeDrafts(
    vscode.Uri.joinPath(context.globalStorageUri, 'merge-drafts').fsPath,
  )
  void drafts.sweep()

  const forget = async (document: MergeDocument): Promise<void> => {
    const { stored } = document
    if (stored === null) return
    document.stored = null
    await drafts.remove(document.text, stored)
  }

  /** Stores the newest draft: the person may go on merging while one is being written. */
  const save = async (document: MergeDocument): Promise<void> => {
    while (document.draft !== document.stored) {
      const { draft } = document
      if (draft === null) {
        await forget(document)
        continue
      }
      await drafts.write(document.text, draft)
      document.stored = draft
    }
    if (document.stored !== null) void document.webview?.postMessage(SAVED)
  }

  const onDraft = (document: MergeDocument, draft: string | null): void => {
    if (document.reloading) return
    document.draft = draft
    if (draft !== null) return changed.fire({ document })
    // Applied or discarded. A clean tab is not saved again, so the draft goes right here; a custom
    // editor turns clean only by a save, which has nothing to write by now.
    forget(document).catch((err) => console.error(err))
    void vscode.workspace.save(document.uri)
  }

  /** A closed tab with a draft looks like a finished merge; the file still has its conflict. */
  const remind = (document: MergeDocument): void => {
    if (document.stored === null) return
    void vscode.window.showInformationMessage(
      `${fileOf(document.text)} is not resolved yet. Your merge is kept as a draft: open the file's merge tab again and press Apply.`,
    )
  }

  const provider: vscode.CustomEditorProvider<MergeDocument> = {
    onDidChangeCustomDocument: changed.event,
    openCustomDocument: async (uri, { backupId }) => {
      const text = (await vscode.workspace.openTextDocument(uri)).getText()
      const stored = await drafts.read(text)
      const backup = backupId ? await readDraftFile(vscode.Uri.parse(backupId).fsPath) : null
      const document: MergeDocument = {
        uri,
        text,
        draft: backup ?? stored,
        stored,
        webview: null,
        reloading: false,
        dispose: () => remind(document),
      }
      return document
    },
    resolveCustomEditor: async (document, panel) => {
      document.webview = panel.webview
      const link = bridge.attach(panel.webview, 'editor', 'merge', {
        text: () => document.text,
        draft: () => {
          document.reloading = false
          return document.draft
        },
      })
      const listening = panel.webview.onDidReceiveMessage((message: FrameMessage) => {
        if (message?.t === 'draft') onDraft(document, message.draft)
      })
      panel.onDidDispose(() => {
        document.webview = null
        listening.dispose()
        link.dispose()
      })
      await showPage(context, panel.webview, 'merge', 'editor')
    },
    saveCustomDocument: save,
    saveCustomDocumentAs: () => Promise.reject(new Error(USE_APPLY)),
    // Back to what was saved last: the page starts over, reading the conflict and that draft.
    revertCustomDocument: async (document) => {
      document.draft = document.stored
      if (!document.webview) return
      document.reloading = true
      await showPage(context, document.webview, 'merge', 'editor').catch((err) => {
        // "Don't Save" reverts too, and the tab may be gone by now.
        if (document.webview) throw err
      })
    },
    backupCustomDocument: async (document, { destination }) => {
      if (document.draft !== null) await writeDraftFile(destination.fsPath, document.draft)
      return {
        id: destination.toString(),
        delete: () => void vscode.workspace.fs.delete(destination).then(undefined, () => undefined),
      }
    },
  }

  return vscode.Disposable.from(
    changed,
    vscode.window.registerCustomEditorProvider(viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  )
}
