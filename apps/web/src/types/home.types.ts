// Shapes shared by the home page sections and their data.
export type FeatureId = 'log' | 'changes' | 'board' | 'merge' | 'blame' | 'diff' | 'switcher'

export type DemoTheme = 'dark' | 'light'

export type ChapterId = 'log' | 'blame' | 'changes' | 'worktrees' | 'switcher' | 'merge'

/** A chapter of the demo video and the second it starts at. */
export type Chapter = { id: ChapterId; time: number }
