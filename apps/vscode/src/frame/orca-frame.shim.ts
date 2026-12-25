// Runs in every Git Trace webview before the plugin's script: rebuilds Orca's `window.orca` frame
// API (requests, events, storage, settings, the tab's document) on VS Code's message channel, and
// keeps the `light`/`dark` class Orca puts on <html> in step with VS Code's theme.
import type {
  EventScope,
  FoundDrafts,
  FrameCall,
  FrameMessage,
  HostError,
  HostMessage,
  PlannedCommit,
} from '@/shared/bridge.types.ts'
import { watchDraft } from './draft-watch.ts'

type Handler = (payload: unknown) => unknown

declare const acquireVsCodeApi: () => { postMessage(message: FrameMessage): void }

const channel = acquireVsCodeApi()
channel.postMessage({ t: 'loaded' })
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
const listeners: Record<EventScope, Map<string, Set<Handler>>> = {
  plugin: new Map(),
  frame: new Map(),
}
/** Starts anywhere: a page loaded again may still get an answer meant for the one before it. */
let lastId = Math.floor(Math.random() * 2 ** 40)

const draftWatch = watchDraft(window, (draft) => channel.postMessage({ t: 'draft', draft }))

const call = (request: FrameCall): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const id = ++lastId
    waiting.set(id, { resolve, reject })
    channel.postMessage({ t: 'call', id, call: request })
  })

const toError = ({ message, code }: HostError): Error => Object.assign(new Error(message), { code })

const listen = (scope: EventScope, name: string, handler: Handler) => {
  const set = listeners[scope].get(name) ?? new Set<Handler>()
  listeners[scope].set(name, set)
  set.add(handler)
  return { dispose: () => void set.delete(handler) }
}

const emit = (scope: EventScope, name: string, payload: unknown): void => {
  for (const handler of listeners[scope].get(name) ?? []) {
    try {
      void handler(payload)
    } catch (err) {
      console.error(err)
    }
  }
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (data?.t === 'event') return emit(data.scope, data.name, data.payload)
  if (data?.t !== 'reply') return
  const pending = waiting.get(data.id)
  if (!pending) return
  waiting.delete(data.id)
  // An applied merge leaves no draft; the page knows once it has handled the reply.
  draftWatch.check()
  if (data.ok) pending.resolve(data.value)
  else pending.reject(toError(data.error))
})

/** VS Code marks the theme on <body>; Orca's styles read `light`/`dark` on <html>. */
const followTheme = (): void => {
  const body = document.body.classList
  const light = body.contains('vscode-light') || body.contains('vscode-high-contrast-light')
  const root = document.documentElement.classList
  if (root.contains(light ? 'light' : 'dark')) return
  root.toggle('light', light)
  root.toggle('dark', !light)
  emit('frame', 'theme', { colorScheme: light ? 'light' : 'dark' })
}
followTheme()
new MutationObserver(followTheme).observe(document.body, {
  attributes: true,
  attributeFilter: ['class'],
})

const isEditor = document.documentElement.dataset.surface === 'editor'

const editorDocument = {
  get: () => call({ method: 'document.get' }),
  onDidChange: (handler: Handler) => {
    void call({ method: 'document.get' }).then(handler)
    return listen('frame', 'editor.document', handler)
  },
}

/** What the merge tab asks of a host that can keep its unfinished work. */
const mergeDraft = {
  find: async (stamp: string | null) => {
    // The host must know what is on screen before it puts another draft in its place.
    draftWatch.compare()
    const { own, aside } = (await call({ method: 'draft.find', stamp })) as FoundDrafts
    draftWatch.known(own)
    return { own: JSON.parse(own ?? 'null'), aside: JSON.parse(aside ?? 'null') }
  },
  dropAside: () => call({ method: 'draft.dropAside' }),
  keep: draftWatch.keep,
  onSaved: (listener: () => void) => void listen('frame', 'draft.saved', listener),
}

Object.assign(window, {
  orca: {
    api: { major: 1, minor: 8 },
    locale: navigator.language,
    host: {
      call: (method: string) =>
        Promise.reject(
          toError({ message: `${method} is not available here`, code: 'not_supported' }),
        ),
    },
    on: (event: string, handler: Handler) => listen('frame', event, handler),
    plugin: {
      request: (name: string, input?: unknown, options?: { timeoutMs?: number }) =>
        call({ method: 'request', name, input: input ?? null, timeoutMs: options?.timeoutMs }),
      on: (event: string, handler: Handler) => listen('plugin', event, handler),
    },
    storage: {
      get: (key: string) => call({ method: 'storage.get', key }),
      set: (key: string, value: unknown) => call({ method: 'storage.set', key, value }),
    },
    settings: { get: (key: string) => call({ method: 'settings.get', key }) },
    document: isEditor ? editorDocument : undefined,
    mergeDraft: isEditor ? mergeDraft : undefined,
    beforeCommit: (commit: PlannedCommit) => call({ method: 'commit.before', commit }),
  },
})
