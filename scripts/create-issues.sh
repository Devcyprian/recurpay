#!/usr/bin/env bash
# Create the starter issues on GitHub from docs/issues. Run once, after the repository is public:
#   scripts/create-issues.sh <owner/repo>
set -euo pipefail
cd "$(dirname "$0")/.."
repo="${1:?usage: scripts/create-issues.sh <owner/repo>}"
gh label create "starter" --repo "$repo" --color FFD84D --force
for level in Trivial Medium High; do gh label create "complexity: $level" --repo "$repo" --color C5CAE9 --force; done
for file in docs/issues/*.md; do
  title="$(sed -n '1s/^# //p' "$file")"
  level="$(sed -n 's/^\*\*Suggested complexity:\*\* //p' "$file")"
  tail -n +3 "$file" | gh issue create --repo "$repo" --title "$title" --label starter --label "complexity: $level" --body-file -
done
