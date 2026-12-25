// Inline blame finds a file's repository by asking git, not by comparing path texts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import type * as vscode from 'vscode'
import { loadOnVscode } from '../host-bundle.testkit.ts'
import type * as blameSourceFile from './blame-source.ts'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'git-trace-blame-')))
after(() => rmSync(root, { recursive: true, force: true }))

test('a file opened through a symbolic link to the repository has its blame', async () => {
  const [repo, link] = [path.join(root, 'real'), path.join(root, 'link')]
  mkdirSync(path.join(repo, 'src'), { recursive: true })
  writeFileSync(path.join(repo, 'src', 'f.txt'), 'one\n')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo })
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'init')
  symlinkSync(repo, link)

  const { createBlameSource } = await loadOnVscode<typeof blameSourceFile>(
    'blame/blame-source.ts',
    {},
  )
  const fsPath = path.join(link, 'src', 'f.txt')
  const uri = { fsPath, toString: () => fsPath }
  const doc = { uri, version: 1, isDirty: false } as unknown as vscode.TextDocument
  const found = await createBlameSource().get(doc)
  assert.equal(found?.repo, repo)
  assert.equal(found?.path, 'src/f.txt')
})
