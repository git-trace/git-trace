// The push dialog and the push after it are about the same place: both come from the worker's plan.
import { assert, test } from 'orca/testing'
import type { Branches, LocalBranch, PushPlan } from '#src/modules/branches/branches.types.ts'
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { state } from '../../../shell/panel.store.ts'
import { push } from './branch-ops.service.ts'

let plan: PushPlan
const { find, requests, settle } = installFakePanel(({ name }) =>
  name === 'git.pushPlan' ? plan : name === 'git.stashes' ? [] : { output: '' },
)

const main = {
  name: 'main',
  sha: 'f'.repeat(40),
  upstream: 'origin/main',
  ahead: 1,
  behind: 0,
} as LocalBranch

const start = (next: PushPlan, remote?: string): Promise<void> => {
  plan = next
  requests.length = 0
  const head = { branch: 'main', sha: main.sha }
  const branches: Branches = {
    head,
    locals: [main],
    remotes: [],
    tags: [],
    remotesList: ['origin'],
  }
  Object.assign(state, { repo: '/work/app', branches, acting: false })
  return push(undefined, remote)
}
const dialog = (): string => find('.p-modal').innerHTML
const confirm = async (): Promise<void> => {
  ;(find('.p-modal').querySelector('form') as ReturnType<typeof find>).fire('submit')
  await settle()
}
const sent = (name: string) => requests.filter((r) => r.name === name).map((r) => r.input)

const stamp = 'as announced'

test('the dialog asks the worker where the push goes, also when the upstream has the same name', async () => {
  void start({ stamp, question: null, target: 'fork/main', isNew: false, setsUpstream: false })
  await settle()
  assert.deepEqual(sent('git.pushPlan'), [{ repo: '/work/app', branch: 'main' }])
  assert.match(dialog(), /To fork\/main; the upstream stays origin\/main/)
  await confirm()
  assert.deepEqual(sent('git.action'), [
    { repo: '/work/app', op: 'push', branch: 'main', force: false, stamp },
  ])
})

test('Push to… plans the push to the remote that was picked', async () => {
  void start(
    { stamp, question: null, target: 'fork/main', isNew: true, setsUpstream: false },
    'fork',
  )
  await settle()
  assert.deepEqual(sent('git.pushPlan'), [{ repo: '/work/app', branch: 'main', remote: 'fork' }])
  assert.match(dialog(), /To fork\/main \(new\)/)
  await confirm()
  assert.equal(sent('git.action')[0].remote, 'fork')
  assert.equal(sent('git.action')[0].stamp, stamp)
})
