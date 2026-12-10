// Wires the avatar request into the worker.
import type { OrcaWorkerApi } from 'orca/worker'
import { repoOf, safe } from '../../../core/worker/handler.utils.ts'
import { createAvatarReader, emailsOf, readRemote } from './avatars.read.ts'

export const registerAvatars = (orca: OrcaWorkerApi): void => {
  const reader = createAvatarReader({
    fetch: (input, init) => fetch(input, init),
    remoteOf: readRemote,
    // On unless the person turned it off; an unreadable setting keeps the default.
    isEnabled: async () => (await orca.settings.get('authorAvatars').catch(() => true)) !== false,
  })

  orca.panels.handle(
    'avatars.get',
    safe(async (req) => ({ avatars: await reader.read(repoOf(req), emailsOf(req)) })),
  )
}
