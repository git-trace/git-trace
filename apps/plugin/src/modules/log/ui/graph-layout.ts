// Commit graph layout: gives every commit a lane and the line pieces its row has to draw.
// The layout is incremental. It only ever looks at the lanes that are open after the last row, so
// appending the next page of commits leaves every row already computed exactly as it was.

export type GraphCommit = { hash: string; parents: string[] }
export type GraphSeg = { col: number; color: number }
export type GraphRow = {
  /** Lane the commit's dot sits in. */
  col: number
  /** Colour index of that lane. */
  color: number
  /** True when a line arrives from the row above into the dot. */
  hasTop: boolean
  /** Lanes that cross the row without touching the dot. */
  passes: GraphSeg[]
  /** Other lanes that were waiting for this commit and end in its dot. */
  merges: { from: number; color: number }[]
  /** Lines from the dot down to the lane of each parent. */
  parents: { to: number; color: number }[]
  /** How many lanes the row needs (rightmost lane used, plus one). */
  width: number
}

/** A lane that is open, waiting for the commit it names. */
type Track = { hash: string; color: number }

/** Gives the rows of a list of commits, page after page. */
export type Graph = { add: (commits: GraphCommit[]) => GraphRow[] }

export const createGraph = (): Graph => {
  // Index = lane. An empty slot is a lane nobody is waiting on.
  const tracks: (Track | undefined)[] = []
  let colorCount = 0
  const newColor = (): number => colorCount++

  const lowestEmpty = (): number => {
    const hole = tracks.findIndex((t) => !t)
    return hole < 0 ? tracks.length : hole
  }
  /** The lane waiting for `hash`, ignoring lane `skip`; -1 when there is none. */
  const waitingFor = (hash: string, skip = -1): number =>
    tracks.findIndex((t, lane) => lane !== skip && t?.hash === hash)

  /** Picks the dot's lane: the one already waiting for the commit, else the lowest empty lane. */
  const seat = (hash: string) => {
    const lane = waitingFor(hash)
    if (lane >= 0) return { col: lane, color: (tracks[lane] as Track).color, hasTop: true }
    return { col: lowestEmpty(), color: newColor(), hasTop: false }
  }

  /** Sorts the other open lanes into those that end in this dot and those that run past it. */
  const sweep = (col: number, hash: string) => {
    const passes: GraphRow['passes'] = []
    const merges: GraphRow['merges'] = []
    tracks.forEach((track, lane) => {
      if (!track || lane === col) return
      if (track.hash === hash) {
        merges.push({ from: lane, color: track.color })
        tracks[lane] = undefined
      } else {
        passes.push({ col: lane, color: track.color })
      }
    })
    return { passes, merges }
  }

  /** Hands the dot's lane on to the first parent and opens lanes for the others. */
  const descend = (col: number, color: number, parentHashes: string[]): GraphRow['parents'] => {
    const [first, ...others] = parentHashes
    if (first === undefined) {
      tracks[col] = undefined
      return []
    }
    const lines: GraphRow['parents'] = []
    const sharedLane = waitingFor(first, col)
    if (sharedLane >= 0) {
      // That parent already has a lane further along: end this one by joining it.
      tracks[col] = undefined
      lines.push({ to: sharedLane, color })
    } else {
      tracks[col] = { hash: first, color }
      lines.push({ to: col, color })
    }
    for (const hash of others) {
      let lane = waitingFor(hash)
      if (lane < 0) {
        lane = lowestEmpty()
        tracks[lane] = { hash, color: newColor() }
      }
      lines.push({ to: lane, color: (tracks[lane] as Track).color })
    }
    return lines
  }

  const addCommit = (commit: GraphCommit): GraphRow => {
    const { col, color, hasTop } = seat(commit.hash)
    const { passes, merges } = sweep(col, commit.hash)
    const parents = descend(col, color, commit.parents)
    let rightmost = col
    for (const seg of passes) rightmost = Math.max(rightmost, seg.col)
    for (const merge of merges) rightmost = Math.max(rightmost, merge.from)
    for (const line of parents) rightmost = Math.max(rightmost, line.to)
    // Lanes that closed at the right edge are not needed by the next row.
    while (tracks.length > 0 && !tracks[tracks.length - 1]) tracks.pop()
    return { col, color, hasTop, passes, merges, parents, width: rightmost + 1 }
  }

  return { add: (commits: GraphCommit[]): GraphRow[] => commits.map(addCommit) }
}

const DOT: GraphRow = {
  col: 0,
  color: 0,
  hasTop: false,
  passes: [],
  merges: [],
  parents: [],
  width: 1,
}

/**
 * For a list that leaves commits out: a dot for each, in one lane. The parents of a commit are mostly
 * not in such a list, so lines to them would never end and their lanes would pile up row after row.
 */
export const createDots = (): Graph => ({ add: (commits) => commits.map(() => DOT) })

export const layoutGraph = (commits: GraphCommit[]): GraphRow[] => createGraph().add(commits)
