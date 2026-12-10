// Inline blame, a VS Code feature (Orca lets plugins draw nothing into its editors): the faint
// "author, age • subject" after the line the cursor is on, and over that text a hover with the
// commit and links to its diff, the file's blame and its history.
import * as vscode from 'vscode'
import type { OrcaWorkerApi } from 'orca/worker'
import type { BlameCommit } from '#src/modules/blame/blame.types.ts'
import { formatDate, relativeTime } from '@plugin/core/ui/format.utils.ts'
import { openBlameTab, openDiffTab } from '@plugin/core/worker/editor-stub.ts'
import { INLINE_BLAME_SETTING, SETTINGS_SECTION } from '@/constants/extension.constants.ts'
import type { PanelBridge } from '@/host/panel-bridge.ts'
import { createBlameSource } from './blame-source.ts'
import {
  commandUri,
  commitAtLine,
  hoverLinks,
  hoverMarkdown,
  inlineText,
  type FileBlame,
  type OpenRequest,
} from './inline-blame.utils.ts'

/** Runs a hover link; the hover trusts this command and no other. */
const OPEN_COMMAND = 'gitTrace.inlineBlame.open'
/** Cursor moves and typing settle this long before git is asked. */
const SETTLE_MS = 200

type Shown = { uri: string; line: number; file: FileBlame; commit: BlameCommit }

const isEnabled = (): boolean =>
  vscode.workspace.getConfiguration(SETTINGS_SECTION).get<boolean>(INLINE_BLAME_SETTING) !== false

export const registerInlineBlame = (
  orca: OrcaWorkerApi,
  bridge: PanelBridge,
): vscode.Disposable => {
  const source = createBlameSource()
  const decoration = vscode.window.createTextEditorDecorationType({
    after: {
      color: new vscode.ThemeColor('editorCodeLens.foreground'),
      fontStyle: 'italic',
      margin: '0 0 0 3em',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  })
  let shown: Shown | null = null
  let ticket = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const hide = (): void => {
    shown = null
    for (const editor of vscode.window.visibleTextEditors) editor.setDecorations(decoration, [])
  }

  const show = async (editor: vscode.TextEditor, mine: number): Promise<void> => {
    const doc = editor.document
    const line = editor.selection.active.line
    const file = await source.get(doc)
    // A newer cursor move or edit has taken over while git ran.
    if (mine !== ticket || !file || line >= doc.lineCount) return
    const commit = commitAtLine(file.blame, line)
    if (!commit) return
    const end = doc.lineAt(line).range.end
    const contentText = inlineText(commit, relativeTime(commit.time))
    const range = new vscode.Range(end, end)
    editor.setDecorations(decoration, [{ range, renderOptions: { after: { contentText } } }])
    shown = { uri: doc.uri.toString(), line, file, commit }
  }

  /** Hides the annotation at once; the new one comes when the cursor has settled. */
  const refresh = (): void => {
    const mine = ++ticket
    clearTimeout(timer)
    hide()
    const editor = vscode.window.activeTextEditor
    if (!editor || editor.document.uri.scheme !== 'file' || !isEnabled()) return
    timer = setTimeout(() => void show(editor, mine), SETTLE_MS)
  }

  const open = async (request: OpenRequest): Promise<void> => {
    try {
      if (request.kind === 'diff') await openDiffTab(orca, request.stub, request.tag)
      else await openBlameTab(orca, request.stub)
    } catch (err) {
      void vscode.window.showErrorMessage(`Git Trace: ${(err as Error)?.message ?? err}`)
    }
  }

  const hover: vscode.HoverProvider = {
    provideHover: (doc, position) => {
      if (shown?.uri !== doc.uri.toString() || shown.line !== position.line) return undefined
      // Only over the annotation after the line's text, never over the code itself.
      if (position.character < doc.lineAt(position.line).text.length) return undefined
      const { file, commit } = shown
      const links = hoverLinks(file, commit).map(({ label, request }) => ({
        label,
        uri: commandUri(OPEN_COMMAND, request),
      }))
      const age = relativeTime(commit.time)
      const markdown = new vscode.MarkdownString(
        hoverMarkdown(commit, formatDate(commit.time), age, links),
      )
      markdown.isTrusted = { enabledCommands: [OPEN_COMMAND] }
      return new vscode.Hover(markdown)
    },
  }

  const subscriptions: vscode.Disposable[] = [
    decoration,
    vscode.commands.registerCommand(OPEN_COMMAND, open),
    vscode.languages.registerHoverProvider({ scheme: 'file' }, hover),
    vscode.window.onDidChangeActiveTextEditor(refresh),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.textEditor === vscode.window.activeTextEditor) refresh()
    }),
    vscode.workspace.onDidCloseTextDocument(source.forget),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(`${SETTINGS_SECTION}.${INLINE_BLAME_SETTING}`)) refresh()
    }),
    // A commit, checkout or pull changes who wrote what without touching the editor's text.
    bridge.onPost((name) => {
      if (name !== 'repo.changed') return
      source.clear()
      refresh()
    }),
    new vscode.Disposable(() => clearTimeout(timer)),
  ]
  refresh()
  return vscode.Disposable.from(...subscriptions)
}
