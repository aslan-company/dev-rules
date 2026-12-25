# AGENTS.md

This repository is developed under the [dev-rules](https://github.com/aslan-company/dev-rules) rules. The rules live in dev-rules' rules.md. The Claude Code plugin loads them at the start of each conversation and stops operations that break them. Follow the same rules with tools people use, too.

Key points:

- Start work from an issue, and branch from `develop` as `type/issue-number-short-name`.
- PRs target `develop`, with `Closes #number` in the body. `main` is for releases only, and a human merges the PR from `develop`.
- Merge commits only. Merge only PRs whose CI is all green.
- A human merges spec PRs (`spec/` branches). Do not implement a feature before its spec PR is merged.
- For how to design, write, debug and verify code, follow pstack: load the poteto-mode skill at the start of any work and follow its playbook.

## About this repository

(Write the build, test, and lint commands and where the docs live here.)
