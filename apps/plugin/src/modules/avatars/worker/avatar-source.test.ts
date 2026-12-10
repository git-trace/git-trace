// Source rules: noreply addresses, remote URL forms, the Gravatar address, GitLab's and GitHub's answers.
import { assert, test } from 'orca/testing'
import {
  githubNoreplyUrl,
  gitlabApiUrl,
  gravatarUrl,
  isPlausibleEmail,
  normalizeEmail,
  parseRemote,
  planSources,
  readGithubAnswer,
  readGitlabAnswer,
} from './avatar-source.ts'

test('addresses are trimmed and lower-cased, and only address-shaped text is plausible', () => {
  assert.equal(normalizeEmail('  Ada@Example.COM '), 'ada@example.com')
  assert.ok(isPlausibleEmail('ada@example.com'))
  for (const bad of [
    '',
    'ada',
    '@example.com',
    'ada@',
    'a b@example.com',
    `${'a'.repeat(250)}@x.io`,
  ]) {
    assert.equal(isPlausibleEmail(bad), false, bad)
  }
})

test('a noreply address with an id names the account by its number', () => {
  assert.equal(
    githubNoreplyUrl('12345+octo-cat@users.noreply.github.com', 64),
    'https://avatars.githubusercontent.com/u/12345?s=64&v=4',
  )
  // The id is enough: an app's login holds brackets and is never used.
  assert.equal(
    githubNoreplyUrl('4+some-app[bot]@users.noreply.github.com', 64),
    'https://avatars.githubusercontent.com/u/4?s=64&v=4',
  )
})

test('a noreply address without an id uses the login', () => {
  assert.equal(
    githubNoreplyUrl('octo-cat@users.noreply.github.com', 64),
    'https://github.com/octo-cat.png?size=64',
  )
  assert.equal(githubNoreplyUrl('octo@example.com', 64), null)
  assert.equal(githubNoreplyUrl('x@evil.users.noreply.github.com.example.org', 64), null)
})

test('gravatar uses the SHA-256 of the address and asks for 404 when there is none', () => {
  assert.equal(
    gravatarUrl('test@example.com', 64),
    'https://www.gravatar.com/avatar/973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b?s=64&d=404',
  )
})

test('remote URL forms all give the host; ssh forms map to https, http keeps its port', () => {
  const https = { host: 'git.example.org', origin: 'https://git.example.org', path: 'team/app' }
  assert.deepEqual(parseRemote('https://git.example.org/team/app.git'), https)
  assert.deepEqual(parseRemote('https://deploy:secret@git.example.org/team/app.git'), https)
  assert.deepEqual(parseRemote('git@git.example.org:team/app.git'), https)
  assert.deepEqual(parseRemote('git.example.org:team/app.git'), https)
  assert.deepEqual(parseRemote('ssh://git@git.example.org:2222/team/app.git'), https)
  assert.deepEqual(parseRemote('Git@GIT.Example.org:team/app'), https)
  assert.deepEqual(parseRemote('http://git.example.org:8080/team/app.git'), {
    host: 'git.example.org',
    origin: 'http://git.example.org:8080',
    path: 'team/app',
  })
  assert.deepEqual(parseRemote('https://git.example.org:443/team/app.git'), https)
})

test('local paths, file URLs and junk are not servers', () => {
  for (const local of [
    '',
    '/srv/repos/app.git',
    '../app',
    'C:\\repos\\app',
    'file:///srv/app.git',
  ]) {
    assert.equal(parseRemote(local), null, local)
  }
})

test('the plan: a noreply address goes straight to GitHub', () => {
  const remote = parseRemote('git@gitlab.example.org:team/app.git')
  assert.deepEqual(planSources('7+octo@users.noreply.github.com', remote, 64), [
    { kind: 'image', url: 'https://avatars.githubusercontent.com/u/7?s=64&v=4' },
  ])
})

test('the plan: a GitLab-like remote is asked first, then Gravatar', () => {
  const remote = parseRemote('git@gitlab.example.org:team/app.git')
  const steps = planSources('ada@example.com', remote, 64)
  assert.deepEqual(steps[0], {
    kind: 'gitlab',
    origin: 'https://gitlab.example.org',
    apiUrl: gitlabApiUrl('https://gitlab.example.org', 'ada@example.com', 64),
  })
  assert.equal(steps.length, 2)
  assert.equal(steps[1].kind, 'image')
  assert.equal(
    gitlabApiUrl('https://gitlab.example.org', 'a+b@example.com', 64),
    'https://gitlab.example.org/api/v4/avatar?email=a%2Bb%40example.com&size=64',
  )
})

test('the plan: no remote goes to Gravatar only', () => {
  const steps = planSources('ada@example.com', null, 64)
  assert.equal(steps.length, 1)
  assert.equal(steps[0].kind, 'image')
})

test('the plan: a GitHub remote asks GitHub alone, this repository first, never Gravatar', () => {
  const github = parseRemote('https://github.com/team/app.git')
  assert.deepEqual(planSources('a+b@example.com', github, 64), [
    {
      kind: 'github',
      apiUrl: 'https://api.github.com/repos/team/app/commits?author=a%2Bb%40example.com&per_page=1',
      size: 64,
    },
    {
      kind: 'github',
      apiUrl:
        'https://api.github.com/search/commits?q=author-email%3Aa%2Bb%40example.com&per_page=1',
      size: 64,
    },
  ])
  // A remote path that is not owner/repo skips the repository step.
  const odd = { host: 'github.com', origin: 'https://github.com', path: 'only-owner' }
  assert.equal(planSources('ada@example.com', odd, 64).length, 1)
})

test("GitHub's answer: the account picture, no account, or nothing to go on", () => {
  const commit = (author: unknown) => ({ sha: 'abc', author })
  const picture = { avatar_url: 'https://avatars.githubusercontent.com/u/7?v=4' }
  const sized = { kind: 'avatar', url: 'https://avatars.githubusercontent.com/u/7?v=4&s=64' }
  assert.deepEqual(readGithubAnswer([commit(picture)], 64), sized)
  assert.deepEqual(readGithubAnswer({ total_count: 1, items: [commit(picture)] }, 64), sized)
  assert.deepEqual(readGithubAnswer([commit(null)], 64), { kind: 'none' })
  assert.deepEqual(readGithubAnswer([commit({ avatar_url: 'http://x.example/a.png' })], 64), {
    kind: 'none',
  })
  for (const body of [[], { total_count: 0, items: [] }, { message: 'Not Found' }, null]) {
    assert.deepEqual(readGithubAnswer(body, 64), { kind: 'unknown' })
  }
})

test("GitLab's answer: a picture, none, or not GitLab at all", () => {
  const origin = 'https://gitlab.example.org'
  assert.deepEqual(
    readGitlabAnswer(200, { avatar_url: 'https://cdn.example.org/a.png?width=64' }, origin),
    { kind: 'avatar', url: 'https://cdn.example.org/a.png?width=64' },
  )
  assert.deepEqual(readGitlabAnswer(200, { avatar_url: '/uploads/a.png' }, origin), {
    kind: 'avatar',
    url: 'https://gitlab.example.org/uploads/a.png',
  })
  // The stand-in drawing GitLab makes for an unknown address is not a picture of the author.
  assert.deepEqual(
    readGitlabAnswer(
      200,
      { avatar_url: 'https://secure.gravatar.com/avatar/abc?s=64&d=identicon' },
      origin,
    ),
    { kind: 'none' },
  )
  assert.deepEqual(readGitlabAnswer(200, { avatar_url: 'javascript:alert(1)' }, origin), {
    kind: 'none',
  })
  assert.deepEqual(readGitlabAnswer(404, { message: '404 Avatar Not Found' }, origin), {
    kind: 'none',
  })
  assert.deepEqual(readGitlabAnswer(404, undefined, origin), { kind: 'not-gitlab' })
  assert.deepEqual(readGitlabAnswer(200, { hello: 1 }, origin), { kind: 'not-gitlab' })
  assert.deepEqual(readGitlabAnswer(401, { message: '401 Unauthorized' }, origin), {
    kind: 'not-gitlab',
  })
})
