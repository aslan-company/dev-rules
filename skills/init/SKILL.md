---
name: init
description: Sets up the dev-rules rules in a new repository, or in one that has no .dev-rules.json yet. Call it with /dev-rules:init. When the start of a conversation reports that the rules are not set up, suggest it to the person before using it.
---

# Set up the rules

Add the dev-rules rules to a repository. Load poteto-mode first and follow its steps. Skip any step that is already done (running this more than once gives the same result).

The templates are in `${CLAUDE_PLUGIN_ROOT}/templates/`.

0. **Ask the language.** Ask the person whether the team works in English or Japanese. Use `"lang": "en"` or `"lang": "ja"` below, and place the files in that language.
1. **Check the repository.** If it is not a git repository, run `git init -b main`. If there is no GitHub repository, ask the person which organization to use and whether it is public or private, then run `gh repo create`.
2. **Prepare the branches.** If `main` has no commits, make a commit with only a README on `main` and push it (a one-time exception before the rules exist). If there is no `develop`, create it from `main` and push it.
3. **Change the GitHub settings.** This changes repository settings, so show the person what will change and get their OK before running it.
   ```sh
   gh repo edit <owner/repo> --default-branch develop --delete-branch-on-merge \
     --enable-merge-commit --enable-squash-merge=false --enable-rebase-merge=false
   ```
4. **Open an issue.** Title it "Add the dev-rules rules".
5. **Create a work branch.** `git switch -c chore/<issue-number>-dev-rules origin/develop`
6. **Place the files.** Copy the following from the templates. Do not overwrite files that already exist; add only the missing parts.
   - `.dev-rules.json` (set `"lang"` to the language from step 0. Otherwise change its contents only to rename branches. `"spec": true` turns on the spec-first checks. To move where specs live, use `"spec": {"dir": "...", "paths": [...]}`)
   - `docs/specs/_template.md` (the spec template. How to write specs is in "Spec first" in the dev-rules README. For Japanese, copy `_template.ja.md` to `docs/specs/_template.md` instead)
   - `AGENTS.md` (fill in "About this repository" for the repository) and `CLAUDE.md`. For Japanese, copy `AGENTS.ja.md` as `AGENTS.md` instead
   - `extraKnownMarketplaces` and `enabledPlugins` in `.claude/settings.json`
   - `.github/workflows/pr-rules.yml` and `.github/workflows/spec-review.yml`. spec-review runs Claude Code on a subscription. Ask the person to run `claude setup-token` on their own machine and register the token it prints as `CLAUDE_CODE_OAUTH_TOKEN` under the repository's Settings → Secrets and variables → Actions (Claude does not touch the token).
   - The jobs in `lefthook.yml`, `.lefthook/pre-push/protect-branches.sh`, and `.lefthook/pre-push/spec-review-gate.sh` (it stops a spec/ branch push without a local spec review PASS). If you renamed trunk or release, change the branch names in the script to match. If lefthook is not installed, ask the person to run `brew install lefthook gitleaks`, then run `lefthook install` once it is in.
   - If the repository has a linter or formatter, add it to lefthook's pre-commit and to CI. If not, suggest one that fits the language to the person.
7. **Open a PR.** Target `develop`, with `Closes #<issue-number>` in the body. Once CI is green, merge it with a merge commit.

When done, tell the person briefly what was added and what they need to do (such as installing lefthook).
