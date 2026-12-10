// How Orca's status bar fields look on a VS Code status bar item. Pure, so it is tested alone.

export type BarFields = {
  text?: string
  icon?: string
  tone?: string
  tooltip?: string
  visible?: boolean
}

/** The item as orca-plugin.json declares it, before the worker first paints it. */
export const INITIAL_BAR: BarFields = {
  text: 'Git',
  icon: 'branch',
  tooltip: 'Git Trace: click to fetch',
}

/** Orca icon names the plugin uses, as VS Code codicons. */
const CODICONS: Record<string, string> = {
  branch: 'git-branch',
  refresh: 'sync',
  warning: 'warning',
  error: 'error',
  check: 'check',
  cloud: 'cloud',
  download: 'cloud-download',
  upload: 'cloud-upload',
}

/** The label: a codicon when the icon has one, then the text. */
export const barText = ({ icon, text = '' }: BarFields): string => {
  const codicon = icon ? CODICONS[icon] : undefined
  return codicon ? `$(${codicon}) ${text}`.trimEnd() : text
}

/** VS Code colours only warning and error items; other tones keep the bar's colour. */
export const barBackground = (tone: string | undefined): string | null =>
  tone === 'warning'
    ? 'statusBarItem.warningBackground'
    : tone === 'danger'
      ? 'statusBarItem.errorBackground'
      : null
