// What the branch picker lists: the actions, then local branches, remote branches and tags, newest
// first. Pure, so the choices and their order are tested directly.
import type { Branches, LocalBranch } from '#src/modules/branches/branches.types.ts'
import type { QuickPickItem } from '#src/core/ui/quick-pick.utils.ts'
import { relativeTime } from '../../../core/ui/format.utils.ts'

/** What a row of the picker stands for. */
export type BranchPick =
  | { kind: 'create'; name: string }
  | { kind: 'createFrom' }
  | { kind: 'detached' }
  | { kind: 'local' | 'tag'; ref: string }
  | { kind: 'remote'; ref: string; remote: string; branch: string }

/** A pick that names a ref: the only kind a "ref" picker offers. */
export type RefPick = Extract<BranchPick, { ref: string }>

/** "checkout" is what the chip opens; "ref" picks a start point (new branch from, detached checkout). */
export type PickMode = 'checkout' | 'ref'

const GROUP = { local: 'Branches', remote: 'Remote branches', tags: 'Tags' } as const
const REF_ROOT = { local: 'refs/heads/', remote: 'refs/remotes/', tag: 'refs/tags/' } as const
const CHECKED_OUT = 'Already checked out'

const newestFirst = <T extends { date: number }>(list: T[]): T[] =>
  [...list].sort((a, b) => b.date - a.date)

/** The last commit's subject and age; ref dates are in seconds. */
const lastCommit = (subject: string, date: number, now: number): string =>
  [subject, date ? relativeTime(date * 1000, now) : ''].filter(Boolean).join(' · ')

const tracking = (branch: LocalBranch): string => {
  if (branch.gone) return 'gone'
  const counts = [branch.ahead ? `↑${branch.ahead}` : '', branch.behind ? `↓${branch.behind}` : '']
  return counts.filter(Boolean).join(' ')
}

/** The full ref name of a pick, so a tag and a branch of the same name cannot be confused. */
export const fullRef = (pick: RefPick): string => REF_ROOT[pick.kind] + pick.ref

/** "Create new branch 'x'" when the query could be a new branch name, else the plain action. */
export const actionItems = (data: Branches, query: string): QuickPickItem<BranchPick>[] => {
  const name = query.trim()
  const fresh = name !== '' && !/\s/.test(name) && !data.locals.some((l) => l.name === name)
  return [
    {
      label: fresh ? `Create new branch '${name}'` : 'Create new branch…',
      value: { kind: 'create', name: fresh ? name : '' },
      icon: 'plus',
      alwaysShow: true,
    },
    {
      label: 'Create new branch from…',
      value: { kind: 'createFrom' },
      icon: 'plus',
      alwaysShow: true,
    },
    { label: 'Checkout detached…', value: { kind: 'detached' }, icon: 'head', alwaysShow: true },
  ]
}

/** Local branches, remote branches and tags, each newest first; they do not depend on the query. */
export const refItems = (
  data: Branches,
  mode: PickMode,
  now = Date.now(),
): QuickPickItem<BranchPick>[] => {
  const locals = newestFirst(data.locals).map((l): QuickPickItem<BranchPick> => {
    const here = mode === 'checkout' && l.current
    return {
      label: l.name,
      value: { kind: 'local', ref: l.name },
      group: GROUP.local,
      icon: 'branch',
      description: tracking(l),
      detail: lastCommit(l.subject, l.date, now),
      current: l.current,
      ...(here ? { disabled: true, why: CHECKED_OUT } : {}),
    }
  })
  const remotes = newestFirst(data.remotes).map((r): QuickPickItem<BranchPick> => ({
    label: r.name,
    value: { kind: 'remote', ref: r.name, remote: r.remote, branch: r.branch },
    group: GROUP.remote,
    icon: 'cloud',
    detail: lastCommit(r.subject, r.date, now),
  }))
  const tags = newestFirst(data.tags).map((t): QuickPickItem<BranchPick> => ({
    label: t.name,
    value: { kind: 'tag', ref: t.name },
    group: GROUP.tags,
    icon: 'tag',
    detail: lastCommit('', t.date, now),
  }))
  return [...locals, ...remotes, ...tags]
}

/** Every row of the picker for the typed query; the "ref" mode has no actions and nothing disabled. */
export const branchPickItems = (
  data: Branches,
  query: string,
  mode: PickMode,
  now = Date.now(),
): QuickPickItem<BranchPick>[] => [
  ...(mode === 'checkout' ? actionItems(data, query) : []),
  ...refItems(data, mode, now),
]
