// Messages between a webview (the panel or an editor tab) and the extension host. The webview side
// rebuilds Orca's `window.orca` from them; the host answers with the plugin's own handlers.

/** A commit about to be made: of every tracked change (`all`), or of what is staged. */
export type PlannedCommit = { repo: string; all: boolean }

/** What a webview asks the extension host for. */
export type FrameCall =
  | { method: 'request'; name: string; input: unknown; timeoutMs?: number }
  | { method: 'storage.get'; key: string }
  | { method: 'storage.set'; key: string; value: unknown }
  | { method: 'settings.get'; key: string }
  | { method: 'document.get' }
  | { method: 'draft.find'; stamp: string | null }
  | { method: 'draft.dropAside' }
  | { method: 'commit.before'; commit: PlannedCommit }

export type FrameMessage =
  /** A page has started; any page the webview had before is gone, with what it waited for. */
  | { t: 'loaded' }
  | { t: 'call'; id: number; call: FrameCall }
  /** The page's unfinished work as JSON, null when there is none; sent when it changes. */
  | { t: 'draft'; draft: string | null }

/** Drafts of a merge tab's file, as JSON: that of the conflict on screen, and the newest other one. */
export type FoundDrafts = { own: string | null; aside: string | null }

/** A failed call: Orca's error shape, a readable message and a stable code. */
export type HostError = { message: string; code: string }

/** `plugin`: what the worker posts (`orca.plugin.on`); `frame`: Orca's own events (`orca.on`). */
export type EventScope = 'plugin' | 'frame'

export type HostMessage =
  | { t: 'reply'; id: number; ok: true; value: unknown }
  | { t: 'reply'; id: number; ok: false; error: HostError }
  | { t: 'event'; scope: EventScope; name: string; payload: unknown }
