// Wording of the stash dialogs, toasts and empty state.

export const STASH_TEXT = {
  pushHeading: 'Stash changes',
  pushBody:
    'Staged, unstaged and unversioned changes are set aside and the working tree is cleaned.',
  pushHint: 'Message (optional)',
  pushConfirm: 'Stash',
  pushDone: 'Changes stashed',
  dropHeading: (ref: string): string => `Drop ${ref}?`,
  dropBody: (message: string): string => `"${message}" will be deleted.`,
  dropConfirm: 'Drop',
  dropDone: (ref: string): string => `Dropped ${ref}`,
  branchHeading: 'New branch from stash',
  branchBody: (ref: string): string =>
    `Creates a branch at the commit ${ref} was made on, checks it out and applies the stash there.`,
  branchHint: 'Branch name',
  branchConfirm: 'Create',
  branchDone: (name: string, ref: string): string => `Created ${name} from ${ref}`,
  applyDone: (ref: string): string => `Applied ${ref}`,
  popDone: (ref: string): string => `Popped ${ref}`,
  emptyList: 'No stashes. Stash changes to set them aside and get back to a clean tree.',
} as const
