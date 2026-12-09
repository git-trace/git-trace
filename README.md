<p align="center">
  <img src="src/assets/logo-banner.png" alt="Git Trace" width="760" />
</p>

# Git Trace

A fast Git panel for [Orca](https://github.com/stablyai/orca): commit log with graph, branches, changes and commit, stashes, a worktree board, and a three-way merge editor that opens as a full tab.

## Features

- **Log**: commit graph with lanes and ref badges, rendered as a virtual list and paged while you scroll, so tens of thousands of commits scroll smoothly. Filter by text, branch, author and date. The context menu copies the hash or message, checks out, creates a branch or tag, cherry-picks, reverts and resets the current branch.
- **Branches**: local, remote and tags as a tree with `/` folders and favourites. Checkout, new branch or tag, rename, delete, merge, rebase, update (pull or fast-forward), push, and show the commits a branch has that the current one lacks.
- **Commit details**: author, message, refs, parents, changed files with lines added and deleted, and buttons for Checkout, New Branch, Cherry-Pick and Revert. The branches containing the commit are read on demand, since `git branch --contains` is slow on big repositories.
- **Diffs**: a file's diff opens in its own editor tab (or inside the panel, see `diffOpen`), with the changed span of each replaced line marked. Working-tree and staged diffs stay current while files change.
- **Changes**: conflicted, staged, unstaged and untracked files; stage, unstage, rollback; commit, amend, commit and push.
- **Stashes**: newest first; apply, pop, drop, create a branch from a stash, and see its diff.
- **Operations in progress**: a banner during a merge, rebase, cherry-pick or revert to continue, skip, abort or commit the merge.
- **Conflicts**: a dialog listing conflicted files with whole-file Accept Yours / Accept Theirs, and a merge editor tab with Yours · Result · Theirs: take (» «) or ignore (×) each change, edit the Result, move between conflicts, undo, and Apply. Modify/delete and add/add conflicts are handled too.
- **Worktrees**: every worktree of the project as a card: its agent (working, needs you, done), commits ahead of and behind a base branch, uncommitted files, the files it would conflict on when merged into the base (a real merge on git 2.38+, an overlap of changed files before that), and which other worktrees change the same files. Open it in Orca, show its log, or diff its commits against the base. The base is remembered per project.
- **Blame & file history**: a tab per file with who last changed each line (newer commits marked brighter, uncommitted lines called out), and every commit that changed the file, renames followed. Pick a commit to open its diff, blame the file before that change, blame it at that commit, or show it in the log. Open it from the right-click menu of a file in a commit or in Changes, or from the Blame / History buttons of a diff tab.
- **Switcher**: jump between Orca's projects and worktrees, grouped by Git project and searchable.
- **Status bar**: branch with ahead/behind counts, background fetch, and a notice when the branch falls behind.
- **WSL**: workspaces Orca opens as `\\wsl.localhost\<Distro>\…` run git inside that distro, which avoids slow access and "dubious ownership" errors.

## Requirements

- Orca 1.4.291 or newer.
- `git` on the `PATH` of the Orca host (inside the distro for WSL workspaces). git 2.38 or newer gives exact conflict predictions on the Worktrees tab.

## Install

From GitHub:

```sh
orca plugin install duknd/orca-git-trace
```

From a local clone, as a development plugin that reloads when its files change:

```sh
git clone https://github.com/duknd/orca-git-trace.git
orca plugin dev load ./orca-git-trace
```

Git Trace runs its own worker (it starts `git`), so Orca asks for approval the first time: the command stops with `approval_required`, lists what the plugin is granted, and prints the command to re-run with `--approve <fingerprint>`.

Open the **Git Trace** panel from Orca's right sidebar, or run one of the commands below from the command palette.

## Commands

| Command                               | Keybinding                |
| ------------------------------------- | ------------------------- |
| Git Trace: Show Log                   |                           |
| Git Trace: Show Changes               |                           |
| Git Trace: Show Worktrees             |                           |
| Git Trace: Switch Project or Worktree |                           |
| Git Trace: Resolve Conflicts          |                           |
| Git Trace: Fetch                      | click the status bar item |
| Git Trace: Update (Pull)              | Mod+Shift+U               |
| Git Trace: Push                       |                           |

Fetch, Update and Push act on the focused workspace's repository.

## Keyboard

| Where           | Keys                            | Action                                    |
| --------------- | ------------------------------- | ----------------------------------------- |
| Panel           | Ctrl/Cmd+K                      | Open the project and worktree switcher    |
| Switcher        | Enter / Shift+Enter             | Show that Git here / also open it in Orca |
| Log             | ↑ ↓ PageUp PageDown Home End    | Move the selection                        |
| Log text filter | Enter / Escape                  | Apply / clear the filter                  |
| Commit message  | Ctrl/Cmd+Enter                  | Commit                                    |
| Commit message  | Ctrl/Cmd+Shift+Enter            | Commit and push                           |
| Merge editor    | F7 / Shift+F7                   | Next / previous conflict                  |
| Merge editor    | Ctrl/Cmd+Z (outside the Result) | Undo the last decision                    |
| Merge editor    | Ctrl/Cmd+Enter                  | Apply the result                          |

## Settings

| Setting                | Default |                                                                    |
| ---------------------- | ------- | ------------------------------------------------------------------ |
| `autoFetchMinutes`     | 15      | Background fetch interval; 0 turns it off                          |
| `statusRefreshSeconds` | 30      | How often the status bar re-reads the branch; 0 only on changes    |
| `notifyBehind`         | true    | Notify when a fetch finds new commits on the upstream              |
| `pullMode`             | merge   | `ff-only`, `merge` or `rebase`                                     |
| `logPageSize`          | 500     | Commits read per page of the log (50–5000)                         |
| `diffOpen`             | tab     | Where a file's diff opens: its own editor tab, or inside the panel |

Branch favourites are kept in the plugin's storage; splitter sizes, the last picked workspace and the Worktrees base branch are kept by the panel.

## How it works

- A **worker** (`src/worker.ts`) runs in Node on the Orca host. It starts `git`, answers the panel's requests, keeps the status bar current and fetches in the background.
- The **panel** (`src/panel.html`) and the **merge** and **diff editors** (`src/merge.html`, `src/diff.html`) are HTML pages that talk to the worker through `orca.plugin.request`. The contract is declared once in `src/protocol.ts`.
- Orca opens editors on files, so the merge and diff tabs open small JSON stubs (`*.gittrace`, `*.gitdiff`). They live in `.git/git-trace/` of the main worktree, or in a `.git-trace/` folder that Git Trace adds to the repository's `info/exclude` in a linked worktree, and are removed after two days.
- Nothing the panel sends is passed to git as an option: refs, paths and stash names are checked first, git runs with `GIT_LITERAL_PATHSPECS=1`, and `GIT_EDITOR=true` keeps git from opening an editor.

Access the plugin asks for: read and change workspaces (to list them, open them and open files), show notifications, its own storage, and its own settings. `orca plugin validate .` prints the full list.

## Development

```sh
pnpm install
orca plugin types .              # writes .orca/types, which tsconfig.json extends (git-ignored)
orca plugin dev watch . --check  # load into Orca, stream logs and reloads, check after each reload
```

| Command                       | What it does                                                   |
| ----------------------------- | -------------------------------------------------------------- |
| `pnpm test`                   | `orca plugin test .`: every `*.test.ts` on Node's test runner  |
| `orca plugin test src/ui`     | Tests of one folder only                                       |
| `pnpm exec tsc -p . --noEmit` | Type check                                                     |
| `pnpm lint` / `pnpm lint:fix` | ESLint                                                         |
| `pnpm format:check`           | Prettier                                                       |
| `pnpm validate`               | `orca plugin validate .`: the manifest the way Orca loads it   |
| `pnpm check`                  | `orca plugin check .`: validate, then check the custom editors |

- Tests sit next to the code and use `orca/testing`, which Orca resolves for `orca plugin test`. `src/worker.test.ts` drives the worker against real repositories in a temp folder.
- `scripts/make-conflict-demo.sh [dir]` builds a throwaway repository stopped in a merge with conflicting, modify/delete and add/add files, for trying the conflicts dialog and the merge editor.
- `orca plugin shot . --panel git` saves a PNG of the panel; `orca plugin logs local.git-trace` prints the worker's log.
- A Husky pre-commit hook runs ESLint and Prettier on staged files.

```text
orca-plugin.json        manifest: panel, editors, commands, settings, capabilities
src/
  worker.ts             worker entry: request handlers, commands, status bar
  worker/               git runner, reads, actions, guards, parsers, conflicts, worktree board
  protocol.ts           panel/editor <-> worker requests and events
  shared/git.types.ts   JSON shapes shared by worker and UI
  panel.html            panel page  -> ui/panel-main.ts
  merge.html            merge tab   -> ui/merge-main.ts
  diff.html             diff tab    -> ui/diff-main.ts
  ui/                   views, services, pure models (graph, diff, merge) and their tests
  assets/styles/        CSS on Orca's --orca-* theme variables
scripts/                developer scripts
```

Conventions for contributors and coding agents are in [AGENTS.md](AGENTS.md).

## License

Proprietary. See [LICENSE](LICENSE). Code derived from [Git Toolbox for Orca](https://github.com/serhii-f8/orca-GitToolBox) stays under the MIT License; its notice is in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
