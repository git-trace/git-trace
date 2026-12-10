// Releases Git Trace. `pnpm release 0.2.0` sets that version in the Orca manifest and the VS Code
// extension, runs the checks CI cannot run (they need Orca's CLI), commits the two manifests, tags
// v0.2.0 and pushes main with the tag. The tag starts .github/workflows/release.yml.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const MANIFESTS = ['apps/plugin/orca-plugin.json', 'apps/vscode/package.json']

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

// Only the top-level "version" field changes, so each file keeps its formatting.
for (const file of MANIFESTS) {
  const next = readFileSync(file, 'utf8').replace(
    /^ {2}"version": "[^"]*"/m,
    `  "version": "${version}"`,
  )
  if (!next.includes(`  "version": "${version}"`)) fail(`no version field in ${file}`)
  writeFileSync(file, next)
}

// CI covers ESLint, Prettier, the extension and the website; these three need Orca's CLI.
run('pnpm', 'typecheck')
run('pnpm', 'validate')
run('pnpm', 'test')

if (git('status', '--porcelain', '--', ...MANIFESTS))
  run('git', 'commit', '--quiet', '-m', `chore: release ${tag}`, '--', ...MANIFESTS)
run('git', 'tag', '--annotate', tag, '--message', `Git Trace ${tag}`)
run('git', 'push', '--atomic', 'origin', 'main', tag)
console.log(`Released ${tag}: https://github.com/git-trace/git-trace/actions/workflows/release.yml`)
