// Serves Git Trace's real panel and editor pages outside Orca, so the website's demo video and
// screenshots show the plugin's own code running on real git output. TypeScript is stripped on the
// fly, a stand-in `orca` global sends every request to the development plugin's worker through
// `orca plugin dev request`, and the repository context lists only the demo repository, so nothing
// else from this machine's Orca appears. Requests that would open tabs or windows in Orca are refused.
//
//   node harness.mjs --demo <dir made by make-demo-repo.sh> [--port 4400]
import { execFile } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const PLUGIN = resolve(HERE, '../../../plugin')
const SRC = join(PLUGIN, 'src')

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const DEMO = resolve(arg('demo', ''))
const PORT = Number(arg('port', 4400))

// Orca's neutral themes, as its panels receive them in --orca-* variables.
const THEMES = {
  dark: {
    background: '#0a0a0a',
    foreground: '#fafafa',
    popover: '#171717',
    'popover-foreground': '#fafafa',
    primary: '#e5e5e5',
    'primary-foreground': '#171717',
    secondary: '#262626',
    'secondary-foreground': '#fafafa',
    muted: '#262626',
    'muted-foreground': '#a1a1a1',
    accent: '#262626',
    'accent-foreground': '#fafafa',
    destructive: '#ff6467',
    border: 'rgba(255,255,255,0.1)',
    input: 'rgba(255,255,255,0.15)',
    ring: '#737373',
  },
  light: {
    background: '#ffffff',
    foreground: '#0a0a0a',
    popover: '#ffffff',
    'popover-foreground': '#0a0a0a',
    primary: '#171717',
    'primary-foreground': '#fafafa',
    secondary: '#f5f5f5',
    'secondary-foreground': '#171717',
    muted: '#f5f5f5',
    'muted-foreground': '#737373',
    accent: '#f5f5f5',
    'accent-foreground': '#171717',
    destructive: '#e7000b',
    border: '#e5e5e5',
    input: '#e5e5e5',
    ring: '#a1a1a1',
  },
}

const BLOCKED = new Set(['workspace.focus', 'ui.show'])
// Requests that open an editor tab in Orca: the stage page opens the plugin's editor page instead.
const TABS = { 'diff.open': 'diff', 'blame.open': 'blame', 'merge.open': 'merge' }

const run = (cmd, args) =>
  new Promise((ok, fail) =>
    execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? fail(Object.assign(err, { stdout, stderr })) : ok(stdout),
    ),
  )

/** The demo repository and its worktrees, shaped like the workspaces Orca reports. */
const demoContext = async () => {
  const names = (await readdir(DEMO)).filter((n) => n.startsWith('git-trace')).sort()
  const root = join(DEMO, 'git-trace')
  const workspaces = await Promise.all(
    names.map(async (name) => {
      const path = join(DEMO, name)
      const branch = (await run('git', ['-C', path, 'branch', '--show-current'])).trim() || null
      return {
        id: `demo:${name}`,
        kind: 'worktree',
        name,
        path,
        branch,
        git: true,
        project: 'git-trace',
        root,
        main: path === root,
      }
    }),
  )
  return { workspaces, focused: 'demo:git-trace', candidates: [], hasContext: true }
}

const workerRequest = async (name, data) => {
  if (name === 'repo.context') return demoContext()
  if (BLOCKED.has(name)) return { opened: false }
  const args = ['plugin', 'dev', 'request', PLUGIN, name, '--json', '--timeout-ms', '120000']
  if (data !== undefined) args.push('--data', JSON.stringify(data))
  try {
    return JSON.parse(await run('orca', args)).result.result
  } catch (err) {
    const body = (() => {
      try {
        return JSON.parse(err.stdout).error
      } catch {
        return null
      }
    })()
    throw Object.assign(new Error(body?.message ?? String(err.message)), {
      code: body?.requestCode ?? '',
    })
  }
}

/** The stand-in for Orca's `orca` global, as a classic script that runs before the page's modules. */
const shim = (q) => {
  const theme = THEMES[q.get('theme')] ? q.get('theme') : 'dark'
  const vars = Object.entries(THEMES[theme])
    .map(([k, v]) => `--orca-${k}:${v}`)
    .join(';')
  const settings = { logPageSize: 500, diffOpen: q.get('diffOpen') ?? 'panel', authorAvatars: true }
  const doc = q.get('stub')
  return `
document.documentElement.classList.add(${JSON.stringify(theme)})
document.documentElement.style.cssText = ${JSON.stringify(`${vars};--orca-font-sans:'Inter Variable',Inter,system-ui,sans-serif;--orca-font-mono:'DejaVu Sans Mono',ui-monospace,monospace;color-scheme:${theme}`)}
;(() => {
  const listeners = {}
  const store = {}
  const settings = ${JSON.stringify(settings)}
  const on = (name, fn) => ((listeners[name] ??= []).push(fn), () => {})
  // Orca's worker posts repo.changed to every open panel and editor after each git write.
  addEventListener('message', (e) => e.data?.event && (listeners[e.data.event] ?? []).forEach((fn) => fn(e.data.payload)))
  const broadcast = (event, payload) =>
    [window.top, ...Array.from(window.top.frames)].forEach((w) => w.postMessage({ event, payload }, '*'))
  window.orca = {
    plugin: {
      on,
      request: async (name, data) => {
        const tabs = ${JSON.stringify(TABS)}
        if (tabs[name]) {
          const { tag: _tag, ...stub } = data
          window.top.postMessage({ open: tabs[name], stub: { v: 1, ...stub } }, '*')
          return { opened: true }
        }
        try {
          const res = await fetch('/__rpc', { method: 'POST', body: JSON.stringify({ name, data }) })
          const body = await res.json()
          if (!res.ok) throw Object.assign(new Error(body.message), { code: body.code })
          return body.result
        } finally {
          if (name === 'git.action') broadcast('repo.changed', { repo: data.repo, reason: data.op, from: null })
        }
      },
    },
    on,
    settings: { get: async (key) => settings[key] },
    storage: { get: async (key) => store[key] ?? null, set: async (key, value) => { store[key] = value } },
    document: ${doc ? `{ get: async () => ({ content: { kind: 'text', text: ${JSON.stringify(doc)} } }) }` : 'undefined'},
  }
})()`
}

/** Orca's layout reduced to its two parts: an editor area on the left, the panel in the right sidebar. */
const stage = (q) => {
  const theme = THEMES[q.get('theme')] ? q.get('theme') : 'dark'
  const t = THEMES[theme]
  const panelW = Number(q.get('panel') ?? 420)
  return `<!doctype html><html><head><meta charset="utf-8"><title>Git Trace</title><style>
html,body{margin:0;height:100%;background:${t.background}}
body{display:flex}
iframe{border:0;height:100%;display:block;background:${t.background}}
#editor{flex:1;min-width:0}
#panel{width:${panelW}px;border-left:1px solid ${t.border}}
</style></head><body><iframe id="editor" title="Editor"></iframe><iframe id="panel" title="Git Trace" src="/panel.html?theme=${theme}&diffOpen=tab"></iframe>
<script>
addEventListener('message', (e) => {
  if (!e.data?.open) return
  const stub = encodeURIComponent(JSON.stringify(e.data.stub))
  document.getElementById('editor').src = '/' + e.data.open + '.html?theme=${theme}&stub=' + stub
})
</script></body></html>`
}

const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.js': 'text/javascript',
}

const serveFile = async (path, q) => {
  const file = normalize(join(SRC, path))
  if (!file.startsWith(SRC)) return { status: 403, body: 'outside the plugin' }
  const ext = extname(file)
  if (ext === '.ts') {
    const code = stripTypeScriptTypes(await readFile(file, 'utf8'), { mode: 'strip' })
    return { type: 'text/javascript', body: code }
  }
  if (ext === '.html') {
    const html = (await readFile(file, 'utf8')).replace(
      '<head>',
      `<head><script src="/__orca.js?${q}"></script>`,
    )
    return { type: 'text/html', body: html }
  }
  return { type: TYPES[ext] ?? 'application/octet-stream', body: await readFile(file) }
}

const readBody = (req) =>
  new Promise((ok) => {
    let data = ''
    req.on('data', (c) => (data += c))
    req.on('end', () => ok(data))
  })

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (url.pathname === '/__rpc') {
      const { name, data } = JSON.parse(await readBody(req))
      try {
        const result = await workerRequest(name, data)
        res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ result: result ?? null }))
      } catch (err) {
        res
          .writeHead(500, { 'content-type': 'application/json' })
          .end(JSON.stringify({ message: err.message, code: err.code }))
      }
      return
    }
    if (url.pathname === '/__stage.html') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(stage(url.searchParams))
      return
    }
    if (url.pathname === '/__orca.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(shim(url.searchParams))
      return
    }
    const out = await serveFile(
      url.pathname === '/' ? '/panel.html' : url.pathname,
      url.searchParams,
    )
    res.writeHead(out.status ?? 200, { 'content-type': out.type ?? 'text/plain' }).end(out.body)
  } catch (err) {
    res.writeHead(404).end(String(err.message))
  }
}).listen(PORT, '127.0.0.1', () =>
  console.log(`harness on http://127.0.0.1:${PORT}/ (demo: ${DEMO})`),
)
