// Minimal Chrome DevTools Protocol client for the demo recorder: starts headless Chrome, opens one page
// and drives it with real input events. Needs Node 22+ (global WebSocket) and an installed Chrome.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = process.env.CHROME_PATH ?? 'google-chrome'

const devtoolsUrl = (proc) =>
  new Promise((ok, fail) => {
    let buf = ''
    proc.stderr.on('data', (d) => {
      buf += d
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) ok(m[1])
    })
    proc.on('exit', (code) => fail(new Error(`Chrome exited (${code}): ${buf.slice(-400)}`)))
  })

/** A headless page of the given CSS size; `scale` is the device pixel ratio of its frames. */
export const launch = async ({ width, height, scale = 2 }) => {
  const profile = mkdtempSync(join(tmpdir(), 'git-trace-demo-'))
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--force-color-profile=srgb',
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  const port = new URL(await devtoolsUrl(proc)).port
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(
    (t) => t.type === 'page',
  )
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok) => ws.addEventListener('open', ok, { once: true }))

  let seq = 0
  const pending = new Map()
  const handlers = new Map()
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) p.fail(new Error(`${p.method}: ${msg.error.message}`))
      else p.ok(msg.result)
    } else for (const fn of handlers.get(msg.method) ?? []) fn(msg.params)
  })
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      pending.set(++seq, { ok, fail, method })
      ws.send(JSON.stringify({ id: seq, method, params }))
    })
  const on = (method, fn) => handlers.set(method, [...(handlers.get(method) ?? []), fn])

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  })

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const goto = async (url) => {
    const loaded = new Promise((ok) => on('Page.loadEventFired', ok))
    await send('Page.navigate', { url })
    await loaded
  }
  const close = async () => {
    ws.close()
    const exited = new Promise((ok) => proc.once('exit', ok))
    proc.kill()
    await exited
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { send, on, evaluate, goto, close }
}
