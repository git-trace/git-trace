// How the panel is revealed: the key Orca knows the plugin by, and where its CLI is.
import { assert, test } from 'orca/testing'
import { orcaCli, pluginKeyFor } from './reveal-panel.ts'

const HASH = 'a'.repeat(64)

test('an installed copy is known by the folder above its content hash', () => {
  assert.equal(pluginKeyFor(`/data/plugins/acme.git-trace/${HASH}`, 'git-trace'), 'acme.git-trace')
  assert.equal(
    pluginKeyFor(`C:\\Users\\me\\plugins\\acme.git-trace\\${HASH.toUpperCase()}\\`, 'git-trace'),
    'acme.git-trace',
  )
})

test('a development folder is known as local.<id>', () => {
  assert.equal(pluginKeyFor('/home/me/orca-git-trace/apps/plugin', 'git-trace'), 'local.git-trace')
  assert.equal(pluginKeyFor('/', 'git-trace'), 'local.git-trace')
  // A hash with the wrong length, a key without a dot, or a key of another plugin do not count.
  assert.equal(pluginKeyFor(`/p/acme.git-trace/${'b'.repeat(63)}`, 'git-trace'), 'local.git-trace')
  assert.equal(pluginKeyFor(`/p/gittrace/${HASH}`, 'git-trace'), 'local.git-trace')
  assert.equal(pluginKeyFor(`/p/acme.other/${HASH}`, 'git-trace'), 'local.git-trace')
  assert.equal(pluginKeyFor(`/p/a.b.git-trace/${HASH}`, 'git-trace'), 'local.git-trace')
})

test('the CLI is searched inside the app resources, by platform', () => {
  const present = new Set(['/opt/Orca/resources/bin/orca-ide'])
  const has = (p: string): boolean => present.has(p)
  assert.equal(orcaCli('/opt/Orca/resources', 'linux', has), '/opt/Orca/resources/bin/orca-ide')
  assert.equal(
    orcaCli('/opt/Orca/resources', 'darwin', () => false),
    null,
  )
  const win = new Set(['C:\\Orca\\resources\\bin\\orca.exe'])
  assert.equal(
    orcaCli('C:\\Orca\\resources', 'win32', (p) => win.has(p)),
    'C:\\Orca\\resources\\bin\\orca.exe',
  )
})

test('without a resources folder there is no CLI to run', () => {
  assert.equal(
    orcaCli(undefined, 'linux', () => true),
    null,
  )
  assert.equal(
    orcaCli('', 'linux', () => true),
    null,
  )
})

test('the plain orca name is tried before orca-ide', () => {
  const asked: string[] = []
  orcaCli('/r', 'linux', (p) => {
    asked.push(p)
    return false
  })
  assert.deepEqual(asked, ['/r/bin/orca', '/r/bin/orca-ide'])
})
