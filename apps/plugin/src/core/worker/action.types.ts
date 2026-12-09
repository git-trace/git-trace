// Shapes shared by the git write handlers of every module and the dispatcher that picks one.
export type PullMode = 'merge' | 'rebase' | 'ff-only'
export type ActionContext = { pullMode: () => Promise<PullMode> }

/** The members of a union of actions that can carry the given `op`. */
type ActionOf<A extends { op: string }, O extends string> = A extends { op: infer P }
  ? O extends P
    ? A
    : never
  : never

/** One handler per `op` of an action union, each typed with the action it receives. */
export type ActionHandlers<A extends { op: string }> = {
  [O in A['op']]: (repo: string, action: ActionOf<A, O>, ctx: ActionContext) => Promise<string>
}
