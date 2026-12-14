<p align="center">
  <img src="apps/plugin/src/assets/logo-banner.png" alt="Git Trace" width="760" />
</p>

# Git Trace

Monorepo of **Git Trace**, a fast Git panel for [Orca](https://github.com/stablyai/orca) and VS Code. What it does, how to install it, its commands and settings: [apps/plugin/README.md](apps/plugin/README.md) for Orca, [apps/vscode/README.md](apps/vscode/README.md) for VS Code.

## Layout

```text
apps/
  plugin/               the Orca plugin (orca-plugin.json, src/, tests) — shipped on its own
  vscode/               the VS Code extension: the plugin's code bundled with a VS Code host
  web/                  the website (Astro), deployed to https://git-trace.github.io
package.json            workspace scripts and shared dev tools (TypeScript, ESLint, Prettier, Husky)
pnpm-workspace.yaml
AGENTS.md               conventions for contributors and coding agents
```

Orca installs only the plugin folder, so `apps/plugin` has no dependencies and imports nothing from outside itself. `apps/vscode` imports the plugin's sources and bundles them with esbuild. Dev tools are installed once at the root.

## Requirements

- Node 20.6 or newer and pnpm 9.
- Orca 1.4.291 or newer, with its `orca` CLI on the `PATH` (the plugin).
- VS Code 1.90 or newer (the extension).
- `git`.

## Getting started

```sh
pnpm install
orca plugin types apps/plugin               # writes apps/plugin/.orca/types, which its tsconfig extends
orca plugin dev watch apps/plugin --check   # load into Orca, stream logs and reloads
```

The first load asks for approval: it prints what the plugin is granted and the command to re-run with `--approve <fingerprint>`.

The VS Code extension:

```sh
pnpm --filter git-trace build                                  # apps/vscode/dist
code --extensionDevelopmentPath="$PWD/apps/vscode" <a repository>
pnpm --filter git-trace package                                # apps/vscode/dist/git-trace.vsix
OVSX_PAT=… pnpm --filter git-trace publish:ovsx                # that .vsix to Open VSX
```

## Commands

| Command                             | What it does                                                      |
| ----------------------------------- | ----------------------------------------------------------------- |
| `pnpm test`                         | Tests of every workspace (`orca plugin test` for the plugin)      |
| `pnpm typecheck`                    | TypeScript                                                        |
| `pnpm lint` / `pnpm lint:fix`       | ESLint                                                            |
| `pnpm format:check`                 | Prettier                                                          |
| `pnpm validate`                     | `orca plugin validate apps/plugin`: the manifest as Orca loads it |
| `pnpm check`                        | `orca plugin check apps/plugin`: validate, then check the editors |
| `pnpm --filter git-trace test`      | Tests of the VS Code host (`node --test`)                         |
| `pnpm --filter git-trace typecheck` | TypeScript of the VS Code extension                               |
| `pnpm web:dev` / `pnpm web:build`   | The website: dev server / build into `apps/web/dist`              |

- `apps/plugin/scripts/make-conflict-demo.sh [dir]` builds a throwaway repository stopped in a merge, for trying the conflicts dialog and the merge editor.
- `orca plugin shot apps/plugin --panel git` saves a PNG of the panel; `orca plugin logs local.git-trace` prints the worker's log.
- A Husky pre-commit hook runs ESLint and Prettier on staged files.

## Releasing

- **Every push to `main` and every pull request** runs [CI](.github/workflows/ci.yml): ESLint, Prettier, the VS Code host's tests, the `.vsix` (downloadable from the run's page for 14 days) and the website build.
- **The website** deploys on each push to `main` that changes `apps/web` ([deploy-web.yml](.github/workflows/deploy-web.yml)).
- **A new version**: run `pnpm release 0.2.0` on a clean `main` that has everything `origin` has. It sets the version in `apps/plugin/orca-plugin.json`, `apps/vscode/package.json` and the website's footer, runs `pnpm typecheck`, `pnpm validate` and `pnpm test` (they need Orca's CLI, which CI cannot install), commits, tags `v0.2.0` and pushes. The tag starts [release.yml](.github/workflows/release.yml), which runs CI again, then:
  - **Orca**: nothing to upload. The repository has the `orca-plugin` topic, so [Orca's community catalog](https://onorca.dev/plugins/git-trace/git-trace) lists each `vX.Y.Z` tag, usually within an hour; Orca installs it as `git-trace.git-trace` and updates installed copies from it. The indexer looks for `orca-plugin.json` only at the root or one folder down, and ours is in `apps/plugin`, so `pnpm release` also adds each version to the root `orca-catalog.json`, which points it there (pinned to the release commit and its content hash). For the same reason a GitHub URL of the repository cannot install the plugin. The listing's icon, cover and screenshots are named in `orca-plugin.json` and live in `apps/plugin/images/`. `node apps/web/scripts/demo/listing-shots.mjs --demo <dir>` retakes the cover and screenshots, drawn at the size the catalog keeps, while `harness.mjs` serves the same demo folder; a release carries them to the plugin page.
  - **GitHub**: a release with generated notes, the Orca install command and `git-trace-v0.2.0.vsix`.
  - **VS Code Marketplace**: the same `.vsix`, through the Marketplace's Trusted Publishing: the `git-trace` publisher has a policy for this repository's `release.yml`, so the job's GitHub OIDC token stands in for a token and there is no secret to keep. Only that workflow can publish there; Azure DevOps no longer issues the organisation-wide tokens a local `vsce publish` needs.
  - **Open VSX**: the same `.vsix`, when the repository has the secret `OVSX_PAT` (an Open VSX token for the `git-trace` namespace, publishing only). Without it Open VSX is skipped.

## Support

Git Trace is free and open source. If it saves you time, you can support its development through [GitHub Sponsors](https://github.com/sponsors/git-trace).

## License

MIT. See [LICENSE](LICENSE).
