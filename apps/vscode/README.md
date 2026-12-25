# Git Trace for VS Code

A fast Git panel: a commit graph that stays quick on long histories, a branch tree, staging and committing, stashes, a worktree board, plus diff, blame and three-way merge views that open as editor tabs.

It is the same Git Trace that runs in [Orca](https://github.com/stablyai/orca), with the same features and settings: the Orca plugin's code runs inside VS Code unchanged. More on the website: [git-trace.github.io](https://git-trace.github.io).

![Git Trace: the three-way merge tab beside the Worktrees board, with a merge stopped on one conflict](https://git-trace.github.io/demo/demo-light.jpg)

## Where things are

- **Git view**: the Git Trace icon in the activity bar. Log, Changes and Worktrees tabs, the project and worktree switcher, fetch, update and push. Drag the view to the secondary side bar or the panel if you want it wider; below 760 px the branch tree becomes a drawer.
- **Editor tabs**: a file's diff, its blame and history, and the merge editor open as tabs. They are small files Git Trace writes inside `.git/git-trace/` (or an excluded `.git-trace/` folder in a linked worktree), opened with the Git Trace editors. The merge tab is marked as unsaved while it holds merged work. Saving it, by hand or by auto save, keeps that work as a draft in the extension's storage, and the tab goes on with it when it is opened again; only the Apply button writes the file. Each conflict of a file has its own draft; one from an earlier conflict, or from another window, can only be copied out. A draft is deleted once it is applied or discarded, or after 30 days. Drafts are in the folder `merge-drafts` of the extension's global storage, `User/globalStorage/git-trace.git-trace/` in VS Code's user data (`~/.config/Code` on Linux, `~/Library/Application Support/Code` on macOS, `%APPDATA%\Code` on Windows), and hold the text of the file. They go by the path of the repository: after you rename or move its folder, the merge tab no longer finds them. A tab opens on a `git-trace:` address that names only the tab, so the Explorer never shows those files, and `.git-trace/` is added to the defaults of `files.exclude`.
- **Inline blame**: the line the cursor is on ends with who last changed it, how long ago and the commit's subject. Hover that text for the commit and links to its diff, the file's blame and its history. Unsaved edits count as uncommitted lines. Turn it off with `gitTrace.inlineBlame`.
- **Status bar**: the current branch with ahead and behind counts; click it to fetch.
- **Command palette**: every command starts with "Git Trace:" (Fetch, Update (Pull), Push, Show Log, Show Changes, Show Worktrees, Resolve Conflicts, Switch Project or Worktree).

The view follows the folder of the file you are editing. In a multi-root window every folder is listed, along with the other worktrees of its repository; opening a worktree that is not in the window opens it in a new one.

## Settings

| Setting                         | Default | What it does                       |
| ------------------------------- | ------- | ---------------------------------- |
| `gitTrace.pullMode`             | merge   | How Update (pull) combines changes |
| `gitTrace.diffOpen`             | tab     | Where file diffs open              |
| `gitTrace.logPageSize`          | 500     | Log page size                      |
| `gitTrace.autoFetchMinutes`     | 15      | Background fetch every (minutes)   |
| `gitTrace.notifyBehind`         | true    | Tell me about incoming commits     |
| `gitTrace.authorAvatars`        | true    | Show author pictures               |
| `gitTrace.statusRefreshSeconds` | 30      | Status bar polling (seconds)       |
| `gitTrace.commitMessageAi`      | auto    | Write commit messages with         |
| `gitTrace.inlineBlame`          | true    | Show blame on the current line     |

Before a commit, Git Trace asks when a file that goes into it has changes in the editor that are not saved: save and commit, commit without saving, or cancel. A file that is staged whole is staged again once it is saved, so the commit has what you typed. A file staged only in part is saved and nothing more: what you typed stays unstaged. What you unstage while the question is open stays out of the commit as well. When a file cannot be saved or staged, or nothing is staged any more, nothing is committed. This goes by VS Code's own setting `git.promptToSaveFilesBeforeCommit`: `always` (the default), `staged` (no question when you commit every tracked change with nothing staged) or `never`.

The sparkle button in the commit box writes the message from the staged changes (every tracked change when nothing is staged), in the style of the last commits. With `gitTrace.commitMessageAi` on `auto` it asks Copilot through VS Code's language model API when you have it; VS Code asks you once to allow that. Without Copilot, or set to `claude` or `codex`, it runs that agent's CLI with no tools and no hooks. The diff and the last 12 commit subjects go to that AI under your own account, only when you press the button. `off` hides the button.

Author pictures are fetched by the extension host, never by the view. In a GitHub repository GitHub is asked which account made commits with the address; any other remote asks that server's GitLab avatar API; only a repository with no remote, or on a server that is not GitLab, uses Gravatar. Each lookup sends the author's email address (its SHA-256 hash to Gravatar) to that server. Turn `gitTrace.authorAvatars` off to send nothing and keep initials.

## Requirements

- VS Code 1.90 or newer.
- Git: the one VS Code itself uses (its `git.path` setting included), otherwise the one on the `PATH`.

## Support

Git Trace is free and open source. If it saves you time, you can support its development through [GitHub Sponsors](https://github.com/sponsors/git-trace).

## License

MIT. See [LICENSE](LICENSE).
