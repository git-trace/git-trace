// Routes the plugin's panel traffic in VS Code: calls from webviews go to the handlers the worker
// registered with `panels.handle` (or to storage, settings and the tab's stub), and the worker's
// `panels.post` events reach every open webview, as Orca does for its panels and editor tabs.
import type {
  FoundDrafts,
  FrameCall,
  FrameMessage,
  HostError,
  HostMessage,
  PlannedCommit,
} from '@/shared/bridge.types.ts'

type Surface = 'panel' | 'editor'
type Disposable = { dispose(): void }

export type RequestContext = {
  panel: { id: string; surface: Surface; contributionId: string }
  signal: AbortSignal
}
type RequestHandler = (input: unknown, context: RequestContext) => unknown

/** The part of a VS Code webview the bridge uses. */
export type FrameChannel = {
  postMessage(message: HostMessage): unknown
  onDidReceiveMessage(listener: (message: FrameMessage) => unknown): Disposable
}

/** Storage and settings, shared with the worker, and what is asked before a commit. */
export type FrameServices = {
  storageGet(key: string): unknown
  storageSet(key: string, value: unknown): PromiseLike<unknown>
  settingsGet(key: string): unknown
  beforeCommit(commit: PlannedCommit): Promise<boolean>
}

/** What an editor tab was opened on. */
type FrameDocument = {
  /** The text of the stub file. */
  text: () => string
  /** The unfinished work kept for the tab, in tabs that have any. */
  drafts?: {
    find: (stamp: string | null) => Promise<FoundDrafts>
    dropAside: () => Promise<void>
  }
}

type Frame = {
  id: string
  surface: Surface
  contributionId: string
  channel: FrameChannel
  /** Editor tabs only. */
  document?: FrameDocument
  /** Aborts when the page is gone, with its webview or for another load: nobody hears the answers it was waiting for. */
  closed: AbortController
}

/** Who sends a request; the extension host itself has no webview that closes. */
type Asker = Pick<Frame, 'id' | 'surface' | 'contributionId'> & Partial<Pick<Frame, 'closed'>>

/** Orca's defaults: a minute unless the panel asks for more, never past two. */
const DEFAULT_TIMEOUT_MS = 60_000
const MAX_TIMEOUT_MS = 120_000

const codedError = (message: string, code: string): Error =>
  Object.assign(new Error(message), { code })

const toHostError = (err: unknown): HostError => ({
  message: String((err as Error)?.message ?? err),
  code: String((err as { code?: unknown })?.code ?? 'action_failed'),
})

export const createPanelBridge = (services: FrameServices) => {
  const handlers = new Map<string, RequestHandler>()
  const frames = new Map<string, Frame>()
  const postListeners = new Set<(name: string, payload: unknown) => void>()
  let opened = 0

  const handle = (name: string, handler: RequestHandler): Disposable => {
    handlers.set(name, handler)
    return { dispose: () => void (handlers.get(name) === handler && handlers.delete(name)) }
  }

  const send = (message: HostMessage, only?: string): void => {
    for (const frame of frames.values())
      if (!only || frame.id === only) void frame.channel.postMessage(message)
  }

  /** A worker post; `only` names one frame, as Orca's `{ panel }` option does. */
  const post = (name: string, payload: unknown, only?: string): void => {
    send({ t: 'event', scope: 'plugin', name, payload: payload ?? null }, only)
    for (const listener of postListeners) listener(name, payload)
  }

  /** Lets the extension host hear the worker's posts too (inline blame listens for repo.changed). */
  const onPost = (listener: (name: string, payload: unknown) => void): Disposable => {
    postListeners.add(listener)
    return { dispose: () => void postListeners.delete(listener) }
  }

  /** An event of the host itself (`workspace.changed`). */
  const postFrame = (name: string, payload: unknown): void =>
    send({ t: 'event', scope: 'frame', name, payload: payload ?? null })

  const runRequest = async (frame: Asker, name: string, input: unknown, timeoutMs?: number) => {
    const handler = handlers.get(name)
    if (!handler) throw codedError(`Git Trace has no request named ${name}`, 'not_found')
    const controller = new AbortController()
    const limit = Math.min(timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(codedError('The request took too long', 'timeout'))
      }, limit)
    })
    const signal = AbortSignal.any(
      [controller.signal, frame.closed?.signal].filter((s) => s !== undefined),
    )
    const panel = { id: frame.id, surface: frame.surface, contributionId: frame.contributionId }
    try {
      const work = Promise.resolve(handler(input ?? undefined, { panel, signal }))
      return await Promise.race([work, timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  /** A request of the extension host itself. */
  const request = (name: string, input: unknown): Promise<unknown> =>
    runRequest({ id: 'host', surface: 'editor', contributionId: 'host' }, name, input)

  const answer = async (frame: Frame, call: FrameCall): Promise<unknown> => {
    switch (call.method) {
      case 'request':
        return runRequest(frame, call.name, call.input, call.timeoutMs)
      case 'storage.get':
        return services.storageGet(call.key)
      case 'storage.set':
        await services.storageSet(call.key, call.value)
        return null
      case 'settings.get':
        return services.settingsGet(call.key)
      case 'document.get':
        if (!frame.document) return null
        return {
          version: 1,
          readOnly: true,
          content: { kind: 'text', text: frame.document.text() },
        }
      case 'draft.find':
        return frame.document?.drafts?.find(call.stamp)
      case 'draft.dropAside':
        return frame.document?.drafts?.dropAside()
      // Not a request: those end after two minutes, and a person may take longer to answer.
      case 'commit.before':
        return services.beforeCommit(call.commit)
    }
  }

  /** Connects one webview; its calls are answered until the returned handle is disposed. */
  const attach = (
    channel: FrameChannel,
    surface: Surface,
    contributionId: string,
    document?: FrameDocument,
  ): Disposable & { id: string } => {
    const frame: Frame = {
      id: `${surface}-${++opened}`,
      surface,
      contributionId,
      channel,
      document,
      closed: new AbortController(),
    }
    frames.set(frame.id, frame)
    const listening = channel.onDidReceiveMessage(async (message) => {
      if (message?.t === 'loaded') {
        frame.closed.abort()
        frame.closed = new AbortController()
      }
      if (message?.t !== 'call') return
      try {
        const value = await answer(frame, message.call)
        void channel.postMessage({ t: 'reply', id: message.id, ok: true, value: value ?? null })
      } catch (err) {
        void channel.postMessage({ t: 'reply', id: message.id, ok: false, error: toHostError(err) })
      }
    })
    return {
      id: frame.id,
      dispose: () => {
        listening.dispose()
        frames.delete(frame.id)
        frame.closed.abort()
      },
    }
  }

  return { handle, post, postFrame, onPost, request, attach }
}

export type PanelBridge = ReturnType<typeof createPanelBridge>
