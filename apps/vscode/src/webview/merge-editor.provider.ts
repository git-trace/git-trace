// The merge tab: a custom editor VS Code marks as unsaved while it holds merged work. Saving the tab
// keeps that work as a draft in the extension's storage, so tasks, auto save and closing go on, and
// the tab finds it again. Only the page's own Apply writes the Result: it checks for open conflicts
// and that the file is still the one that was read, which a plain Save cannot.
import * as vscode from 'vscode'
import {
  createMergeDrafts,
  readDraftFile,
  stampOf,
  writeDraftFile,
  type StoredDraft,
} from '@/host/merge-drafts.ts'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import type { FoundDrafts, FrameMessage, HostMessage } from '@/shared/bridge.types.ts'
import { showPage } from './webview-page.ts'

type MergeDocument = vscode.CustomDocument & {
  /** The stub: which file of which repository is merged. */
  text: string
  /** The page's unfinished work, as it last told; null when there is none. */
  draft: string | null
  /** What storage has of that work. */
  stored: StoredDraft | null
  /** Another draft of the file, there to be copied. */
  aside: StoredDraft | null
  /** The removal of the last draft, which a search must not overtake. */
  forgetting: Promise<void>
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

  const warnUnreadable = (document: MergeDocument, err: unknown): void =>
    void vscode.window.showWarningMessage(
      `A merge draft of ${fileOf(document.text)} could not be read, so the tab opened without it. The draft was left as it is: ${String((err as Error)?.message ?? err)}`,
    )

  /** The unsaved work of a window that was closed. */
  const restore = async (document: MergeDocument, backupId: string): Promise<void> => {
    try {
      const draft = await readDraftFile(vscode.Uri.parse(backupId).fsPath)
      if (draft !== null) stampOf(draft)
      document.draft = draft
    } catch (err) {
      warnUnreadable(document, err)
    }
  }

  const forget = (document: MergeDocument): Promise<void> => {
    const { stored } = document
    document.stored = null
    if (stored) document.forgetting = drafts.remove(stored)
    return document.forgetting
  }

  /** Stores the newest draft: the person may go on merging while one is being written. */
  const save = async (document: MergeDocument): Promise<void> => {
    while (document.draft !== (document.stored?.draft ?? null)) {
      if (document.draft === null) await forget(document)
      else document.stored = await drafts.write(document.text, document.draft, document.stored)
    }
    if (document.stored) void document.webview?.postMessage(SAVED)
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

  /** The page shows the conflict `stamp`: gives it that conflict's draft, unsaved work first. */
  const find = async (document: MergeDocument, stamp: string | null): Promise<FoundDrafts> => {
    document.reloading = false
    await document.forgetting.catch(() => undefined)
    const { draft } = document
    if (draft !== null && stampOf(draft) !== stamp) {
      const unsaved = draft !== document.stored?.draft
      // Work for another conflict keeps a draft of its own.
      if (unsaved) await save(document)
      document.draft = null
      document.stored = null
      if (unsaved) void vscode.workspace.save(document.uri)
    }
    const { own, aside, failure } = await drafts.find(document.text, stamp)
    if (failure !== null) warnUnreadable(document, failure)
    if (document.draft === null) {
      document.stored = own
      document.draft = own?.draft ?? null
      document.aside = aside
    } else document.aside = own && own.file !== document.stored?.file ? own : aside
    return { own: document.draft, aside: document.aside?.draft ?? null }
  }

  /** A closed tab with a draft looks like a finished merge: says what is still to do, if anything. */
  const remind = async (document: MergeDocument): Promise<void> => {
    if (!document.stored) return
    const { repo, path } = JSON.parse(document.text) as { repo: string; path: string }
    const now = await bridge.request('git.conflictStamp', { repo, path }).catch(() => null)
    const stamp = (now as { stamp: string | null } | null)?.stamp
    const next =
      stamp === undefined
        ? `Your merge of ${path} is kept as a draft.`
        : stamp === stampOf(document.stored.draft)
          ? `${path} is not resolved yet. Your merge is kept as a draft: open the file's merge tab again and press Apply.`
          : `${path} was resolved or changed since you merged it. That merge is kept as a draft for 30 days, in case the same conflict comes back.`
    void vscode.window.showInformationMessage(next)
  }

  const provider: vscode.CustomEditorProvider<MergeDocument> = {
    onDidChangeCustomDocument: changed.event,
    openCustomDocument: async (uri, { backupId }) => {
      const text = (await vscode.workspace.openTextDocument(uri)).getText()
      const document: MergeDocument = {
        uri,
        text,
        draft: null,
        stored: null,
        aside: null,
        forgetting: Promise.resolve(),
        webview: null,
        reloading: false,
        dispose: () => void remind(document),
      }
      if (backupId) await restore(document, backupId)
      return document
    },
    resolveCustomEditor: async (document, panel) => {
      document.webview = panel.webview
      const link = bridge.attach(panel.webview, 'editor', 'merge', {
        text: () => document.text,
        drafts: {
          find: (stamp) => find(document, stamp),
          dropAside: async () => {
            if (document.aside) await drafts.remove(document.aside)
          },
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
      document.draft = document.stored?.draft ?? null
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
