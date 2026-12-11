#!/bin/sh
set -eu

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "Install Gitleaks to run the required secret scan." >&2
  exit 1
fi

case "${1:-history}" in
  staged)
    paths=$(git diff --cached --name-only --diff-filter=ACMRT)
    set -- --staged
    ;;
  history)
    paths=$(git log --all --format= --name-only --diff-filter=ACMRT)
    set -- '--log-opts=--all'
    ;;
  *) exit 2 ;;
esac

if printf '%s\n' "$paths" | grep -Ev '(^|/)\.env\.example$' | grep -Eiq '(^|/)(\.env($|\.)|\.envrc$|\.npmrc$|\.auth/|\.secrets/|\.gauge/|artifacts/|(credentials|secrets|tokens)\.json$)|\.(pem|key|p12|pfx)$'; then
  echo "A protected local file is tracked. Remove it before committing or pushing." >&2
  exit 1
fi

gitleaks git --redact=100 --no-banner "$@"
