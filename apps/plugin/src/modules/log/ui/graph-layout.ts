// Commit graph layout: assigns each commit a lane and works out the line segments of its row.
// Incremental: rows already laid out never change when more commits are appended, so a new page
// of the log is laid out without touching the rows above it.

export type GraphCommit = { hash: string; parents: string[] }
export type GraphSeg = { col: number; color: number }
export type GraphRow = {
  /** Lane of the commit's dot. */
  col: number
  /** Colour index of the dot. */
  color: number
  /** A line comes into the dot from above in the same lane. */
  hasTop: boolean
  /** Lanes that run straight through this row. */
  passes: GraphSeg[]
  /** Lanes that end in this dot (top to dot). */
  merges: { from: number; color: number }[]
  /** Lines leaving the dot downward (dot to bottom). */
  parents: { to: number; color: number }[]
  /** Lanes used in this row. */
  width: number
}

type Lane = { hash: string; color: number } | null

export const createGraph = () => {
  const lanes: Lane[] = []
  let nextColor = 0

  const firstFree = (): number => {
    const i = lanes.indexOf(null)
    return i === -1 ? lanes.length : i
  }

  const addOne = (commit: GraphCommit): GraphRow => {
    let col = lanes.findIndex((l) => l !== null && l.hash === commit.hash)
    const hasTop = col !== -1
    let color: number
    if (col === -1) {
      col = firstFree()
      color = nextColor++
    } else {
      color = (lanes[col] as NonNullable<Lane>).color
    }

    const passes: GraphSeg[] = []
    const merges: GraphRow['merges'] = []
    for (let j = 0; j < lanes.length; j++) {
      const lane = lanes[j]
      if (!lane || j === col) continue
      if (lane.hash === commit.hash) {
        merges.push({ from: j, color: lane.color })
        lanes[j] = null
      } else passes.push({ col: j, color: lane.color })
    }

    const parents: GraphRow['parents'] = []
    if (commit.parents.length === 0) lanes[col] = null
    else {
      const [first, ...rest] = commit.parents
      const existing = lanes.findIndex((l, j) => l !== null && j !== col && l.hash === first)
      if (existing !== -1) {
        // Another lane already waits for this parent: join it instead of running in parallel.
        lanes[col] = null
        parents.push({ to: existing, color })
      } else {
        lanes[col] = { hash: first, color }
        parents.push({ to: col, color })
      }
      for (const p of rest) {
        let k = lanes.findIndex((l) => l !== null && l.hash === p)
        if (k === -1) {
          k = firstFree()
          lanes[k] = { hash: p, color: nextColor++ }
        }
        parents.push({ to: k, color: (lanes[k] as NonNullable<Lane>).color })
      }
    }

    const width =
      Math.max(
        col,
        ...passes.map((s) => s.col),
        ...merges.map((m) => m.from),
        ...parents.map((p) => p.to),
      ) + 1
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop()
    return { col, color, hasTop, passes, merges, parents, width }
  }

  return { add: (commits: GraphCommit[]): GraphRow[] => commits.map(addOne) }
}

export const layoutGraph = (commits: GraphCommit[]): GraphRow[] => createGraph().add(commits)
