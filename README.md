<p align="center">
  <img src="apps/plugin/src/assets/logo-banner.png" alt="Git Trace" width="760" />
</p>

# Git Trace

Monorepo of **Git Trace**, a fast Git panel for [Orca](https://github.com/stablyai/orca). What the plugin does, how to install it, its commands and settings: [apps/plugin/README.md](apps/plugin/README.md).

## Layout

```text
apps/
  plugin/               the Orca plugin (orca-plugin.json, src/, tests) — shipped on its own
  web/                  the website (not started yet)
package.json            workspace scripts and shared dev tools (TypeScript, ESLint, Prettier, Husky)
pnpm-workspace.yaml
AGENTS.md               conventions for contributors and coding agents
```

Orca installs only the plugin folder, so `apps/plugin` has no dependencies and imports nothing from outside itself. Dev tools are installed once at the root.

## Requirements

- Node 20.6 or newer and pnpm 9.
- Orca 1.4.291 or newer, with its `orca` CLI on the `PATH`.
- `git`.

## Getting started

```sh
pnpm install
orca plugin types apps/plugin               # writes apps/plugin/.orca/types, which its tsconfig extends
orca plugin dev watch apps/plugin --check   # load into Orca, stream logs and reloads
```

The first load asks for approval: it prints what the plugin is granted and the command to re-run with `--approve <fingerprint>`.

## Commands

| Command                               | What it does                                                      |
| ------------------------------------- | ----------------------------------------------------------------- |
| `pnpm test`                           | Tests of every workspace (`orca plugin test` for the plugin)      |
| `orca plugin test apps/plugin/src/ui` | Tests of one folder                                               |
| `pnpm typecheck`                      | TypeScript                                                        |
| `pnpm lint` / `pnpm lint:fix`         | ESLint                                                            |
| `pnpm format:check`                   | Prettier                                                          |
| `pnpm validate`                       | `orca plugin validate apps/plugin`: the manifest as Orca loads it |
| `pnpm check`                          | `orca plugin check apps/plugin`: validate, then check the editors |

- `apps/plugin/scripts/make-conflict-demo.sh [dir]` builds a throwaway repository stopped in a merge, for trying the conflicts dialog and the merge editor.
- `orca plugin shot apps/plugin --panel git` saves a PNG of the panel; `orca plugin logs local.git-trace` prints the worker's log.
- A Husky pre-commit hook runs ESLint and Prettier on staged files.

## License

Proprietary. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
