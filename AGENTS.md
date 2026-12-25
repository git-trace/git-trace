# AGENTS.md

Guidance for coding agents working in this repository. Read [README.md](README.md) for the monorepo and [apps/plugin/README.md](apps/plugin/README.md) for what the plugin does.

## Project

- Monorepo on pnpm workspaces: `apps/plugin` is the Orca plugin, `apps/vscode` the VS Code extension built from the plugin's sources, `apps/web` the website (Astro; `.github/workflows/deploy-web.yml` publishes it to https://git-trace.github.io). Orca installs only `apps/plugin`, so it has no dependencies, no symlinks and imports nothing from outside its folder. Dev tools live at the root.
- Paths in the sections below are relative to `apps/plugin/` unless they start with `apps/`.
- **Git Trace**: an [Orca](https://github.com/stablyai/orca) plugin (id `git-trace`, dev key `local.git-trace`) with a Git panel, a merge editor tab and a diff tab.
- Manifest: `orca-plugin.json` (`manifestVersion: 2`, `execution: trusted-worker`, `pluginApi: 1`, Orca `>=1.4.291`).
- TypeScript is loaded by Orca as is: no build step, no bundler, no runtime dependencies. `devDependencies` are only for lint, format and type check.
- License: MIT. `LICENSE` sits at the root and in `apps/plugin` (Orca ships only that folder); keep the two identical.
- Package manager: pnpm 9. Orca's typings live in `.orca/types` (git-ignored); run `orca plugin types apps/plugin` when they are missing.

## Commands

```sh
pnpm typecheck                      # tsc -p apps/plugin --noEmit
pnpm exec eslint <files>            # lint the files you touched
pnpm exec prettier --check <files>  # format check
pnpm test                           # orca plugin test apps/plugin: every test, including real-repository ones;
                                    # always the whole plugin (a subfolder is taken as the plugin root and fails)
pnpm validate                       # orca plugin validate apps/plugin (manifest, offline)
pnpm check                          # orca plugin check apps/plugin (validate + editors)
```

Run the narrowest check that covers the change. Run one heavy command at a time.

## Architecture

Three runtimes share one contract:

| Runtime     | Entry                                                                                                                                                          | Runs in                    | Can use                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | --------------------------- |
| Worker      | `src/worker.ts` → each module's `worker/<m>.worker.ts`                                                                                                         | Node on the Orca host      | `node:*`, `orca/worker` API |
| Panel       | `src/panel.html` → `src/shell/panel-main.ts`                                                                                                                   | HTML panel (right sidebar) | DOM, the `orca` global      |
| Editor tabs | `src/merge.html` → `modules/conflicts/ui/merge-main.ts`, `src/diff.html` → `modules/diff/ui/diff-main.ts`, `src/blame.html` → `modules/blame/ui/blame-main.ts` | HTML custom editors        | DOM, the `orca` global      |

- Code is split by feature: `src/core/` (what every module uses), `src/modules/<m>/` (one feature each) and `src/shell/` (the panel frame: entry, state, tabs).
- Each module owns its data shapes (`<m>.types.ts`), its requests and events (`<m>.protocol.ts`, merged into `PluginRequests` / `PluginPanelEvents` of module `orca`), its worker code (`worker/`), its panel code (`ui/`) and the tests next to them. Requests and events used by every module are in `core/shared/core.protocol.ts`.
- Everything crossing `orca.plugin.request` is plain JSON: objects, arrays, strings, numbers, booleans. No `undefined` fields, `Date`, `Map` or class instances.
- Panel code (`**/ui/**`, `shell/`) never imports worker code (`**/worker/**`, `worker.ts`), and the worker never imports panel code, not even types (ESLint). Share through `core/shared/` or a `*.types.ts` file.
- Orca loads a plugin without a bundler: at run time only `orca` and relative paths resolve. `#src/*` works for `import type` (erased before run time) and nowhere else; every value import is relative (`./` or `../`).

### Core (`src/core/`)

| Path                                                                                                                         | Holds                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/git.types.ts`                                                                                                        | Shapes several modules use: `Commit`, `Ref`, `ChangedFile`, `Operation`, `Side`, `RepoInput`                                                                                                                                                 |
| `shared/action.types.ts`                                                                                                     | `GitAction`: the union of every module's actions                                                                                                                                                                                             |
| `shared/core.protocol.ts`                                                                                                    | `git.action`, `git.jobs`, `git.jobSeen`, `ui.show`, `ui.pending` and the events every panel hears                                                                                                                                            |
| `shared/job.types.ts`, `shared/action-names.constants.ts`                                                                    | `Job`: a git write that is at work or has just ended, and the answer to `git.action`; the name people see for each `op`                                                                                                                      |
| `shared/view.types.ts`                                                                                                       | `ViewRequest`: what the panel should show                                                                                                                                                                                                    |
| `shared/text-parts.ts`                                                                                                       | `splitText`: cuts long text into parts that fit in one message                                                                                                                                                                               |
| `worker/git-runner.ts`                                                                                                       | `runGit`/`runGitBuffer` for reads (ended when their time is up), native vs WSL repositories, `hostPath`, `mapLimit`                                                                                                                          |
| `worker/git-write.ts`                                                                                                        | `writeGit` for everything that changes a repository, the remote or refs: never ended, prints into files, in a session of its own; `stopHint`, and the `lane` (fetch, push, local) a write is in                                              |
| `worker/git-fetch.ts`                                                                                                        | `fetchInTurn`: one fetch of a repository after the other; `pullBesideFetch`: a pull that never reads what a fetch got (`FETCH_HEAD`)                                                                                                         |
| `worker/jobs.ts`                                                                                                             | The writes at work: one per repository, but for a fetch or a push, which hold up only their own kind; the "still running" answer, and how a late one ended                                                                                   |
| `worker/git-guards.ts`                                                                                                       | `assertRefName`, `assertRev`, `assertPaths`, `assertStash`                                                                                                                                                                                   |
| `worker/git-format.ts`                                                                                                       | Field and record separators of the `--format` strings                                                                                                                                                                                        |
| `worker/action-dispatch.ts`                                                                                                  | `runAction`: picks the handler of `GitAction.op` from the modules' action maps (`action.types.ts` types them)                                                                                                                                |
| `worker/handler.utils.ts`                                                                                                    | `repoOf`, `safe` (error shaping), `lastLines`                                                                                                                                                                                                |
| `worker/worker.types.ts`                                                                                                     | `WorkerContext`: tracker, `act`, `show`, `showFromCommand`, `takePending`                                                                                                                                                                    |
| `worker/core.worker.ts`                                                                                                      | `registerCore`: `git.action`, `ui.show`, `ui.pending`                                                                                                                                                                                        |
| `worker/editor-stub.ts`                                                                                                      | Stub files that open the merge, diff and blame tabs                                                                                                                                                                                          |
| `worker/reveal-panel.ts`                                                                                                     | Shows the panel from a palette command through Orca's CLI                                                                                                                                                                                    |
| `worker/agent-cli.ts`, `worker/ai-text.ts`                                                                                   | Writes text with the agent CLI the person has (Claude Code, Codex); `ai-text` is how the host writes it, swapped in VS Code to ask Copilot first                                                                                             |
| `ui/request.service.ts`                                                                                                      | Raw `request(...)` with the busy spinner                                                                                                                                                                                                     |
| `ui/git-actions.service.ts`                                                                                                  | Runs one action at a time with a toast and a refresh, both once git is really done                                                                                                                                                           |
| `ui/before-commit.service.ts`                                                                                                | `mayCommit`: asks a host that wants to be asked before a commit (VS Code, about unsaved files)                                                                                                                                               |
| `ui/jobs.service.ts`                                                                                                         | `sendWrite`: requests a write and waits for how it ends, also when the worker answers that it is still running; the list of jobs                                                                                                             |
| `ui/dom.utils.ts`, `overlay.ts`, `tooltip.ts`, `virtual-list.ts`, `format.utils.ts`, `icons.constants.ts`, `ui.constants.ts` | DOM helpers, toasts/menus/dialogs/clipboard, themed tooltips, a fixed-row-height virtual list (use it for anything that can grow large), formatting, icons, constants                                                                        |
| `ui/quick-pick.ts`, `quick-pick.utils.ts`                                                                                    | A VS Code-style quick-pick (search box over a grouped virtual list) under a button; the branch picker, Pull from… and Push to… use it                                                                                                        |
| `ui/syntax/`                                                                                                                 | Our own syntax highlighter: language rules by file extension, a line tokenizer that carries multi-line state, and `createLineHighlighter`, which caches per-line HTML for virtual lists. Used by Blame, every diff view and the merge editor |

### Shell (`src/shell/`)

`panel-main.ts` (entry), `panel.store.ts` (panel state and `git(...)`, the repository-scoped request helper), `layout.ts` (panel frame and tabs), `jobs.view.ts` (the lines about writes that take long).

### Modules (`src/modules/<m>/`)

| Module       | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `log`        | Commit log (searched by message, changed file or changed text), authors, commit details, containing branches; cherry-pick, revert, reset. `log.view`, `log-filters.view`, `log-render`, `graph-layout`, `details.view`                                                                                                                                                                                                                                                                                                                                                                |
| `branches`   | Branches, remotes, tags; fetch, pull (also rebase once, or from a chosen remote branch), push (also to a chosen remote), checkout, create, rename, delete, merge, rebase, tags; the branch picker on the branch chip and the … sync menu; palette commands fetch/pull/push/checkout/pullFrom. `push-route` and `push-refspec` (where a push goes: one answer for the dialog's `git.pushPlan` and for the push), `branches.push` (the push), `branches.force` (force push that keeps unseen commits), `branch-tree.view`, `branch-ops.service`, `branch-picker.view`, `sync-menu.view` |
| `changes`    | Working tree status; stage, unstage, discard, commit, continue/abort an operation. `changes.view`, `commit-box`, `banner.view`, `commit-message` (the AI-written message)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `stash`      | Stash list; save, pop, apply, drop, branch. `stash.view`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `diff`       | File, commit, range and stash diffs, image versions, the diff tab, comparing two revisions. `diff.view`, `diff-parse`, `diff-main`, `image-diff`, `diff-tab.service`, `compare.service`                                                                                                                                                                                                                                                                                                                                                                                               |
| `conflicts`  | Conflicted files, the three versions of a file with a stamp of what was read, writing a resolution (refused when the stamp no longer matches); the merge tab. `merge-transfer.service` and `result-upload` (large files in parts), `conflicts.dialog`, `merge-main`, `merge-editor`, `merge-model`, `merge-render`, `line-diff.utils`                                                                                                                                                                                                                                                 |
| `rebase`     | Interactive rebase from a commit: the commits it replays, the todo list (fed to git through `cat` as the sequence editor; a reword is a `pick` plus an `exec` that amends the message), the dialog. `rebase.read`, `rebase.todo`, `rebase.actions`, `rebase-steps`, `rebase.dialog`                                                                                                                                                                                                                                                                                                   |
| `blame`      | Blame and file history, their tab. `file-history`, `blame-main`, `blame-render`, `blame-tab.service`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `worktrees`  | The Worktrees board. `worktree-board`, `board.view`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `workspaces` | Orca workspaces mapped to Git projects, the project switcher. `workspaces`, `switcher.view`, `workspace.controller`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `status-bar` | Status bar item, background fetch, `repo.changed` for outside changes. `status-tracker`, `status-bar.worker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `avatars`    | Author pictures by email, each host its own: GitHub's API for GitHub remotes, the server's GitLab avatar API for other remotes, Gravatar only without a remote or GitLab; the worker downloads them as data URLs and caches them, the panel batches the emails of the rows it draws. Setting `authorAvatars`. `avatar-source`, `avatar-download`, `avatars.read`, `avatars.store`, `avatar.view`                                                                                                                                                                                      |

Inside a module: `worker/<m>.parse.ts` (pure parsers of git output), `<m>.read.ts` (read-only queries), `<m>.actions.ts` (an `op` → handler map), `<m>.worker.ts` (`register<M>(orca, ctx)`, which registers the module's requests and commands). `ui/*.view.ts` is one area of the panel each; `*.service.ts` is an action started from the UI. Keep pure models (`graph-layout`, `diff-parse`, `merge-model`, `merge-render`, `line-diff.utils`) free of DOM.

## Recipes

**Add a read request**

1. Add the shapes to `modules/<m>/<m>.types.ts` (to `core/shared/git.types.ts` when several modules use them).
2. Declare the request in `modules/<m>/<m>.protocol.ts` inside `PluginRequests`.
3. Implement it in `modules/<m>/worker/<m>.read.ts` (parsers in `<m>.parse.ts`).
4. Register it in `register<M>` in `modules/<m>/worker/<m>.worker.ts` with `orca.panels.handle(name, safe((i) => ...))`, taking the repository from `repoOf(i)`.
5. Call it from the UI with `git(...)` from `shell/panel.store.ts`.

**Add a git write**

1. Add a variant to the module's action union in `modules/<m>/<m>.types.ts` (`BranchAction`, `ChangesAction`, …); `GitAction` in `core/shared/action.types.ts` is their union.
2. Add its handler to the map in `modules/<m>/worker/<m>.actions.ts`, validating every value with `git-guards.ts` and running git with `writeGit`. `core/worker/action-dispatch.ts` runs it by `op`. A new module adds its map there.
3. Name it in `core/shared/action-names.constants.ts`.
4. Start it from the UI through `core/ui/git-actions.service.ts` (an editor tab: `sendWrite`), never with a bare `request('git.action', …)`, whose answer may be that git is still running. The worker posts `repo.changed` after every action, so views refresh on their own.

**Add a module**

Create `modules/<m>/` with `<m>.types.ts`, `<m>.protocol.ts`, `worker/<m>.worker.ts` exporting `register<M>`, and `ui/`; call `register<M>` from `src/worker.ts`.

**Change the manifest**

- New commands, keybindings, events or capabilities need a new approval: `orca plugin dev reload apps/plugin --approve <fingerprint>`.
- Keep the Commands and Settings tables in `README.md` in step with `orca-plugin.json`.

## Rules that keep git safe

- Nothing the panel sends becomes a git option. Check refs, paths and stash names with `git-guards.ts`, and put paths after `--`.
- `buildCommand` sets `GIT_LITERAL_PATHSPECS=1` and `GIT_EDITOR=true`. Never start anything interactive.
- Repositories named `\\wsl.localhost\<Distro>\…` run git inside the distro. Turn paths git prints into host paths with `hostPath`.
- A view empties itself as soon as the panel moves to another repository, and drops answers that arrive for the one before; an action takes its repository before the first `await`.
- A push names its remote and refspec (`git push -- <remote> refs/heads/<b>:<ref>`), so no config makes it send another branch. The dialog sends back the `stamp` of the plan it showed (a hash that covers the push URLs too, which may carry a password and never leave the worker), and a push that would go elsewhere by then is refused. The push after a commit sends `committedOn`, and is refused when that branch is no longer checked out.
- Keep slow queries lazy: `git branch --contains` and the author list are read only when asked for.
- Stub files go only in `.git/git-trace/` or an excluded `.git-trace/`, and `editor-stub.ts` only ever removes its own extensions.
- Worker handlers throw `GitError` with a readable message; `safe(...)` passes the message and a stable `code` to the panel.

## Orca's limits on requests

Orca refuses a request over 64 KiB, an answer over 1 MiB or with more than 10,000 objects (an array counts as one), more than 120 requests in ten seconds, and a request that takes more than two minutes. VS Code has only the last one, so a feature that works there can still fail in Orca.

- What grows with the repository or the file goes in parts: a log page ends where the answer is full (`page-fit.ts`) and says `hasMore`; a conflict's versions and a long Result go through `merge-transfer.service.ts`. The worker writes a file only once it has all of its parts.
- The next page of a log starts with the last commit already held; another commit there means the log changed, and it is read again from the top.
- A read ends before the panel stops waiting (`runGit` with its time limit). A write is never ended: cut short, it leaves work where nobody looks (the changes a pull put aside, a commit whose filter was not done). After 110 seconds (`PANEL_WAIT_MS`; 25 for a palette command) the answer is that it is still running, git goes on, and `jobs.changed` says how it ended. Nothing follows by itself on a write that was late: Commit and push does not push then.
- `git fetch --all` and `git pull` run only through `git-fetch.ts`: both use `FETCH_HEAD`, and side by side a pull would merge the branches of the fetch as well. The fetch leaves that file alone from Git 2.41 on; with an older one the two refuse each other. A dead connection is not cut: the line about the job says how to stop it.
- The worker keeps running after it has answered, since a plugin with a status bar item is never put to sleep. When the host quits or the plugin is reloaded, git goes on without it because it prints into files; into a pipe it would be ended by its next line.
- Show the error a request failed with. Never take a failed read for an answer such as "not in conflict".

## Code conventions

- At most 400 lines per file; split by concern before reaching it.
- Arrow functions assigned to `const` (ESLint `func-style: expression`).
- Imports: `./` within a folder and relative `../` across folders for values, because Orca resolves only relative paths at run time. `#src/*` (`package.json` `imports` + `tsconfig.json` `paths`) only in `import type`; ESLint rejects it in a value import. Keep the `.ts` extension in specifiers.
- Type-only imports use `import type` or inline `type` (ESLint `consistent-type-imports`). Unused names start with `_`.
- File names: kebab-case with a role suffix: `.view.ts`, `.service.ts`, `.utils.ts`, `.constants.ts`, `.store.ts`, `.types.ts`, `.dialog.ts`, `.controller.ts`, `-main.ts` for entries, `.test.ts` for tests.
- Every file starts with a comment saying what it holds. Comments explain why and the invariants, not the next line.
- Prettier: no semicolons, single quotes, trailing commas, width 100.

## UI and styles

- Plain DOM and template strings, no framework. Escape every value put into HTML with `esc()` from `core/ui/format.utils.ts`.
- Styles are plain CSS in `src/assets/styles/`: `base/`, `layout/_l-*.css`, `components/_c-*.css`, `panels/_p-*.css`, pulled in by `main.css` (panel), `merge.css`, `diff.css` and `blame.css`. Syntax colours and the blame age heat are custom properties in `components/_c-syntax.css`, with a dark default on `:root` and `.light` overrides. `@media` rules stay in the file of the part they style.
- Class names: a short prefix and one `_`: `l-` layout, `c-` component, `p-` panel or dialog, `is-` state (`c-log_row`, `is-active`).
- Colours, fonts and spacing come from Orca's `--orca-*` theme variables so light and dark themes follow. Icons are inline stroke SVGs in `core/ui/icons.constants.ts` using `currentColor`.
- Panel preferences go in `localStorage` through `readPref`/`writePref` with keys in `PREF_KEYS`; data the plugin keeps for the person (favourites) goes in `orca.storage`.

## Testing

- Tests sit next to the code as `*.test.ts` and import `{ assert, test }` (and `mockHost`, `mountWorker` for the worker) from `orca/testing`.
- Parsers (`modules/<m>/worker/<m>.parse.test.ts`) are tested with recorded git output; pure UI models are tested directly; `src/worker.test.ts` covers handlers end to end on temp repositories.
- In Orca: `orca plugin dev watch apps/plugin --check`, `orca plugin shot apps/plugin --panel git`, `orca plugin dev request apps/plugin git.status --data '{"repo":"/abs/path"}'`, `orca plugin logs local.git-trace`.
- `src/orca-limits.testkit.ts` puts Orca's limits between panel code and a mounted worker, which Orca's own kit does not; `src/orca-limits.test.ts` uses it for large files and long logs. `core/ui/fake-dom.testkit.ts` runs views in Node: a stand-in document and an `orca` whose answers the test gives. `modules/workspaces/ui/panel-views.testkit.ts` starts every view of the panel on it, for what a repository switch must clear.
- `src/slow-writes.test.ts` runs writes that outlive the answer beside the same command in a terminal, on two equal repositories that must end up equal; a new write that can take long gets a case there. `slowWorker` in `panel-views.testkit.ts` is the panel's side of it.
- `scripts/make-conflict-demo.sh [dir]` builds a repository stopped mid-merge for the conflicts dialog and the merge editor.

## VS Code extension (`apps/vscode`)

The plugin's worker, panel and editor pages run in VS Code unchanged; `apps/vscode` only supplies Orca's side:

| Orca                                      | VS Code (`apps/vscode/src`)                                                             |
| ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `activate(orca)` of `src/worker.ts`       | `extension.ts` calls it with `host/orca-worker.host.ts`                                 |
| `panels.handle` / `post`, `orca.plugin`   | `host/panel-bridge.ts` (host) and `frame/orca-frame.shim.ts` (webview) over postMessage |
| `host.call` (workspaces, status bar, …)   | `host/host-calls.ts`, `host/workspace-directory.ts`, `host/status-bar.host.ts`          |
| The panel, the editor tabs                | `webview/panel-view.provider.ts` (activity bar view), `webview/stub-editor.provider.ts` |
| `--orca-*` theme variables, `light` class | `frame/theme-bridge.css` maps them to `--vscode-*`; the shim sets the class             |

- `build.mjs` (esbuild) bundles the extension host (CJS) and one ESM bundle per page into `apps/vscode/dist`, and swaps three plugin files (`build.swaps.mjs`): `core/worker/reveal-panel.ts` (Orca's CLI), `core/shared/host-name.ts` (`HOST_NAME`) and `core/worker/ai-text.ts` (Copilot through `vscode.lm` before the agent CLI). `git-runner.ts` and `git-write.ts` also get their `spawn` from `host/git-process.ts`, which starts the git VS Code found (`git.path`).
- Keep the plugin host-neutral: user-facing text names the host with `HOST_NAME`, never "Orca"; a new `host.call` method needs a case in `host-calls.ts`; a new page needs an entry in `PAGES` of `build.mjs`; a new `--orca-*` variable needs a line in `theme-bridge.css`.
- Commands, settings and editor tabs of `orca-plugin.json` are mirrored in `apps/vscode/package.json` (`gitTrace.<key>` settings); `contributes-sync.test.ts` fails when they drift.
- `apps/vscode` is bundled, so it imports with aliases: `@/` for its own `src`, `@plugin/` for `apps/plugin/src`. Tests run with `node --test` and import only `./` values (pure modules, no `vscode`); code that needs `vscode` is loaded through `src/host-bundle.testkit.ts`, which bundles it onto a stand-in.
- VS Code never fires `beforeunload` in a webview. The merge page gives its unfinished work to the host instead (`orca.mergeDraft`, absent in Orca; `modules/conflicts/ui/merge-draft.ts`, `frame/draft-watch.ts`): the tab counts as unsaved while there is some, and Save, Revert and hot exit in `webview/merge-editor.provider.ts` work on that draft (`host/merge-drafts.ts`, in the extension's global storage). Saving never writes the conflicted file, only Apply does, and a draft goes back into the editor only when its stamp is the conflict's.
- Before a commit the panel asks the host (`orca.beforeCommit`, absent in Orca; `core/ui/before-commit.service.ts`), and `host/unsaved-files.ts` asks the person about files of that commit with unsaved changes, under VS Code's own `git.promptToSaveFilesBeforeCommit`. Only a file that was staged whole is staged again once saved, and only while the index has the entry of it that it had when the person was asked: the repository goes on changing while the question is open. It is no request, as those end after two minutes.
- Commands: `pnpm --filter git-trace build | test | typecheck | package`. Try it with `code --extensionDevelopmentPath="$PWD/apps/vscode" <repo>`; add `--user-data-dir` and `--extensions-dir` in a scratch folder to keep your own profile out of it.

## Commits

- Conventional commits (`feat(merge): …`, `fix(status): …`, `docs: …`) with a body that says why. No AI attribution.
- The Husky pre-commit hook runs `lint-staged` (ESLint `--fix` and Prettier).
- `.orca/`, `plans/` and `node_modules/` are git-ignored; never commit them.
