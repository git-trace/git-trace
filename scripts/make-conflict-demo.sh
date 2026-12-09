#!/usr/bin/env bash
# Builds a throwaway repository stopped in a merge with every kind of conflict Git Trace handles:
# conflicting edits next to one-sided ones, modify/delete, and add/add. Run it again to start over.
set -euo pipefail

dir="${1:-$HOME/my_project/git-trace-conflict-demo}"
rm -rf "$dir"
mkdir -p "$dir"
cd "$dir"
git init -q -b main
git config user.name "Git Trace Demo"
git config user.email "demo@example.invalid"

cat > app.ts <<'EOF'
// A small module both branches change.
export const greet = (name: string): string => {
  return 'Hello, ' + name
}

export const add = (a: number, b: number): number => a + b

export const VERSION = '1.0.0'

export const sum = (xs: number[]): number => xs.reduce(add, 0)
EOF
printf '# Notes\n\nSome notes.\n' > notes.md
git add . && git commit -qm "chore: initial version"

git switch -qc feature
cat > app.ts <<'EOF'
// A small module both branches change.
export const greet = (name: string): string => {
  return `Hi there, ${name}!`
}

export const add = (a: number, b: number): number => a + b

export const VERSION = '2.0.0-feature'

export const sum = (xs: number[]): number => xs.reduce(add, 0)

export const mean = (xs: number[]): number => sum(xs) / xs.length
EOF
git rm -q notes.md
printf '{\n  "port": 8080,\n  "debug": true\n}\n' > config.json
git add . && git commit -qm "feat: friendlier greeting and mean()"

git switch -q main
cat > app.ts <<'EOF'
// A small module both branches change, with a header comment edited only on main.
export const greet = (name: string): string => {
  return 'Welcome, ' + name.trim()
}

export const add = (a: number, b: number): number => a + b

export const VERSION = '1.1.0'

export const sum = (xs: number[]): number => xs.reduce(add, 0)
EOF
printf '# Notes\n\nSome notes, edited on main.\n' > notes.md
printf '{\n  "port": 3000\n}\n' > config.json
git add . && git commit -qm "feat: welcome message and config"

git merge feature >/dev/null 2>&1 || true
echo "Ready: $dir"
git status --short
