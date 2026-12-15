# Development rules

The dev-rules plugin's hooks and CI enforce these rules. An operation that breaks them is stopped on the spot, with the reason.

1. At the start of any work, load the poteto-mode skill and follow its playbook. No exceptions, even for small tasks. Have subagents load poteto-mode first, too, before handing them work.
2. Present the design first and get human approval before implementing.
3. Start every piece of work from a GitHub issue. If there is none, open one first.
4. Branches: `{release}` is for releases only, and `{trunk}` is the integration branch. Work on a branch cut from `{trunk}` named `type/issue-number-short-name` (for example, `feat/12-login-form`). Never commit or push directly to `{trunk}` or `{release}`.
5. PRs target `{trunk}`. Write `Closes #number` in the body (`Refs #number` for a PR that does not close its issue). The only PR into `{release}` is a release PR from `{trunk}`, and a human merges it.
6. Merge with merge commits only (no squash or rebase). Merge only PRs whose CI is all green.
7. Pass lint and formatting. Do not skip git hooks with `--no-verify` or similar. When a hook fails, fix the cause.
8. Do not commit secrets such as keys or `.env`.
