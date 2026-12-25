// The window's folders on real repositories: which worktree is focused, and which are open here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { FakeEmitter, loadOnVscode } from '../host-bundle.testkit.ts'
import type * as hostCallsFile from './host-calls.ts'
import type { StatusBar } from './status-bar.host.ts'
import type * as directoryFile from './workspace-directory.ts'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'git-trace-folders-')))
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd })

const makeRepo = (name: string): string => {
  const dir = path.join(root, name)
  mkdirSync(path.join(dir, 'src'), { recursive: true })
  writeFileSync(path.join(dir, 'src', 'f.txt'), 'one\n')
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  return dir
}

const fileUri = (fsPath: string) => ({ scheme: 'file', fsPath })

/** A window on the given folders; `show` makes a file the active editor, null leaves none. */
const openWindow = async (...folders: string[]) => {
  const editorMoved = new FakeEmitter<unknown>()
  const foldersMoved = new FakeEmitter<unknown>()
  const tabsChanged = new FakeEmitter<unknown>()
  const groupsChanged = new FakeEmitter<unknown>()
  const window = {
    activeTextEditor: undefined as object | undefined,
    onDidChangeActiveTextEditor: editorMoved.event,
    tabGroups: {
      activeTabGroup: {} as object,
      onDidChangeTabs: tabsChanged.event,
      onDidChangeTabGroups: groupsChanged.event,
    },
  }
  const workspace = {
    workspaceFolders: folders.map((f) => ({ uri: fileUri(f) })),
    onDidChangeWorkspaceFolders: foldersMoved.event,
  }
  const opened: string[] = []
  const vscode = {
    EventEmitter: FakeEmitter,
    Uri: { file: (fsPath: string) => ({ fsPath }) },
    commands: {
      executeCommand: async (_id: string, uri: { fsPath: string }) => void opened.push(uri.fsPath),
    },
    window,
    workspace,
  }
  const { createWorkspaceDirectory: create } = await loadOnVscode<typeof directoryFile>(
    'host/workspace-directory.ts',
    vscode,
  )
  const { createHostCall } = await loadOnVscode<typeof hostCallsFile>('host/host-calls.ts', vscode)
  const directory = create()
  const hostCall = createHostCall(directory, {} as StatusBar)
  const focused = async () => (await directory.readContext())?.workspaceId ?? null
  const show = (file: string | null) => {
    window.activeTextEditor = file ? { document: { uri: fileUri(file) } } : undefined
    return focused()
  }
  const setFolders = (...next: string[]) => {
    workspace.workspaceFolders = next.map((f) => ({ uri: fileUri(f) }))
    foldersMoved.fire(undefined)
    return focused()
  }
  /** The repositories announced as focused, in turn. */
  const announced: (string | undefined)[] = []
  directory.onDidChangeFocus((focus) => void announced.push(focus?.workspaceId))
  /** Puts a tab on a file in front, which VS Code reports by one of its two events. */
  const goToTab = async (file: string, by: 'tabs' | 'groups') => {
    window.tabGroups.activeTabGroup = { activeTab: { input: { uri: fileUri(file) } } }
    const event = by === 'tabs' ? tabsChanged : groupsChanged
    event.fire(undefined)
    await focused()
    await new Promise((done) => setImmediate(done))
  }
  return { hostCall, opened, show, setFolders, announced, goToTab }
}

test('the focus stays on the last file while no file is active', async () => {
  const [a, b] = [makeRepo('focus-a'), makeRepo('focus-b')]
  const { show, setFolders } = await openWindow(a, b)
  assert.equal(await show(null), `local::${a}`, 'the first folder before any file')
  assert.equal(await show(path.join(b, 'src/f.txt')), `local::${b}`)
  assert.equal(await show(null), `local::${b}`, 'Settings must not move it to the first folder')
  assert.equal(await show('/etc/hosts'), `local::${b}`, 'nor a file outside every folder')
  assert.equal(await setFolders(a), `local::${a}`, 'a folder that left the window is let go')
})

test('a folder opened through a symbolic link has the repository it leads to in focus', async () => {
  const real = makeRepo('real')
  const link = path.join(root, 'link')
  symlinkSync(real, link)
  const { show } = await openWindow(link)
  assert.equal(await show(null), `local::${real}`)
  assert.equal(await show(path.join(link, 'src/f.txt')), `local::${real}`)
})

test('a worktree nested in another is not mistaken for it when a window has only one open', async () => {
  const main = makeRepo('nesting')
  const nested = path.join(main, '.worktrees', 'wt')
  git(main, 'worktree', 'add', '-q', nested, '-b', 'wt')
  const { hostCall, opened } = await openWindow(path.join(nested, 'src'))
  await hostCall('workspace.open', { workspaceId: `local::${nested}` })
  assert.deepEqual(opened, [], 'already in this window')
  await hostCall('workspace.open', { workspaceId: `local::${main}` })
  assert.deepEqual(opened, [main])
})

test('the focus follows the tab in front, in the same group or in another', async () => {
  const [a, b] = [makeRepo('tabs-a'), makeRepo('tabs-b')]
  const { announced, goToTab } = await openWindow(a, b)
  await goToTab(path.join(a, 'src/f.txt'), 'tabs')
  await goToTab(path.join(b, 'src/f.txt'), 'tabs')
  await goToTab(path.join(a, 'src/f.txt'), 'groups')
  assert.deepEqual(announced, [`local::${a}`, `local::${b}`, `local::${a}`])
})

test('a repository opened through a symbolic link is open here', async () => {
  const real = makeRepo('opened-real')
  const link = path.join(root, 'opened-link')
  symlinkSync(real, link)
  const { hostCall, opened } = await openWindow(link)
  await hostCall('workspace.open', { workspaceId: `local::${real}` })
  assert.deepEqual(opened, [])
})
