// The filter bar above the log: branch picker, user picker (filled on first use), date range and the
// free-text search. It tells the log what changed through the callbacks it is given.
import { $ } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { git, state } from '../../../shell/panel.store.ts'

const SEARCH_DELAY_MS = 350
const USER_PLACEHOLDER = '<option value="">User</option>'
const FILTER_CONTROLS = ['#textFilter', '#userSelect', '#dateSelect']

const optionTag = (value: string, label = value): string =>
  `<option value="${esc(value)}">${esc(label)}</option>`

const groupTag = (label: string, names: string[]): string =>
  `<optgroup label="${label}">${names.map((n) => optionTag(n)).join('')}</optgroup>`

/** Fills the branch picker from the loaded branches and selects the ref the log is filtered by. */
export const fillBranchPicker = (): void => {
  const picker = $<HTMLSelectElement>('#branchSelect')
  const chosen = state.filters.ref
  const branches = state.branches
  const options = [optionTag('all', 'All branches'), optionTag('HEAD')]
  if (branches) {
    options.push(
      groupTag(
        'Local',
        branches.locals.map((l) => l.name),
      ),
    )
    if (branches.remotes.length > 0)
      options.push(
        groupTag(
          'Remote',
          branches.remotes.map((r) => r.name),
        ),
      )
  }
  const listed =
    chosen === 'all' ||
    chosen === 'HEAD' ||
    Boolean(branches?.locals.some((l) => l.name === chosen)) ||
    Boolean(branches?.remotes.some((r) => r.name === chosen))
  // A ref filter that is no longer a branch (deleted, or a typed hash) must still show as chosen.
  if (!listed) options.push(optionTag(chosen))
  picker.innerHTML = options.join('')
  picker.value = chosen
}

// The repository whose authors the user picker holds ('' = none yet).
let authorsOf = ''

/** Reading the authors walks a lot of history, so it waits until the user picker is first used. */
const fillAuthors = async (): Promise<void> => {
  if (authorsOf === state.repo) return
  authorsOf = state.repo ?? ''
  try {
    const names = await git('git.authors')
    const picker = $<HTMLSelectElement>('#userSelect')
    const keep = picker.value
    picker.innerHTML = USER_PLACEHOLDER + names.map((n) => optionTag(n)).join('')
    picker.value = keep
  } catch {
    // Not filled: let the next use try again.
    authorsOf = ''
  }
}

/** Puts every filter control back to its empty state, for a newly shown repository. */
export const resetLogFilters = (): void => {
  authorsOf = ''
  for (const selector of FILTER_CONTROLS) $<HTMLInputElement>(selector).value = ''
  $<HTMLSelectElement>('#userSelect').innerHTML = USER_PLACEHOLDER
}

export type FilterActions = {
  /** The text, user or date filter changed: read the log again. */
  reload: () => void
  /** A branch was picked in the branch picker. */
  pickRef: (ref: string) => void
}

let searchTimer = 0

/** Runs `handler` whenever the control with this selector changes. */
const onChange = <T extends HTMLElement>(selector: string, handler: (control: T) => void): void => {
  const control = $<T>(selector)
  control.addEventListener('change', () => handler(control))
}

const bindSearchBox = (reload: () => void): void => {
  const box = $<HTMLInputElement>('#textFilter')
  const commit = (): void => {
    clearTimeout(searchTimer)
    const wanted = box.value.trim()
    if (wanted === state.filters.text) return
    state.filters.text = wanted
    reload()
  }
  box.addEventListener('input', () => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(commit, SEARCH_DELAY_MS)
  })
  box.addEventListener('keydown', (e) => {
    const clearing = e.key === 'Escape' && box.value !== ''
    if (clearing) box.value = ''
    if (clearing || e.key === 'Enter') commit()
  })
}

export const bindLogFilters = ({ reload, pickRef }: FilterActions): void => {
  bindSearchBox(reload)

  onChange<HTMLSelectElement>('#branchSelect', (picker) => {
    Object.assign(state, { branchSel: null })
    pickRef(picker.value)
  })

  const userPicker = $<HTMLSelectElement>('#userSelect')
  for (const trigger of ['pointerdown', 'focus']) {
    userPicker.addEventListener(trigger, () => void fillAuthors())
  }
  onChange<HTMLSelectElement>('#userSelect', (picker) => {
    state.filters.author = picker.value
    reload()
  })

  onChange<HTMLSelectElement>('#dateSelect', (picker) => {
    state.filters.since = picker.value
    reload()
  })
}
