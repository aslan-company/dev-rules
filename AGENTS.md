# AGENTS.md

This repository is developed under the [dev-rules](https://github.com/aslan-company/dev-rules) rules. The rules live in dev-rules' rules.md. The Claude Code plugin loads them at the start of each conversation and stops operations that break them. Follow the same rules with tools people use, too. Japanese version: [AGENTS.ja.md](AGENTS.ja.md).

Key points:

- Start work from an issue, and branch from `develop` as `type/issue-number-short-name`.
- PRs target `develop`, with `Closes #number` in the body. `main` is for releases only, and a human merges the PR from `develop`.
- Merge commits only. Merge only PRs whose CI is all green.
- A human merges spec PRs (`spec/` branches). Do not implement a feature before its spec PR is merged.
- For how to design, write, debug and verify code, follow pstack: load the poteto-mode skill at the start of any work and follow its playbook.

## About this repository

- Tests: `node --test`. Validation: `claude plugin validate .`
- Hook code is in scripts/, the rules text is in rules.md (Japanese: rules.ja.md), and files to place in new repositories are in templates/.
- Each document has a Japanese version next to it as `name.ja.md`. When you change a document, update both. Messages in scripts/ live in scripts/lib/messages.mjs, in English and Japanese; add every new message in both.
