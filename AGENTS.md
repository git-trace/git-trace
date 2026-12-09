# AGENTS.md

Guidance for coding agents working in this repository. Read [README.md](README.md) for the monorepo and [apps/plugin/README.md](apps/plugin/README.md) for what the plugin does.

## Project

- Monorepo on pnpm workspaces: `apps/plugin` is the Orca plugin, `apps/web` the website (not started). Orca installs only `apps/plugin`, so it has no dependencies, no symlinks and imports nothing from outside its folder. Dev tools live at the root.
- Paths in the sections below are relative to `apps/plugin/` unless they start with `apps/`.
- **Git Trace**: an [Orca](https://github.com/stablyai/orca) plugin (id `git-trace`, dev key `local.git-trace`) with a Git panel, a merge editor tab and a diff tab.
- Manifest: `orca-plugin.json` (`manifestVersion: 2`, `execution: trusted-worker`, `pluginApi: 1`, Orca `>=1.4.291`).
- TypeScript is loaded by Orca as is: no build step, no bundler, no runtime dependencies. `devDependencies` are only for lint, format and type check.
- License: proprietary (`LICENSE`). Code derived from Git Toolbox for Orca stays under MIT: keep `THIRD_PARTY_NOTICES` in the repository and in every copy that ships.
- Package manager: pnpm 9. Orca's typings live in `.orca/types` (git-ignored); run `orca plugin types apps/plugin` when they are missing.

## Commands

```sh
pnpm typecheck                      # tsc -p apps/plugin --noEmit
pnpm exec eslint <files>            # lint the files you touched
pnpm exec prettier --check <files>  # format check
orca plugin test apps/plugin/src/ui # tests of one folder
pnpm test                           # all tests, including src/worker.test.ts on real repositories
pnpm validate                       # orca plugin validate apps/plugin (manifest, offline)
pnpm check                          # orca plugin check apps/plugin (validate + editors)
```

Run the narrowest check that covers the change. Run one heavy command at a time.

## Architecture

Three runtimes share one contract:

| Runtime     | Entry                                                                | Runs in                    | Can use                     |
| ----------- | -------------------------------------------------------------------- | -------------------------- | --------------------------- |
| Worker      | `src/worker.ts` → `src/worker/*`                                     | Node on the Orca host      | `node:*`, `orca/worker` API |
| Panel       | `src/panel.html` → `src/ui/panel-main.ts`                            | HTML panel (right sidebar) | DOM, the `orca` global      |
| Editor tabs | `src/merge.html` → `merge-main.ts`, `src/diff.html` → `diff-main.ts` | HTML custom editors        | DOM, the `orca` global      |

- `src/protocol.ts` declares every request (`PluginRequests`) and every worker → panel event (`PluginPanelEvents`) on module `orca`.
- `src/shared/git.types.ts` holds the data shapes. Everything crossing `orca.plugin.request` is plain JSON: objects, arrays, strings, numbers, booleans. No `undefined` fields, `Date`, `Map` or class instances.
- UI code never imports from `src/worker/`, and the worker never imports from `src/ui/`. Shared code goes in `src/shared/`.

### Worker (`src/worker/`)

| File                | Holds                                                                       |
| ------------------- | --------------------------------------------------------------------------- |
| `git-runner.ts`     | `runGit`/`runGitBuffer`, native vs WSL repositories, `hostPath`, `mapLimit` |
| `git-guards.ts`     | `assertRefName`, `assertRev`, `assertPaths`, `assertStash`                  |
| `git-read.ts`       | read-only queries (log, branches, details, diff, status, stashes)           |
| `git-actions.ts`    | every write, dispatched by `GitAction.op` in `runAction`                    |
| `git-parse.ts`      | pure parsers of git's machine-readable output                               |
| `conflicts.ts`      | conflicted files, the three versions of a file, writing a resolution        |
| `editor-stub.ts`    | stub files that open the merge and diff tabs                                |
| `status-tracker.ts` | status bar item, background fetch, `repo.changed` for outside changes       |
| `workspaces.ts`     | Orca workspaces mapped to Git projects                                      |
| `worktree-board.ts` | the Worktrees tab data                                                      |
| `reveal-panel.ts`   | shows the panel from a palette command through Orca's CLI                   |

### UI (`src/ui/`)

- Entries: `panel-main.ts`, `merge-main.ts`, `diff-main.ts`.
- `panel.store.ts`: panel state and `git(...)`, the repository-scoped request helper. `request.service.ts`: raw `request(...)` with the busy spinner.
- `*.view.ts`: one area of the panel each (log, branch tree, details, changes, stashes, board, switcher, banner, diff).
- `*.service.ts`: actions started from the UI (`git-actions.service.ts` runs one action at a time with a toast and a refresh).
- Pure modules with tests: `graph-layout.ts`, `diff-parse.ts`, `merge-model.ts`, `merge-render.ts`, `line-diff.utils.ts`. Keep them free of DOM.
- `virtual-list.ts`: fixed-row-height virtual list. Use it for anything that can grow large.
- `overlay.ts`: toasts, context menus, dialogs, clipboard.

## Recipes

**Add a read request**

1. Add the shapes to `src/shared/git.types.ts`.
2. Declare the request in `PluginRequests` in `src/protocol.ts`.
3. Implement it in `src/worker/git-read.ts` (parsers in `git-parse.ts`).
4. Register it in `src/worker.ts` with `orca.panels.handle(name, safe((i) => ...))`, taking the repository from `repoOf(i)`.
5. Call it from the UI with `git(...)` from `panel.store.ts`.

**Add a git write**

1. Add a variant to the `GitAction` union in `src/shared/git.types.ts`.
2. Handle it in `runAction` in `src/worker/git-actions.ts`, validating every value with `git-guards.ts`.
3. Start it from the UI through `git-actions.service.ts`. The worker posts `repo.changed` after every action, so views refresh on their own.

**Change the manifest**

- New commands, keybindings, events or capabilities need a new approval: `orca plugin dev reload apps/plugin --approve <fingerprint>`.
- Keep the Commands and Settings tables in `README.md` in step with `orca-plugin.json`.

## Rules that keep git safe

- Nothing the panel sends becomes a git option. Check refs, paths and stash names with `git-guards.ts`, and put paths after `--`.
- `buildCommand` sets `GIT_LITERAL_PATHSPECS=1` and `GIT_EDITOR=true`. Never start anything interactive.
- Repositories named `\\wsl.localhost\<Distro>\…` run git inside the distro. Turn paths git prints into host paths with `hostPath`.
- Keep slow queries lazy: `git branch --contains` and the author list are read only when asked for.
- Stub files go only in `.git/git-trace/` or an excluded `.git-trace/`, and `editor-stub.ts` only ever removes its own extensions.
- Worker handlers throw `GitError` with a readable message; `safe(...)` passes the message and a stable `code` to the panel.

## Code conventions

- At most 400 lines per file; split by concern before reaching it.
- Arrow functions assigned to `const` (ESLint `func-style: expression`).
- Imports: `#src/*` across folders (`package.json` `imports` + `tsconfig.json` `paths`), `./` within a folder, never `../` (ESLint). Keep the `.ts` extension in specifiers.
- Type-only imports use `import type` or inline `type` (ESLint `consistent-type-imports`). Unused names start with `_`.
- File names: kebab-case with a role suffix: `.view.ts`, `.service.ts`, `.utils.ts`, `.constants.ts`, `.store.ts`, `.types.ts`, `.dialog.ts`, `.controller.ts`, `-main.ts` for entries, `.test.ts` for tests.
- Every file starts with a comment saying what it holds. Comments explain why and the invariants, not the next line.
- Prettier: no semicolons, single quotes, trailing commas, width 100.

## UI and styles

- Plain DOM and template strings, no framework. Escape every value put into HTML with `esc()` from `format.utils.ts`.
- Styles are plain CSS in `src/assets/styles/`: `base/`, `layout/_l-*.css`, `components/_c-*.css`, `panels/_p-*.css`, pulled in by `main.css` (panel), `merge.css` and `diff.css`. `@media` rules stay in the file of the part they style.
- Class names: a short prefix and one `_`: `l-` layout, `c-` component, `p-` panel or dialog, `is-` state (`c-log_row`, `is-active`).
- Colours, fonts and spacing come from Orca's `--orca-*` theme variables so light and dark themes follow. Icons are inline stroke SVGs in `icons.constants.ts` using `currentColor`.
- Panel preferences go in `localStorage` through `readPref`/`writePref` with keys in `PREF_KEYS`; data the plugin keeps for the person (favourites) goes in `orca.storage`.

## Testing

- Tests sit next to the code as `*.test.ts` and import `{ assert, test }` (and `mockHost`, `mountWorker` for the worker) from `orca/testing`.
- Parsers are tested with recorded git output; pure UI models are tested directly; `src/worker.test.ts` covers handlers end to end on temp repositories.
- In Orca: `orca plugin dev watch apps/plugin --check`, `orca plugin shot apps/plugin --panel git`, `orca plugin dev request apps/plugin git.status --data '{"repo":"/abs/path"}'`, `orca plugin logs local.git-trace`.
- `scripts/make-conflict-demo.sh [dir]` builds a repository stopped mid-merge for the conflicts dialog and the merge editor.

## Commits

- Conventional commits (`feat(merge): …`, `fix(status): …`, `docs: …`) with a body that says why. No AI attribution.
- The Husky pre-commit hook runs `lint-staged` (ESLint `--fix` and Prettier).
- `.orca/`, `plans/` and `node_modules/` are git-ignored; never commit them.
