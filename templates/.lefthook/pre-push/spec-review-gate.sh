#!/bin/sh
# Pushes a spec/ branch only when the local spec review (spec-review.mjs --local) passed for the tree being pushed.
# A person who needs a decision pushes with DEV_RULES_SPEC_DECISION=1 and opens the PR as a draft; CI still reviews it.
config=.dev-rules.json
grep -Eq '"spec"[[:space:]]*:[[:space:]]*(true|\{)' "$config" 2>/dev/null || exit 0
lang=en
grep -Eq '"lang"[[:space:]]*:[[:space:]]*"ja"' "$config" && lang=ja
store="$(git rev-parse --git-common-dir)/dev-rules"
zero=0000000000000000000000000000000000000000
while read -r local_ref local_sha remote_ref remote_sha; do
  case "$remote_ref" in refs/heads/spec/*) ;; *) continue ;; esac
  [ "$local_sha" = "$zero" ] && continue
  if [ "$DEV_RULES_SPEC_DECISION" = "1" ]; then
    if [ "$lang" = ja ]; then
      echo "DEV_RULES_SPEC_DECISION=1 なので通します。PR は Draft で出し、判断することを本文に書いてください。CI のレビューは合格するまで赤のままです。"
    else
      echo "DEV_RULES_SPEC_DECISION=1 is set, so this push goes through. Open the PR as a draft and say in its body what needs deciding. The CI review stays red until it passes."
    fi
    continue
  fi
  tree=$(git rev-parse "$local_sha^{tree}")
  if ! grep -Eq '"result"[[:space:]]*:[[:space:]]*"PASS"' "$store/$tree.json" 2>/dev/null; then
    if [ "$lang" = ja ]; then
      echo "${remote_ref#refs/heads/} の push を止めました。先に手元の仕様のレビュー（node <dev-rules>/scripts/spec-review.mjs --local）を走らせ、PASS にしてください。人の判断が要る時は DEV_RULES_SPEC_DECISION=1 を付けて push し、PR を Draft で出します。"
    else
      echo "Stopped the push of ${remote_ref#refs/heads/}. Run the local spec review first (node <dev-rules>/scripts/spec-review.mjs --local) and get a PASS. If a person's decision is needed, push with DEV_RULES_SPEC_DECISION=1 and open the PR as a draft."
    fi
    exit 1
  fi
done
exit 0
