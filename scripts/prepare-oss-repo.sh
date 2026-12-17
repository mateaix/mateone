#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ISSUES=0

echo "MateOne Open-Source Repository Readiness Audit"
echo "=============================================="
echo ""

echo "1. Required Governance & Community Files"
required_files=(
  "LICENSE"
  "NOTICE"
  "README.md"
  "README.zh-CN.md"
  "CONTRIBUTING.md"
  "CODE_OF_CONDUCT.md"
  "SECURITY.md"
  "SUPPORT.md"
  "GOVERNANCE.md"
  "CHANGELOG.md"
  ".editorconfig"
  ".env.example"
  ".github/CODEOWNERS"
  ".github/dependabot.yml"
  ".github/PULL_REQUEST_TEMPLATE.md"
  ".github/ISSUE_TEMPLATE/bug_report.yml"
  ".github/ISSUE_TEMPLATE/feature_request.yml"
  ".github/ISSUE_TEMPLATE/config.yml"
  ".github/workflows/ci.yml"
  ".github/workflows/release.yml"
)
for f in "${required_files[@]}"; do
  if [[ -f "$f" ]]; then
    printf "  [OK]      %s\n" "$f"
  else
    printf "  [MISSING] %s\n" "$f"
    ISSUES=$((ISSUES + 1))
  fi
done

echo ""
echo "2. Working Tree Dirty / Untracked Check"
dirty="$(git status --porcelain)"
if [[ -z "$dirty" ]]; then
  echo "  [OK]      Working tree is clean."
else
  echo "  [WARN]    Uncommitted/untracked paths present (reconcile before public cut):"
  echo "$dirty" | sed 's/^/            /'
fi

echo ""
echo "3. Personal Path & Secret Pattern Scan (Tracked Files)"
if git grep -nE '/Users/mate\b|git\.mate\.vip|nuoda\.vip|sk-[A-Za-z0-9]{20,}' -- ':(exclude)*.lock' ':(exclude)package-lock.json' >/dev/null 2>&1; then
  echo "  [FAIL]    Found personal paths or internal/secret patterns in tracked files:"
  git grep -nE '/Users/mate\b|git\.mate\.vip|nuoda\.vip|sk-[A-Za-z0-9]{20,}' -- ':(exclude)*.lock' ':(exclude)package-lock.json' | sed 's/^/            /'
  ISSUES=$((ISSUES + 1))
else
  echo "  [OK]      Zero personal paths or leaked credential patterns in tracked files."
fi

echo ""
echo "4. Large Tracked Objects (> 1 MiB) & Git Pack Health"
large_found=0
while IFS= read -r line; do
  size="$(echo "$line" | awk '{print $1}')"
  path="$(echo "$line" | awk '{print $2}')"
  if [[ "$size" -gt 1048576 ]]; then
    printf "  [WARN]    %s (%s bytes)\n" "$path" "$size"
    large_found=1
  fi
done < <(git ls-files -z | xargs -0 -I{} python3 -c 'import os,sys; p=sys.argv[1]; print(os.path.getsize(p), p) if os.path.exists(p) else None' {} 2>/dev/null || true)
if [[ "$large_found" -eq 0 ]]; then
  echo "  [OK]      All tracked working files are <= 1 MiB."
fi
git count-objects -vH | sed 's/^/  [INFO]    /'

echo ""
echo "5. Clean Public-Release History Cut (Optional Before First Public Push)"
echo "  If you want the initial public GitHub repository to have a single clean"
echo "  baseline commit signed by your public maintainer identity:"
echo "    git checkout --orphan public-v0.1.0"
echo "    git commit -s -m \"chore(release): initial public open-source release v0.1.0\""
echo "    git tag -a v0.1.0 -m \"MateOne v0.1.0\""
echo ""

if [[ "$ISSUES" -gt 0 ]]; then
  echo "Result: $ISSUES blocking issue(s) found."
  exit 1
fi
echo "Result: Repository governance & hygiene checks passed."
