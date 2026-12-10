# Git Trace for VS Code

A fast Git panel: a commit graph that stays quick on long histories, a branch tree, staging and committing, stashes, a worktree board, plus diff, blame and three-way merge views that open as editor tabs.

It is the same Git Trace that runs in [Orca](https://github.com/stablyai/orca), with the same features and settings: the Orca plugin's code runs inside VS Code unchanged.

## Where things are

- **Git view**: the Git Trace icon in the activity bar. Log, Changes and Worktrees tabs, the project and worktree switcher, fetch, update and push. Drag the view to the secondary side bar or the panel if you want it wider; below 760 px the branch tree becomes a drawer.
- **Editor tabs**: a file's diff, its blame and history, and the merge editor open as tabs. They are small files Git Trace writes inside `.git/git-trace/` (or an excluded `.git-trace/` folder in a linked worktree), opened with the Git Trace editors.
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
| `gitTrace.inlineBlame`          | true    | Show blame on the current line     |

Author pictures are fetched by the extension host, never by the view. In a GitHub repository GitHub is asked which account made commits with the address; any other remote asks that server's GitLab avatar API; only a repository with no remote, or on a server that is not GitLab, uses Gravatar. Each lookup sends the author's email address (its SHA-256 hash to Gravatar) to that server. Turn `gitTrace.authorAvatars` off to send nothing and keep initials.

## Requirements

- VS Code 1.90 or newer.
- `git` on the `PATH`.

## Support

Git Trace is free and open source. If it saves you time, you can support its development through [GitHub Sponsors](https://github.com/sponsors/git-trace).

## License

MIT. See [LICENSE](LICENSE).
