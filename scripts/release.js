// Releases Git Trace. `pnpm release 0.2.0` sets that version in the Orca manifest, the VS Code
// extension and the website, runs the checks CI cannot run (they need Orca's CLI), commits, lists the
// release in orca-catalog.json, tags v0.2.0 and pushes main with the tag. The tag starts
// .github/workflows/release.yml, and Orca's community catalog picks the tag up within the hour.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// Each file that carries the version, and the one line that holds it, so the rest keeps its format.
const JSON_VERSION = /^ {2}"version": "[^"]*"/m
const VERSION_LINES = [
  ['apps/plugin/orca-plugin.json', JSON_VERSION, (v) => `  "version": "${v}"`],
  ['apps/vscode/package.json', JSON_VERSION, (v) => `  "version": "${v}"`],
  [
    'apps/web/src/constants/links.constants.ts',
    /^export const PLUGIN_VERSION = '[^']*'/m,
    (v) => `export const PLUGIN_VERSION = '${v}'`,
  ],
]
const VERSION_FILES = VERSION_LINES.map(([file]) => file)
const PLUGIN_DIR = 'apps/plugin'
const CATALOG = 'orca-catalog.json'
const REPO_URL = 'https://github.com/git-trace/git-trace'

const fail = (message) => {
  console.error(`release: ${message}`)
  process.exit(1)
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const run = (command, ...args) =>
  execFileSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })

const version = process.argv[2] ?? ''
if (!/^\d+\.\d+\.\d+$/.test(version)) fail('usage: pnpm release <major.minor.patch>, e.g. 0.2.0')
const tag = `v${version}`

// Release exactly what is committed, on a main that has everything origin has.
if (git('branch', '--show-current') !== 'main') fail('switch to main first')
if (git('status', '--porcelain')) fail('commit or stash your changes first')
git('fetch', '--quiet', '--tags', 'origin', 'main')
if (git('rev-list', '--count', 'HEAD..origin/main') !== '0')
  fail('origin/main is ahead: pull first')
if (git('tag', '--list', tag)) fail(`${tag} already exists`)

for (const [file, pattern, line] of VERSION_LINES) {
  const text = readFileSync(file, 'utf8')
  if (!pattern.test(text)) fail(`no version line in ${file}`)
  writeFileSync(file, text.replace(pattern, line(version)))
}

// CI covers ESLint, Prettier, the extension and the website; these three need Orca's CLI.
run('pnpm', 'typecheck')
run('pnpm', 'validate')
run('pnpm', 'test')

if (git('status', '--porcelain', '--', ...VERSION_FILES))
  run('git', 'commit', '--quiet', '-m', `chore: release ${tag}`, '--', ...VERSION_FILES)

// The catalog's indexer looks for orca-plugin.json only at the root or one folder down, so
// orca-catalog.json points it at apps/plugin. The entry pins the commit above, and its content hash
// covers apps/plugin only, so the commit that adds it to the catalog changes nothing it vouches for.
const { result } = JSON.parse(
  execFileSync('orca', ['plugin', 'release-entry', PLUGIN_DIR, '--json'], { encoding: 'utf8' }),
)
const manifest = JSON.parse(readFileSync(`${PLUGIN_DIR}/orca-plugin.json`, 'utf8'))
const listed = existsSync(CATALOG)
  ? JSON.parse(readFileSync(CATALOG, 'utf8')).plugins[0].releases
  : []
const withoutImages = ({ images: _images, ...release }) => release
const catalog = {
  $schema:
    'https://raw.githubusercontent.com/stablyai/orca/main/docs/schemas/plugins/orca-catalog.v2.schema.json',
  catalogVersion: 2,
  name: 'Git Trace',
  owner: 'git-trace',
  plugins: [
    {
      id: `git-trace.${manifest.id}`,
      source: { kind: 'git', url: `${REPO_URL}.git`, ref: 'main', path: result.sourcePath },
      description: manifest.description,
      categories: ['panels', 'commands', 'keybindings'],
      // Newest first, at most 32; older ones stay for Orca too old for the newest. They keep the
      // commit and content hash they were listed with but drop their images: the image paths hold
      // the newest version's files now, and validate checks every listed image against the tree.
      releases: [
        result.entry,
        ...listed.filter((r) => r.version !== version).map(withoutImages),
      ].slice(0, 32),
    },
  ],
}
writeFileSync(CATALOG, `${JSON.stringify(catalog, null, 2)}\n`)
run('pnpm', 'exec', 'prettier', '--write', '--log-level', 'warn', CATALOG)
run('orca', 'plugin', 'validate', CATALOG)
run('git', 'add', CATALOG)
run('git', 'commit', '--quiet', '-m', `chore: list ${tag} in orca-catalog.json`, '--', CATALOG)
run('git', 'tag', '--annotate', tag, '--message', `Git Trace ${tag}`)
run('git', 'push', '--atomic', 'origin', 'main', tag)
console.log(`Released ${tag}: https://github.com/git-trace/git-trace/actions/workflows/release.yml`)
