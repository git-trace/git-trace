#!/usr/bin/env bash
# Builds the repository the website's demo video and screenshots are recorded on: a copy of this
# repository's own history (author email replaced by the public GitHub noreply alias) plus a few
# sample branches, merges, three agent worktrees, a stash, local changes and a merge stopped on a
# conflict. Everything here is throwaway sample content; run it again to start over.
set -euo pipefail

src="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
dir="${1:?usage: make-demo-repo.sh <empty-or-old-demo-dir>}"
main="$dir/git-trace"
rm -rf "$dir"
mkdir -p "$dir"

git clone -q --no-local --branch main "$src" "$main"
cd "$main"
git remote remove origin
# The real release tags go: the demo tags its own sample releases.
git tag -l | xargs -r git tag -d >/dev/null
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --env-filter '
  export GIT_AUTHOR_NAME=duknd GIT_COMMITTER_NAME=duknd
  export GIT_AUTHOR_EMAIL=duknd@users.noreply.github.com GIT_COMMITTER_EMAIL=duknd@users.noreply.github.com
' -- --all >/dev/null
rm -rf .git/refs/original
git config user.name duknd
git config user.email duknd@users.noreply.github.com
# The sample release bumps the plugin's real version, whatever it is now.
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' apps/plugin/orca-plugin.json)"
next="${version%.*}.$((${version##*.} + 1))"
git tag "v$version"

# Commits dated minutes before now, oldest first, so the log reads like this morning's work.
at() {
  GIT_AUTHOR_DATE="$(date -d "-$1 minutes" -R)"
  GIT_COMMITTER_DATE="$GIT_AUTHOR_DATE"
  export GIT_AUTHOR_DATE GIT_COMMITTER_DATE
}
edit() { perl -0pi -e "$2" "$1"; }
commit() { git add -A && git commit -qm "$1"; }

base="$(git rev-parse HEAD)"

git switch -qc perf/graph-lanes "$base"
at 300 && edit apps/plugin/src/core/ui/ui.constants.ts 's/MAX_LANES = 24/MAX_LANES = 32/'
commit 'feat(log): draw up to 32 graph lanes before folding'
at 285 && edit apps/plugin/src/core/ui/ui.constants.ts 's/LANE_W = 14/LANE_W = 12/'
commit 'perf(log): narrower lanes so wide graphs leave room for subjects'

git switch -qc fix/tooltip-delay "$base"
at 270 && edit apps/plugin/src/core/ui/tooltip.ts 's/DELAY_MS = 400/DELAY_MS = 250/'
commit 'fix(tooltip): open tooltips after 250 ms'

git switch -q main
at 250 && git merge -q --no-ff perf/graph-lanes -m "Merge branch 'perf/graph-lanes'"
at 240 && git merge -q --no-ff fix/tooltip-delay -m "Merge branch 'fix/tooltip-delay'"
at 230 && edit apps/plugin/orca-plugin.json "s/\"version\": \"$version\"/\"version\": \"$next\"/"
commit "chore(release): $next"
git tag "v$next"
fork="$(git rev-parse HEAD)"

# Three agents, each in its own worktree, started from the release.
git worktree add -q -b feat/worktree-review "$dir/git-trace-review" "$fork"
git worktree add -q -b fix/ipc-timeout "$dir/git-trace-ipc" "$fork"
git worktree add -q -b docs/shortcuts "$dir/git-trace-docs" "$fork"

cd "$dir/git-trace-review"
at 200 && cat > apps/plugin/src/modules/worktrees/ui/review.utils.ts <<'EOF'
// Review checklist of a worktree: every file it changed, in path order, ticked off one by one.
export type ReviewItem = { path: string; done: boolean }

export const checklist = (paths: string[]): ReviewItem[] =>
  [...new Set(paths)].sort().map((path) => ({ path, done: false }))

export const toggle = (items: ReviewItem[], path: string): ReviewItem[] =>
  items.map((item) => (item.path === path ? { ...item, done: !item.done } : item))

export const progress = (items: ReviewItem[]): string =>
  \`\${items.filter((item) => item.done).length} of \${items.length} reviewed\`
EOF
commit 'feat(worktrees): a review checklist of the files a worktree changed'
at 180 && printf '\n- **Review**: tick off each file of a worktree as you read its diff.\n' >> apps/plugin/README.md
commit 'docs(worktrees): describe the review checklist'
at 20 && printf '\nexport const remaining = (items: ReviewItem[]): number =>\n  items.filter((item) => !item.done).length\n' >> apps/plugin/src/modules/worktrees/ui/review.utils.ts

cd "$dir/git-trace-docs"
at 160 && printf '\n| Worktrees board | R | Mark the selected file reviewed |\n' >> apps/plugin/README.md
commit 'docs(readme): list the review shortcut'

cd "$dir/git-trace-ipc"
at 150 && edit apps/plugin/src/core/worker/git-runner.ts 's/DEFAULT_TIMEOUT_MS = 60_000/DEFAULT_TIMEOUT_MS = 90_000/; s/DEFAULT_MAX_BYTES = 64 \* 1024/DEFAULT_MAX_BYTES = 128 * 1024/'
commit 'fix(worker): give slow git commands 90 s and 128 MiB of output'

# Meanwhile main moves the same two lines the other way: the ipc agent's merge will conflict.
cd "$main"
at 120 && edit apps/plugin/src/core/worker/git-runner.ts 's/DEFAULT_TIMEOUT_MS = 60_000/DEFAULT_TIMEOUT_MS = 45_000/; s/DEFAULT_MAX_BYTES = 64 \* 1024/DEFAULT_MAX_BYTES = 32 * 1024/'
commit 'perf(worker): stop stuck git commands after 45 s and 32 MiB'
at 90 && edit apps/plugin/src/core/ui/overlay.ts 's/TOAST_FADE_MS = 160/TOAST_FADE_MS = 120/'
commit 'style(toast): quicker fade'

# The ipc agent merges main, stops on the conflict, and goes on editing another file.
cd "$dir/git-trace-ipc"
git merge -q main -m "Merge branch 'main' into fix/ipc-timeout" >/dev/null 2>&1 || true
edit apps/plugin/src/core/ui/request.service.ts 's/MAX_TIMEOUT = 120_000/MAX_TIMEOUT = 90_000/'

# Local work on main: a stash, a staged change, unstaged edits and a new file.
cd "$main"
edit apps/plugin/src/core/ui/tooltip.ts 's/GAP = 6/GAP = 8/'
git stash push -q -m 'wip: tooltip gap'
edit apps/plugin/src/core/ui/overlay.ts 's/TOAST_LIMIT = 4/TOAST_LIMIT = 3/'
git add apps/plugin/src/core/ui/overlay.ts
edit apps/plugin/src/core/ui/overlay.ts 's/COPY_PREVIEW_CHARS = 80/COPY_PREVIEW_CHARS = 120/'
edit apps/plugin/src/modules/blame/ui/blame-main.ts 's/const PAGE = 100/const PAGE = 200/'
printf '// Keyboard helpers shared by the panel views.\nexport const isMod = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey\n' > apps/plugin/src/core/ui/keys.utils.ts

echo "demo repository ready: $main"
git worktree list
