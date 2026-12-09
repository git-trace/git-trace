// Lane assignment for chains, octopus merges, parallel tips, separate histories and paged loading.
import { assert, test } from 'orca/testing'
import { createGraph, layoutGraph, type GraphCommit, type GraphRow } from './graph-layout.ts'

const lanesOf = (rows: GraphRow[]): number[] => rows.map((r) => r.col)
const targetsOf = (row: GraphRow): number[] => row.parents.map((p) => p.to)

test('a chain of commits keeps one lane and one colour', () => {
  const chain = layoutGraph([
    { hash: 'tip', parents: ['mid'] },
    { hash: 'mid', parents: ['base'] },
    { hash: 'base', parents: [] },
  ])
  assert.deepEqual(lanesOf(chain), [0, 0, 0])
  assert.deepEqual(
    chain.map((r) => r.hasTop),
    [false, true, true],
  )
  assert.deepEqual(
    chain.map((r) => r.color),
    [0, 0, 0],
  )
  assert.deepEqual(chain[2].parents, [])
  assert.deepEqual(
    chain.map((r) => r.width),
    [1, 1, 1],
  )
})

test('an octopus merge opens one lane per extra parent and each closes at the shared ancestor', () => {
  const fan = layoutGraph([
    { hash: 'o', parents: ['p', 'q', 'r'] },
    { hash: 'p', parents: ['z'] },
    { hash: 'q', parents: ['z'] },
    { hash: 'r', parents: ['z'] },
    { hash: 'z', parents: [] },
  ])
  assert.deepEqual(lanesOf(fan), [0, 0, 1, 2, 0])
  assert.deepEqual(targetsOf(fan[0]), [0, 1, 2])
  assert.deepEqual(
    fan[0].parents.map((p) => p.color),
    [0, 1, 2],
  )
  assert.deepEqual(
    fan[1].passes.map((s) => s.col),
    [1, 2],
  )
  assert.deepEqual(
    fan[2].passes.map((s) => s.col),
    [0, 2],
  )
  assert.deepEqual(targetsOf(fan[3]), [0])
  assert.deepEqual(
    fan.map((r) => r.width),
    [3, 3, 3, 3, 1],
  )
})

test('two parallel tips: the second one takes lane 1 and joins the first at their parent', () => {
  const tips = layoutGraph([
    { hash: 's', parents: ['a'] },
    { hash: 't', parents: ['b'] },
    { hash: 'a', parents: ['c'] },
    { hash: 'b', parents: ['c'] },
    { hash: 'c', parents: [] },
  ])
  assert.deepEqual(lanesOf(tips), [0, 1, 0, 1, 0])
  assert.deepEqual(
    tips[1].passes.map((s) => s.col),
    [0],
  )
  assert.deepEqual(targetsOf(tips[3]), [0])
  assert.equal(tips[3].parents[0].color, tips[3].color)
  assert.equal(tips[4].width, 1)
})

test('a history that ends frees its lane, and the next unrelated one starts over in it with a new colour', () => {
  const seq = layoutGraph([
    { hash: 't', parents: ['u'] },
    { hash: 'u', parents: [] },
    { hash: 'v', parents: ['w'] },
    { hash: 'w', parents: [] },
  ])
  assert.deepEqual(lanesOf(seq), [0, 0, 0, 0])
  assert.equal(seq[2].hasTop, false)
  assert.deepEqual(
    seq.map((r) => r.color),
    [0, 0, 1, 1],
  )
})

test("a commit that is nobody's parent yet starts a lane at its own row", () => {
  const [row] = layoutGraph([{ hash: 'solo', parents: ['older'] }])
  assert.equal(row.hasTop, false)
  assert.deepEqual(row.passes, [])
  assert.deepEqual(row.merges, [])
})

const longHistory = (): GraphCommit[] => {
  const commits: GraphCommit[] = []
  for (let n = 0; n < 12; n++) {
    // Every third commit merges the previous side commit back in.
    const parent = 'c' + (n + 1)
    const side = 's' + n
    commits.push(
      n % 3 === 0
        ? { hash: 'c' + n, parents: [parent, side] }
        : { hash: 'c' + n, parents: [parent] },
    )
    if (n % 3 === 0) commits.push({ hash: side, parents: [parent] })
  }
  commits.push({ hash: 'c12', parents: [] })
  return commits
}

test('laying a history out in pages gives the same rows as laying it out at once', () => {
  const commits = longHistory()
  const atOnce = layoutGraph(commits)
  for (const cut of [1, 3, 7, commits.length - 1]) {
    const graph = createGraph()
    const firstPage = graph.add(commits.slice(0, cut))
    const secondPage = graph.add(commits.slice(cut))
    assert.deepEqual([...firstPage, ...secondPage], atOnce)
  }
})

test('a page with nothing in it changes nothing', () => {
  const graph = createGraph()
  assert.deepEqual(graph.add([]), [])
  assert.equal(graph.add([{ hash: 'x', parents: [] }])[0].col, 0)
})
