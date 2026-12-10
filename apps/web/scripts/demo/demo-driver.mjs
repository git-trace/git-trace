// Drives the stage page (harness.mjs) with real input: finds elements inside the panel and editor
// frames, moves a drawn pointer to them and clicks, types and presses keys like a person would.
// Without `pointer`, nothing is drawn (for screenshots).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const KEYS = { Enter: 13, Escape: 27, F7: 118, k: 75 }

export const createDriver = async (page, { pointer = true, start = { x: 1180, y: 520 } } = {}) => {
  if (pointer)
    await page.evaluate(`(() => {
      const c = document.createElement('div')
      c.id = '__cursor'
      c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 8.5-6.2 1.3 3.6 7-2.6 1.3-3.6-7L3 17z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg><i></i>'
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(${start.x}px,${start.y}px)'
      const s = document.createElement('style')
      s.textContent = '#__cursor i{position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;background:rgba(90,155,252,.45);transform:scale(0);opacity:0}#__cursor i.on{animation:__tap .45s ease-out}@keyframes __tap{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}'
      document.head.append(s)
      document.body.append(c)
    })()`)

  const frameDoc = (which) => `document.getElementById(${JSON.stringify(which)}).contentDocument`
  let pos = start

  /** Page coordinates of an element in a frame matching the selector (and text). */
  const locate = async (which, sel, text, timeout = 15000) => {
    const started = Date.now()
    for (;;) {
      const box = await page.evaluate(`(() => {
        const f = document.getElementById(${JSON.stringify(which)})
        const d = f.contentDocument
        if (!d) return null
        const els = [...d.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length)
        // With text, the innermost match: an ancestor contains the same text and comes first.
        const el = ${text ? `els.filter((e) => e.textContent.includes(${JSON.stringify(text)})).sort((a, b) => a.textContent.length - b.textContent.length)[0]` : 'els[0]'}
        if (!el) return null
        el.scrollIntoView({ block: 'nearest' })
        const r = el.getBoundingClientRect(), o = f.getBoundingClientRect()
        return { x: o.left + r.left + Math.min(r.width / 2, 60), y: o.top + r.top + r.height / 2 }
      })()`)
      if (box) return box
      if (Date.now() - started > timeout)
        throw new Error(`not found in ${which}: ${sel} ${text ?? ''}`)
      await sleep(150)
    }
  }

  const moveTo = async ({ x, y }, ms = 650) => {
    const from = pos
    const steps = pointer ? Math.max(8, Math.round(ms / 16)) : 1
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps)
      const p = { x: from.x + (x - from.x) * t, y: from.y + (y - from.y) * t }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
      if (pointer) {
        await page.evaluate(
          `document.getElementById('__cursor').style.transform = 'translate(${p.x}px,${p.y}px)'`,
        )
        await sleep(16)
      }
    }
    pos = { x, y }
  }

  const click = async (which, sel, text, opts = {}) => {
    await moveTo(await locate(which, sel, text), opts.ms)
    if (pointer) {
      await sleep(120)
      await page.evaluate(
        `(() => { const i = document.querySelector('#__cursor i'); i.classList.remove('on'); void i.offsetWidth; i.classList.add('on') })()`,
      )
    }
    const at = { x: pos.x, y: pos.y, button: 'left', clickCount: 1 }
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
  }

  const type = async (text, delay = 45) => {
    for (const ch of text) {
      await page.send('Input.insertText', { text: ch })
      await sleep(delay)
    }
  }

  const key = async (k, modifiers = 0) => {
    const base = {
      key: k,
      code: k.length === 1 ? `Key${k.toUpperCase()}` : k,
      windowsVirtualKeyCode: KEYS[k],
      modifiers,
    }
    await page.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...base,
      ...(k === 'Enter' ? { text: '\r' } : {}),
    })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }

  const wheel = async (deltaY, times = 6) => {
    for (let i = 0; i < times; i++) {
      await page.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: pos.x,
        y: pos.y,
        deltaX: 0,
        deltaY,
      })
      await sleep(60)
    }
  }

  const has = (which, sel, text) =>
    page.evaluate(
      `[...(${frameDoc(which)}?.querySelectorAll(${JSON.stringify(sel)}) ?? [])].some((e) => e.getClientRects().length && e.textContent.includes(${JSON.stringify(text ?? '')}))`,
    )

  const waitFor = async (which, sel, text, timeout = 20000) => {
    const started = Date.now()
    while (!(await has(which, sel, text))) {
      if (Date.now() - started > timeout)
        throw new Error(`timed out waiting for ${which} ${sel} ${text ?? ''}`)
      await sleep(150)
    }
  }

  /** Opens one of the plugin's editor tabs in the stage, as Orca does for a stub file. */
  const openTab = (kind, stub) =>
    page.evaluate(
      `window.postMessage({ open: ${JSON.stringify(kind)}, stub: ${JSON.stringify({ v: 1, ...stub })} }, '*')`,
    )

  return { click, type, key, wheel, moveTo, locate, waitFor, has, sleep, frameDoc, openTab, page }
}
