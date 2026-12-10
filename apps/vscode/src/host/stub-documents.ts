// The documents behind Git Trace tabs: VS Code opens each tab on a git-trace: URI (stub-uri.utils.ts)
// and this provider reads the stub file the URI names, which is what the tab's page gets.
import * as vscode from 'vscode'
import { readFile } from 'node:fs/promises'
import { STUB_EDITORS, STUB_SCHEME } from '@/constants/extension.constants.ts'
import { stubFileOf, stubUriParts } from './stub-uri.utils.ts'

const EXTS = STUB_EDITORS.map((e) => e.ext)

/** The URI a stub file opens on. */
export const stubUri = (file: string): vscode.Uri =>
  vscode.Uri.from({ scheme: STUB_SCHEME, ...stubUriParts(file) })

/** The stub file behind a Git Trace tab's URI, or null for any other URI. */
export const stubFileOfUri = (uri: vscode.Uri): string | null =>
  uri.scheme === STUB_SCHEME ? stubFileOf(uri.query, EXTS) : null

/** Serves stub files to the tabs; a stub swept away or never ours reads as empty. */
export const registerStubDocuments = (): vscode.Disposable =>
  vscode.workspace.registerTextDocumentContentProvider(STUB_SCHEME, {
    provideTextDocumentContent: async (uri) => {
      const file = stubFileOfUri(uri)
      return file ? readFile(file, 'utf8').catch(() => '') : ''
    },
  })
