// Finding an agent's CLI and the arguments that make it answer once.
import { assert, test } from 'orca/testing'
import { agentArgs, cliCandidates, toAiChoice } from './agent-cli.ts'

test('cliCandidates looks on the PATH first, then where installers put the CLI', () => {
  const found = cliCandidates('claude', { PATH: '/usr/bin:/bin', HOME: '/home/me' }, 'linux')
  assert.deepEqual(found.slice(0, 4), [
    '/usr/bin/claude',
    '/bin/claude',
    '/home/me/.local/bin/claude',
    '/home/me/.claude/local/claude',
  ])
  assert.ok(found.includes('/opt/homebrew/bin/claude'))
})

test('cliCandidates on Windows tries .exe and .cmd in each PATH folder', () => {
  const found = cliCandidates('codex', { PATH: 'C:\\bin;C:\\npm' }, 'win32')
  assert.deepEqual(found, [
    'C:\\bin\\codex.exe',
    'C:\\bin\\codex.cmd',
    'C:\\npm\\codex.exe',
    'C:\\npm\\codex.cmd',
  ])
})

test('agentArgs read the prompt from stdin and turn off tools, hooks and saved sessions', () => {
  const claude = agentArgs('claude', '/tmp/x')
  assert.ok(claude.includes('-p'))
  assert.equal(claude[claude.indexOf('--tools') + 1], '')
  assert.equal(claude[claude.indexOf('--settings') + 1], '/tmp/x/settings.json')
  const codex = agentArgs('codex', '/tmp/x')
  assert.equal(codex[0], 'exec')
  assert.equal(codex.at(-1), '-')
  assert.equal(codex[codex.indexOf('-o') + 1], '/tmp/x/answer.txt')
  assert.ok(codex.includes('--ignore-user-config'))
})

test('toAiChoice keeps the known choices and reads anything else as auto', () => {
  for (const choice of ['auto', 'claude', 'codex', 'off']) assert.equal(toAiChoice(choice), choice)
  assert.equal(toAiChoice('copilot'), 'auto')
  assert.equal(toAiChoice(undefined), 'auto')
})
