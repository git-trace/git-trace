// Log searches against a real repository: by changed file (a path, a folder or part of a name) and by
// changed text.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { log } from './log.read.ts'

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

/** A repository with three commits: a readme, then src/app/main.ts, then a change to its text. */
const makeRepo = (): string => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-log-'))
  const commit = (file: string, text: string, message: string): void => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
    writeFileSync(path.join(repo, file), text)
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', message)
  }
  run(repo, 'init', '-q', '-b', 'main')
  run(repo, 'config', 'user.email', 'dev@example.test')
  run(repo, 'config', 'user.name', 'Dev')
  commit('README.md', 'hello\n', 'add readme')
  commit('src/app/main.ts', 'const answer = 41\n', 'add main')
  commit('src/app/main.ts', 'const answer = 42\n', 'fix the answer')
  return repo
}

const subjects = async (repo: string, query: Parameters<typeof log>[1]): Promise<string[]> =>
  (await log(repo, query)).commits.map((c) => c.subject)

test('finds the commits that changed a file by its path, its folder or part of its name', async () => {
  const repo = makeRepo()
  try {
    const touchedMain = ['fix the answer', 'add main']
    assert.deepEqual(await subjects(repo, { path: 'src/app/main.ts' }), touchedMain)
    assert.deepEqual(await subjects(repo, { path: './src/app/' }), touchedMain)
    assert.deepEqual(await subjects(repo, { path: 'MAIN' }), touchedMain)
    assert.deepEqual(await subjects(repo, { path: 'readme' }), ['add readme'])
    assert.deepEqual(await subjects(repo, { path: 'nothing-like-it' }), [])
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('finds the commits that added or removed a text, matched exactly', async () => {
  const repo = makeRepo()
  try {
    assert.deepEqual(await subjects(repo, { content: 'answer = 42' }), ['fix the answer'])
    assert.deepEqual(await subjects(repo, { content: 'answer = 41' }), [
      'fix the answer',
      'add main',
    ])
    // Literal: a dot is a dot, and text that looks like an option is only text.
    assert.deepEqual(await subjects(repo, { content: 'answer . 42' }), [])
    assert.deepEqual(await subjects(repo, { content: '--all' }), [])
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
