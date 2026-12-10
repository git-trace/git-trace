// Turns one of the plugin's pages (panel.html, merge.html, …) into a VS Code webview page: its
// stylesheet and module script become the bundled copies, the frame shim runs first, the theme
// bridge follows the page's styles, and a Content Security Policy allows only those files, data:
// pictures and inline styles. Pure, so it is tested alone.

export type WebviewPage = {
  /** dist/webview as the webview addresses it (`webview.asWebviewUri`). */
  base: string
  /** `webview.cspSource`. */
  cspSource: string
  nonce: string
  surface: 'panel' | 'editor'
  /** Put where the page names Orca. */
  hostName: string
}

const STYLESHEET = /<link href="\.\/assets\/styles\/([\w-]+)\.css" rel="stylesheet" \/>/
const MODULE_SCRIPT = /<script src="\.\/(?:[\w-]+\/)*([\w-]+)\.ts" type="module"><\/script>/

export const toWebviewHtml = (source: string, page: WebviewPage): string => {
  const { base, cspSource, nonce, surface, hostName } = page
  if (!STYLESHEET.test(source) || !MODULE_SCRIPT.test(source))
    throw new Error('The page has no stylesheet or module script to replace')
  const csp = [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join('; ')
  return source
    .replace(/<html lang="en">/, `<html lang="en" data-surface="${surface}">`)
    .replace(
      /<meta charset="UTF-8" \/>/,
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
    )
    .replace(
      STYLESHEET,
      (_, name: string) =>
        `<link href="${base}/${name}.css" rel="stylesheet" />\n    <link href="${base}/theme-bridge.css" rel="stylesheet" />`,
    )
    .replace(
      MODULE_SCRIPT,
      (_, name: string) =>
        `<script nonce="${nonce}" src="${base}/orca-frame.js"></script>\n    <script nonce="${nonce}" src="${base}/${name}.js" type="module"></script>`,
    )
    .replace(/\bin(\s+)Orca\b/g, `in$1${hostName}`)
}
