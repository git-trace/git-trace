// The chapters of the demo video, in order. Each drives the real panel and editor tabs on the demo
// repository; the website's chapter list uses the same ids. The pointer never rests on a worktree
// name or the project switcher, whose tooltips show folder paths of the machine that records.
const CTRL = 2

export const scenes = [
  {
    id: 'log',
    run: async ({ click, wheel, moveTo, locate, waitFor, sleep }) => {
      await moveTo(await locate('panel', '.c-log_row', 'chore(release)'), 700)
      await wheel(120, 6)
      await sleep(400)
      await wheel(-120, 6)
      await sleep(200)
      await click('panel', '.c-log_row', "Merge branch 'perf/graph-lanes'")
      await waitFor('panel', '#detailsPane .c-file', 'ui.constants')
      await sleep(1200)
      await click('panel', '#detailsPane .c-file', 'ui.constants')
      await waitFor('editor', '.p-difftab_bar', 'ui.constants')
      await sleep(2000)
    },
  },
  {
    id: 'blame',
    run: async ({ click, moveTo, locate, waitFor, sleep }) => {
      await click('editor', '[data-a=blame]')
      await waitFor('editor', '.p-blame_bar', 'ui.constants')
      await sleep(1400)
      await moveTo(await locate('editor', '.p-blame_body', ''), 700)
      await sleep(1800)
    },
  },
  {
    id: 'changes',
    run: async ({ click, type, waitFor, sleep }) => {
      await click('panel', '.c-tab[data-tab=changes]')
      await waitFor('panel', '#changesList .c-file', 'overlay.ts')
      await sleep(800)
      await click('panel', '#changesList .c-file', 'overlay.ts')
      await waitFor('editor', '.p-difftab_bar', 'overlay.ts')
      await sleep(1400)
      await click('panel', '#commitMessage')
      await type('style(toast): keep three toasts on screen')
      await sleep(500)
      await click('panel', '#commitBtn')
      await sleep(2600)
    },
  },
  {
    id: 'worktrees',
    run: async ({ click, moveTo, locate, waitFor, sleep }) => {
      await click('panel', '.c-tab[data-tab=board]')
      await waitFor('panel', '.c-wt_name', 'git-trace-ipc')
      await sleep(1200)
      await moveTo(await locate('panel', '.c-wt *', 'May conflict'), 800)
      await sleep(1800)
      await moveTo(await locate('panel', '.c-wt *', 'Also changed in git-trace-review'), 700)
      await sleep(1800)
    },
  },
  {
    id: 'switcher',
    run: async ({ moveTo, type, key, waitFor, sleep }) => {
      await moveTo({ x: 520, y: 640 }, 700)
      await key('k', CTRL)
      await waitFor('panel', '.c-sw_item', 'git-trace-ipc')
      await sleep(800)
      await type('ipc', 140)
      await sleep(700)
      await key('Enter')
      await waitFor('panel', '#banner', 'Merge in progress')
      await sleep(1600)
    },
  },
  {
    id: 'merge',
    run: async ({ click, has, waitFor, sleep }) => {
      await click('panel', '[data-banner=resolve]')
      await waitFor('panel', '#conflictsModal [data-cf=merge]', 'Merge')
      await sleep(1200)
      await click('panel', '#conflictsModal [data-cf=merge]')
      await waitFor('editor', '.p-merge_take', '')
      await sleep(1800)
      await click('editor', '.p-merge_take[data-take=theirs]')
      await sleep(1200)
      await click('editor', '.p-merge_take[data-take=ours]')
      await sleep(1600)
      await click('editor', '[data-m=apply]')
      await sleep(1800)
      if (await has('panel', '#conflictsModal [data-cf=close]', 'Close')) {
        await click('panel', '#conflictsModal [data-cf=close]')
        await sleep(600)
      }
      await click('panel', '#banner .c-btn.is-primary', 'Commit')
      await sleep(1800)
      await click('panel', '.c-tab[data-tab=log]')
      await waitFor('panel', '.c-log_row', "Merge branch 'main' into fix/ipc-timeout")
      await sleep(2600)
    },
  },
]
