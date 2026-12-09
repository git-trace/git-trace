// The panel/editor <-> worker contract, declared once for both sides.
import type {
  Blame,
  BlameStub,
  Board,
  Branches,
  CommitDetails,
  ConflictData,
  ConflictInfo,
  DiffQuery,
  DiffResult,
  DiffStub,
  FileHistory,
  ImageSource,
  GitAction,
  LogPage,
  LogQuery,
  RepoContext,
  RepoStatus,
  Stash,
  ViewRequest,
} from '#src/shared/git.types.ts'

type Repo = { repo: string }

declare module 'orca' {
  interface PluginRequests {
    /** Orca's local workspaces with the Git project each belongs to, and which one is focused. */
    'repo.context': { output: RepoContext }
    /** Shows a workspace in Orca's window. */
    'workspace.focus': { input: { workspaceId: string }; output: { opened: boolean } }
    'git.branches': { input: Repo; output: Branches }
    'git.log': { input: Repo & LogQuery; output: LogPage }
    'git.authors': { input: Repo; output: string[] }
    'git.details': { input: Repo & { hash: string }; output: CommitDetails }
    /** Branches containing a commit; separate because `git branch --contains` is slow on big repositories. */
    'git.containedIn': { input: Repo & { hash: string }; output: string[] }
    'git.diff': { input: Repo & DiffQuery; output: DiffResult }
    'git.status': { input: Repo; output: RepoStatus }
    'git.stashes': { input: Repo; output: Stash[] }
    'git.conflicts': { input: Repo; output: ConflictInfo }
    'git.conflict': { input: Repo & { path: string }; output: ConflictData }
    'git.action': { input: Repo & GitAction; output: { output: string } }
    /** Opens the merge editor tab for one conflicted file. */
    'merge.open': { input: Repo & { path: string }; output: { opened: boolean } }
    /** Every worktree of the repository's project against a base branch (default: origin's). */
    'worktrees.board': { input: Repo & { base?: string }; output: Board }
    /** Opens a file's diff in its own editor tab; tag names the version in the tab title. */
    'diff.open': { input: DiffStub & { tag: string }; output: { opened: boolean } }
    /** One version of an image as a data URL; url null when missing or too large. */
    'git.image': {
      input: Repo & { path: string; source: ImageSource }
      output: { url: string | null; size: number }
    }
    /** Who last changed each line of a file; rev null is the working tree. */
    'git.blame': { input: Repo & { path: string; rev: string | null }; output: Blame }
    /** Commits that changed a file, newest first, following renames. */
    'git.fileHistory': {
      input: Repo & { path: string; rev: string | null; skip?: number; limit?: number }
      output: FileHistory
    }
    /** Opens a file's blame or history in its own editor tab. */
    'blame.open': { input: BlameStub; output: { opened: boolean } }
    'ui.show': { input: ViewRequest; output: { shown: boolean } }
    /** A view a command asked for while no panel was open to hear it. */
    'ui.pending': { output: { view: ViewRequest | null } }
  }
  interface PluginPanelEvents {
    /** The repository changed: an action, a fetch, or something outside Orca (a terminal). */
    'repo.changed': { repo: string; reason?: string; external?: boolean; from?: string | null }
    /** Worktrees resolved to their Git projects in the background: ask for the context again. */
    'workspaces.updated': Record<string, never>
    'settings.changed': Record<string, never>
    'ui.show': ViewRequest
  }
}
