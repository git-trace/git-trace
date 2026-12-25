// Messages between a webview (the panel or an editor tab) and the extension host. The webview side
// rebuilds Orca's `window.orca` from them; the host answers with the plugin's own handlers.

/** What a webview asks the extension host for. */
export type FrameCall =
  | { method: 'request'; name: string; input: unknown; timeoutMs?: number }
  | { method: 'storage.get'; key: string }
  | { method: 'storage.set'; key: string; value: unknown }
  | { method: 'settings.get'; key: string }
  | { method: 'document.get' }

export type FrameMessage =
  | { t: 'call'; id: number; call: FrameCall }
  /** Whether the page would lose work if its tab closed now; sent when that changes. */
  | { t: 'unsaved'; unsaved: boolean }

/** A failed call: Orca's error shape, a readable message and a stable code. */
export type HostError = { message: string; code: string }

/** `plugin`: what the worker posts (`orca.plugin.on`); `frame`: Orca's own events (`orca.on`). */
export type EventScope = 'plugin' | 'frame'

export type HostMessage =
  | { t: 'reply'; id: number; ok: true; value: unknown }
  | { t: 'reply'; id: number; ok: false; error: HostError }
  | { t: 'event'; scope: EventScope; name: string; payload: unknown }
