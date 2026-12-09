# Git Trace

A fast Git panel for [Orca](https://github.com/stablyai/orca): commit log with graph, branches, changes and commit, stashes, and a three-way merge editor that opens as a full tab.

Based on [Git Toolbox for Orca](https://github.com/serhii-f8/orca-GitToolBox) (MIT) and rewritten for speed and the Orca look.

## Features

- **Log**: commit graph with lanes and ref badges, rendered as a virtual list and paged while you scroll. Filter by text, branch, author and date.
- **Branches**: local, remote and tags as a tree with folders and favourites; checkout, new branch or tag, rename, delete, merge, rebase, compare.
- **Commit details**: author, message, changed files, and the branches that contain the commit. A file's diff opens in its own editor tab (or inside the panel, see `diffOpen`).
- **Changes**: staged, unstaged, untracked and conflicted files; stage, rollback, diff with the changed span of each line marked; commit, amend, commit and push; stashes.
- **Conflicts**: a dialog listing conflicted files, and a merge editor tab with Yours · Result · Theirs, take or ignore each change, edit the Result, F7 / Shift+F7 between conflicts, undo, and Apply.
- **Status bar**: branch with ahead/behind counts, background fetch, and a notice when the branch falls behind.
- **Worktrees**: every worktree of the project as a card: its agent (working, needs you, done), commits ahead of and behind a base branch, uncommitted files, the files it would conflict on when merged into the base (a real merge on git 2.38+, an overlap of changed files before that), and which other worktrees change the same files. Open it in Orca, show its log, or diff its commits against the base.
- **Switcher** (Ctrl/Cmd+K in the panel): jump between projects and worktrees.

## Install

```sh
git clone <this repo> orca-git-trace
orca plugin dev ./orca-git-trace --approve <fingerprint>
```

Orca prints the fingerprint the first time you load the plugin.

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

## Settings

| Setting                | Default |                                                                    |
| ---------------------- | ------- | ------------------------------------------------------------------ |
| `autoFetchMinutes`     | 15      | Background fetch interval; 0 turns it off                          |
| `statusRefreshSeconds` | 30      | How often the status bar re-reads the branch                       |
| `notifyBehind`         | true    | Notify when a fetch finds new commits on the upstream              |
| `pullMode`             | merge   | `ff-only`, `merge` or `rebase`                                     |
| `logPageSize`          | 500     | Commits read per page of the log                                   |
| `diffOpen`             | tab     | Where a file's diff opens: its own editor tab, or inside the panel |

## Development

```sh
pnpm install
pnpm exec tsc -p . --noEmit
orca plugin check .
```

Tests use `orca/testing` and run with Node's test runner through Orca's register hook.

## License

MIT. See [LICENSE](LICENSE).
