// A stand-in document for tests of panel code, which run in plain Node. Every selector finds an element
// (the same one each time) that remembers what is set on it, so a test can start a view, click its
// buttons and look at what was drawn or requested. It has no layout and does not parse HTML.
import type { PluginRequests } from 'orca'

type Listener = (event: unknown) => unknown

/** Selectors that find nothing: ask() reads the form fields of a dialog that has none. */
const ABSENT = ['.c-field', '.js-check', 'input[name=choice]:checked', '.c-menu', '.is-over']

const classList = () => {
  const names = new Set<string>()
  return {
    add: (...added: string[]) => added.forEach((n) => names.add(n)),
    remove: (...gone: string[]) => gone.forEach((n) => names.delete(n)),
    contains: (name: string) => names.has(name),
    toggle: (name: string, on = !names.has(name)) => {
      if (on) names.add(name)
      else names.delete(name)
      return on
    },
  }
}

export class FakeElement {
  hidden = false
  disabled = false
  checked = false
  value = ''
  innerHTML = ''
  textContent = ''
  className = ''
  title = ''
  tagName = 'DIV'
  scrollTop = 0
  clientHeight = 260
  clientWidth = 900
  children: FakeElement[] = []
  dataset: Record<string, string> = {}
  classList = classList()
  vars: Record<string, string> = {}
  style = {
    setProperty: (name: string, value: string) => void (this.vars[name] = value),
    removeProperty: (name: string) => void delete this.vars[name],
  }
  private found = new Map<string, FakeElement>()
  private listeners = new Map<string, Listener[]>()

  querySelector(selector: string): FakeElement | null {
    if (ABSENT.includes(selector)) return null
    const known = this.found.get(selector) ?? new FakeElement()
    this.found.set(selector, known)
    return known
  }
  querySelectorAll(): FakeElement[] {
    return []
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((l) => l !== listener),
    )
  }
  /** Runs the listeners of an event; `at` is what `closest` finds from its target, by selector. */
  fire(type: string, at: Record<string, Record<string, string>> = {}, more: object = {}): void {
    const target = new FakeElement()
    target.closest = (selector) =>
      selector in at ? Object.assign(new FakeElement(), { dataset: at[selector] }) : null
    const event = { target, preventDefault: () => {}, stopPropagation: () => {}, ...more }
    for (const listener of this.listeners.get(type) ?? []) void listener(event)
  }
  closest(_selector: string): FakeElement | null {
    return null
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
  }
  contains(): boolean {
    return false
  }
  getAttribute(): null {
    return null
  }
  append(): void {}
  replaceChildren(): void {
    this.innerHTML = ''
  }
  setAttribute(): void {}
  insertAdjacentHTML(): void {}
  remove(): void {}
  focus(): void {}
  select(): void {}
  scrollIntoView(): void {}
}

export type PanelRequest = { name: keyof PluginRequests; input: Record<string, unknown> }

/**
 * Installs the document and an `orca` whose requests go to `answer`. Returns the element finder, the log
 * of requests and `emit`, which delivers an event of the worker. Each test file runs in its own process,
 * so nothing has to be taken down.
 */
export const installFakePanel = (answer: (request: PanelRequest) => unknown) => {
  const requests: PanelRequest[] = []
  const page = new FakeElement()
  const document = Object.assign(page, {
    body: new FakeElement(),
    documentElement: new FakeElement(),
    createElement: () => new FakeElement(),
    execCommand: () => false,
  })
  const request = async (name: keyof PluginRequests, input: Record<string, unknown>) => {
    requests.push({ name, input })
    return answer({ name, input })
  }
  const heard = new Map<string, Listener[]>()
  const on = (event: string, listener: Listener) => {
    heard.set(event, [...(heard.get(event) ?? []), listener])
    return { dispose: () => {} }
  }
  const emit = (event: string, payload: object): void => {
    for (const listener of heard.get(event) ?? []) void listener(payload)
  }
  // A toast waits up to 15 seconds to fade, and the board polls for as long as the panel lives; neither
  // may keep the test process alive.
  const realTimeout = globalThis.setTimeout
  const realInterval = globalThis.setInterval
  const patientTimeout = (fn: () => void, ms = 0) => {
    const timer = realTimeout(fn, ms) as unknown as { unref(): unknown }
    return ms < 1000 ? timer : timer.unref()
  }
  const patientInterval = (fn: () => void, ms: number) =>
    (realInterval(fn, ms) as unknown as { unref(): unknown }).unref()
  Object.assign(globalThis, {
    setTimeout: patientTimeout,
    setInterval: patientInterval,
    document,
    Element: FakeElement,
    MouseEvent: class {},
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0),
    addEventListener: () => {},
    removeEventListener: () => {},
    innerWidth: 900,
    innerHeight: 600,
    orca: { plugin: { request, on } },
  })
  const find = (selector: string): FakeElement => page.querySelector(selector) as FakeElement
  /** Lets every answered request and what follows from it run. */
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done, 0))
  }
  return { find, requests, settle, emit }
}
