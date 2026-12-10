// Names VS Code knows Git Trace by: the view, the configuration section and the editor tabs.

/** The webview view that holds the plugin's panel (contributes.views in package.json). */
export const PANEL_VIEW_ID = 'gitTrace.panel'

/** Settings live under `gitTrace.<key>`, the keys being those of orca-plugin.json. */
export const SETTINGS_SECTION = 'gitTrace'

/** Turns inline blame (the current line's author after its text) on and off. */
export const INLINE_BLAME_SETTING = 'inlineBlame'

/** Settings Orca does not have, for what only VS Code lets an extension do. */
export const VSCODE_ONLY_SETTINGS: readonly string[] = [INLINE_BLAME_SETTING]

/** The plugin's pages, by the name of their HTML file in dist/webview. */
export type PageName = 'panel' | 'merge' | 'diff' | 'blame'

/** The URI scheme Git Trace tabs open on, in place of their stub files (host/stub-documents.ts). */
export const STUB_SCHEME = 'git-trace'

/** Editor tabs: the stub file extension the plugin writes, and the page that shows it. */
export const STUB_EDITORS: readonly { ext: string; viewType: string; page: PageName }[] = [
  { ext: '.gittrace', viewType: 'gitTrace.merge', page: 'merge' },
  { ext: '.gitdiff', viewType: 'gitTrace.diff', page: 'diff' },
  { ext: '.gitblame', viewType: 'gitTrace.blame', page: 'blame' },
]

/** Palette commands whose result is news (a fetch, pull or push outcome), shown as a message. */
export const NOTIFY_COMMANDS = new Set(['gittrace.fetch', 'gittrace.pull', 'gittrace.push'])
