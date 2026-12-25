<p align="center">
  <img src="src/assets/logo-banner.png" alt="Git Trace" width="760" />
</p>

# Git Trace

A fast Git panel for [Orca](https://github.com/stablyai/orca): commit log with graph, branches, changes and commit, stashes, a worktree board, and a three-way merge editor that opens as a full tab.

## Features

- **Log**: commit graph with lanes and ref badges, rendered as a virtual list and paged while you scroll, so tens of thousands of commits scroll smoothly. Search commit messages and hashes, the files a commit changed (a path, a folder or part of a file name) or the text it added or removed, and filter by branch, author and date; a search or a filter by author or date lists the matching commits as dots, without the graph's lines. The context menu copies the hash or message, checks out, creates a branch or tag, compares, cherry-picks, reverts, rebases interactively and resets the current branch.
- **Branches**: local, remote and tags as a tree with `/` folders and favourites. Checkout, new branch or tag, rename, delete, merge, rebase, update (pull or fast-forward), push, and show the commits a branch has that the current one lacks. A push sends the one branch it was asked for and nothing else, and its dialog names where that goes, by git's own settings for the branch (push remote, push refspecs, `push.default`). If that place changes while the dialog is open, or the URL of the remote does, nothing is pushed. A branch that tracks a remote branch of another name asks where to push: to its own name, or to the branch it tracks.
- **Branch picker**: click the branch chip in the toolbar (or Git Trace: Checkout to…) to check out any branch, remote branch or tag from a searchable list, create a branch (from the current one or any ref) or check out detached. The … button after Pull and Push has Pull (Rebase), Pull from… (any remote branch into the current one) and Push to… (another remote).
- **Commit details**: author, message, refs, parents, changed files with lines added and deleted, and buttons for Checkout, New Branch, Cherry-Pick and Revert. The branches containing the commit are read on demand, since `git branch --contains` is slow on big repositories.
- **Diffs**: diffs open in one editor tab that follows the file you click (or inside the panel, see `diffOpen`). Ctrl/Cmd+click a file, pick Open Diff in New Tab from its menu, or press the button in the diff tab's header to keep a diff in a tab of its own. Diffs have syntax colours and the changed span of each replaced line marked; working-tree and staged diffs stay current while files change.
- **Changes**: conflicted, staged, unstaged and untracked files; stage, unstage, rollback; commit, amend, commit and push (when only the push fails, it says so: the commit is made; nothing is pushed when another branch was checked out in between, or when the commit took longer than about two minutes). Each repository and worktree keeps its own unfinished message while you switch between them. The sparkle button in the message box has Claude Code or Codex write the message from the staged changes, in the style of the recent commits.
- **Compare**: on any branch, tag or commit, Compare with Current Branch, or Select for Compare and then Compare with '…' on another one, opens every file that differs between the two in one diff tab.
- **Interactive rebase**: Interactively Rebase from Here… on a commit lists it and every later commit, oldest first. Drag them into a new order (or Alt+↑ / Alt+↓), and pick, reword (the new message is typed right there), edit (stop to amend), squash, fixup or drop each one, then Start Rebase. A stop to edit or for conflicts goes on from the banner. Commits with a merge among them are refused, since the rebase would flatten it.
- **Stashes**: newest first; apply, pop, drop, create a branch from a stash, and see its diff.
- **Operations in progress**: a banner during a merge, rebase, cherry-pick or revert to continue, skip, abort or commit the merge.
- **Long-running Git**: a commit, pull, push or any other change is never cut short, however long a hook or the network takes. Under the tabs a line says which one is running in which repository and how to stop it from a terminal, and later how it ended, also after the panel showed another repository or was closed. Until then that repository takes no other change; a fetch or a push holds up only another of its kind, so work goes on beside it. With Git older than 2.41 a fetch and a pull of one repository do not run at once, because Git would mix up what they got. Git has no keyboard here: a hook or a remote that wants to ask for something fails instead of waiting.
- **Conflicts**: a dialog listing conflicted files with whole-file Accept Yours / Accept Theirs, and a merge editor tab with Yours · Result · Theirs: take (» «) or ignore (×) each change, edit the Result, move between conflicts, undo, and Apply, with syntax colours in all three columns. When the conflict changed after the tab read it (the rebase went on, the file was edited elsewhere), Apply writes nothing: your Result stays to be copied, and Reload brings the new conflict. Modify/delete and add/add conflicts are handled too.
- **Worktrees**: every worktree of the project as a card: its agent (working, needs you, done), commits ahead of and behind a base branch, uncommitted files, the files it would conflict on when merged into the base (a real merge on git 2.38+, an overlap of changed files before that), and which other worktrees change the same files. Open it in Orca, show its log, or diff its commits against the base. The base is remembered per project.
- **Blame & file history**: a tab per file with who last changed each line, in syntax colours, each commit with its own colour and every line shaded by the age of its commit (uncommitted lines called out), and every commit that changed the file, renames followed. Pick a commit to open its diff, blame the file before that change, blame it at that commit, or show it in the log. Open it from the right-click menu of a file in a commit or in Changes, or from the Blame / History buttons of a diff tab.
- **Switcher**: jump between Orca's projects and worktrees, grouped by Git project and searchable.
- **Status bar**: branch with ahead/behind counts, background fetch, and a notice when the branch falls behind.
- **WSL**: workspaces Orca opens as `\\wsl.localhost\<Distro>\…` run git inside that distro, which avoids slow access and "dubious ownership" errors.

## Requirements

- Orca 1.4.291 or newer.
- `git` on the `PATH` of the Orca host (inside the distro for WSL workspaces). Force push needs git 2.30 or newer, which can tell whether the remote has commits you have not seen. git 2.38 or newer gives exact conflict predictions on the Worktrees tab.

## Install

From Orca's community catalog: search for **Git Trace** under Settings › Plugins, or run

```sh
orca plugin install git-trace.git-trace
```

The catalog lists each `vX.Y.Z` tag of this repository, and Orca updates the plugin from it.

Git Trace also runs in VS Code: see [apps/vscode](https://github.com/git-trace/git-trace/tree/main/apps/vscode).

From a local clone, as a development plugin that reloads when its files change:

```sh
git clone https://github.com/git-trace/git-trace.git
orca plugin dev load ./git-trace/apps/plugin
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
| Git Trace: Checkout to…               | Mod+Shift+B               |
| Git Trace: Pull from…                 |                           |

Fetch, Update and Push act on the focused workspace's repository. Checkout to… and Pull from… open the Git panel with their picker.

## Keyboard

| Where           | Keys                            | Action                                    |
| --------------- | ------------------------------- | ----------------------------------------- |
| Panel           | Ctrl/Cmd+K                      | Open the project and worktree switcher    |
| Switcher        | Enter / Shift+Enter             | Show that Git here / also open it in Orca |
| Branch picker   | type, ↑ ↓, Enter / Escape       | Filter, move, pick / close                |
| Log             | ↑ ↓ PageUp PageDown Home End    | Move the selection                        |
| Log text filter | Enter / Escape                  | Apply / clear the filter                  |
| Changed files   | Ctrl/Cmd+click                  | Open the diff in a new tab                |
| Commit message  | Ctrl/Cmd+Enter                  | Commit                                    |
| Commit message  | Ctrl/Cmd+Shift+Enter            | Commit and push                           |
| Merge editor    | F7 / Shift+F7                   | Next / previous conflict                  |
| Merge editor    | Ctrl/Cmd+Z (outside the Result) | Undo the last decision                    |
| Merge editor    | Ctrl/Cmd+Enter                  | Apply the result                          |
| Rebase dialog   | Alt+↑ / Alt+↓                   | Move the focused commit up / down         |
| Rebase dialog   | Ctrl/Cmd+Enter / Escape         | Start the rebase / close the dialog       |

## Settings

| Setting                | Default |                                                                 |
| ---------------------- | ------- | --------------------------------------------------------------- |
| `autoFetchMinutes`     | 15      | Background fetch interval; 0 turns it off                       |
| `statusRefreshSeconds` | 30      | How often the status bar re-reads the branch; 0 only on changes |
| `notifyBehind`         | true    | Notify when a fetch finds new commits on the upstream           |
| `pullMode`             | merge   | `ff-only`, `merge` or `rebase`                                  |
| `logPageSize`          | 500     | Commits read per page of the log (50–5000)                      |
| `diffOpen`             | tab     | Where a file's diff opens: an editor tab, or inside the panel   |
| `authorAvatars`        | true    | Author pictures from GitLab, GitHub or Gravatar; off: initials  |
| `commitMessageAi`      | auto    | Who writes a commit message: `auto`, `claude`, `codex` or `off` |

Author pictures are fetched by the worker, never by the panel. Each host shows its own pictures: in a GitHub repository, GitHub is asked which account made commits with the address (this repository's commits, then a search of public commits; without a token GitHub allows 60 and 10 such lookups an hour and a minute), a repository on any other server asks that server's GitLab avatar API, and only a repository with no remote, or on a server that is not GitLab, uses Gravatar. When the host knows no picture for the address, the initials stay. Each lookup sends the author's email address (its SHA-256 hash to Gravatar) to that server; turn `authorAvatars` off to send nothing.

A commit message is written only when you press the sparkle button. The worker runs the agent's own CLI (`claude -p` with its small model, or `codex exec`) with no tools and no hooks, in an empty temporary folder, and sends it the staged diff (every tracked change when nothing is staged) and the last 12 commit subjects. They reach that AI's provider under your own account; Git Trace keeps no key and sends nothing anywhere else. The message lands in the box for you to read and edit; Ctrl/Cmd+Z brings back what was there. Set `commitMessageAi` to `off` to hide the button.

Branch favourites are kept in the plugin's storage; splitter sizes, the last picked workspace and the Worktrees base branch are kept by the panel.

## How it works

- A **worker** (`src/worker.ts`) runs in Node on the Orca host. It starts `git`, answers the panel's requests, keeps the status bar current and fetches in the background.
- The **panel** (`src/panel.html`) and the **merge** and **diff editors** (`src/merge.html`, `src/diff.html`) are HTML pages that talk to the worker through `orca.plugin.request`. The contract is declared once in `src/protocol.ts`.
- Orca opens editors on files, so the merge and diff tabs open small JSON stubs (`*.gittrace`, `*.gitdiff`). They live in `.git/git-trace/` of the main worktree, or in a `.git-trace/` folder that Git Trace adds to the repository's `info/exclude` in a linked worktree, and are removed after two days.
- Nothing the panel sends is passed to git as an option: refs, paths and stash names are checked first, git runs with `GIT_LITERAL_PATHSPECS=1`, and `GIT_EDITOR=true` keeps git from opening an editor.

Access the plugin asks for: read and change workspaces (to list them, open them and open files), show notifications, its own storage, and its own settings. `orca plugin validate .` prints the full list.

## Development

Git Trace lives in `apps/plugin` of the [git-trace](https://github.com/git-trace/git-trace) monorepo. Setup, commands and conventions are in the README and AGENTS.md at the root of that repository.

## Support

Git Trace is free and open source. If it saves you time, you can support its development through [GitHub Sponsors](https://github.com/sponsors/git-trace).

## License

MIT. See [LICENSE](LICENSE).
