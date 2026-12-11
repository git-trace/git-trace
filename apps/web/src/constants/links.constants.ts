// Addresses outside this site and the commands the pages show.
export const REPO_URL = 'https://github.com/git-trace/git-trace'
/** GitHub's API for the same repository; its answer carries the star count. */
export const REPO_API_URL = 'https://api.github.com/repos/git-trace/git-trace'
export const ISSUES_URL = `${REPO_URL}/issues`
export const SPONSORS_URL = 'https://github.com/sponsors/git-trace'
export const ORCA_URL = 'https://github.com/stablyai/orca'
/** The plugin's page in Orca's community catalog. */
export const ORCA_PLUGIN_URL = 'https://orca.dev/plugins/git-trace/git-trace'

/** Orca's community catalog lists the plugin as <repository owner>.<manifest id>. */
export const INSTALL_COMMAND = 'orca plugin install git-trace.git-trace'
/** The VS Code extension's id (publisher.name in apps/vscode/package.json) and its two store pages. */
export const VSCODE_EXTENSION_ID = 'git-trace.git-trace'
export const VSCODE_MARKETPLACE_URL = `https://marketplace.visualstudio.com/items?itemName=${VSCODE_EXTENSION_ID}`
export const OPEN_VSX_URL = 'https://open-vsx.org/extension/git-trace/git-trace'
export const VSCODE_INSTALL_COMMAND = `code --install-extension ${VSCODE_EXTENSION_ID}`
/** Builds the VS Code extension from a clone and installs the .vsix it writes. */
export const VSCODE_BUILD_COMMANDS = [
  `git clone ${REPO_URL}.git && cd git-trace`,
  'pnpm install',
  'pnpm --filter git-trace package',
  'code --install-extension apps/vscode/dist/git-trace.vsix',
].join('\n')
export const CLONE_COMMANDS = `git clone ${REPO_URL}.git\norca plugin dev load ./git-trace/apps/plugin`

export const PLUGIN_VERSION = '0.1.3'
export const ORCA_VERSION = '1.4.291'
