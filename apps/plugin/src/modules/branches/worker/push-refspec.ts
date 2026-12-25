// Reads the push refspecs of a remote (remote.<name>.push) for one branch. git applies all of them to a
// bare `git push`, other branches included; here they only say where the branch being pushed goes. Pure.

const HEADS = 'refs/heads/'

/** A name without "refs/" stands for a branch. */
const fullRef = (name: string): string => (name.startsWith('refs/') ? name : HEADS + name)

/** What `*` in the pattern stands for in `ref` ('' without a `*`); null when it does not match. */
const match = (pattern: string, ref: string): string | null => {
  const star = pattern.indexOf('*')
  if (star < 0) return pattern === ref ? '' : null
  const [before, after] = [pattern.slice(0, star), pattern.slice(star + 1)]
  const fits =
    ref.length >= before.length + after.length && ref.startsWith(before) && ref.endsWith(after)
  return fits ? ref.slice(before.length, ref.length - after.length) : null
}

/**
 * The full ref on the remote that `branch` is sent to, or null when none of the refspecs is about it.
 * HEAD is the branch only while it is checked out. A leading "+" is left out on purpose: whether a push
 * may rewrite the remote branch is asked every time, and then checked.
 */
export const destinationOf = (
  refspecs: string[],
  branch: string,
  isCheckedOut: boolean,
): string | null => {
  const ref = HEADS + branch
  const excluded = refspecs.some(
    (spec) => spec.startsWith('^') && match(fullRef(spec.slice(1)), ref) !== null,
  )
  if (excluded) return null
  for (const spec of refspecs) {
    // ":" pushes every branch the remote has too, each to its own name.
    const plain = spec.replace(/^\+/, '')
    if (plain === ':') return ref
    const [from, to] = plain.split(':')
    // "^..." was handled above; ":name" deletes a branch of the remote.
    if (from === '' || from.startsWith('^')) continue
    const isHead = from === 'HEAD' || from === '@'
    if (isHead && !isCheckedOut) continue
    const star = isHead ? '' : match(fullRef(from), ref)
    if (star !== null) return to ? fullRef(to).replace('*', () => star) : ref
  }
  return null
}
