# dev-rules

English | [日本語](README.ja.md)

An extension of [pstack](https://github.com/cursor/plugins/tree/main/pstack). It has three jobs:

- **Spec first.** A person approves the spec before implementation starts.
- **Consistency and traceability.** Specs are reviewed against each other, and each acceptance criterion links to a test.
- **Enforcement.** CI and hooks stop anyone from skipping those gates, and check a few Git rules.

How to design, write, refactor, debug and verify code is pstack's job. This repository holds the rules Claude reads ([rules.md](rules.md)), a Claude Code plugin with the hooks, and reusable CI workflows.

## Usage

### Once per Mac

```sh
claude plugin marketplace add aslan-company/dev-rules#main
claude plugin install dev-rules@aslan
```

Install pstack too, unless your Claude Code already has the `poteto-mode` skill:

```sh
claude plugin marketplace add cursor/plugins
claude plugin install pstack@cursor-plugins
```

After this, the following two things work automatically whenever you open Claude Code in any folder on this Mac. You do not need to call anything.

- At the start of each conversation and subagent, Claude reads the rules.
- Operations that break the rules (a commit on `develop`, a PR without `Closes`, and so on) are stopped on the spot, with the reason.

### Once per new project

Run `/dev-rules:init` in Claude Code. If you start a conversation in a repository that is not set up yet, Claude suggests it. It adds AGENTS.md, `.dev-rules.json`, CI, lefthook, and GitHub settings (such as turning off squash and rebase merges).

### Language

Set `"lang"` in `.dev-rules.json` to `"en"` (the default) or `"ja"`. It picks the language of the hook and CI messages, of the rules Claude reads (`rules.md` or `rules.ja.md`), and of the AI review's findings. Specs can be written in either keyword set, whatever `"lang"` says (see "Spec first"). CI job names are always in English.

### To change the rules

Open a PR in this repository. Once it is merged into `develop` and released to `main`, it reaches every Mac. If it does not arrive, run `claude plugin marketplace update aslan`.

## What it enforces

| Rule | Enforced by |
| --- | --- |
| Do not commit or push directly to `main` or `develop` | Hook, lefthook |
| Branch from `develop` as `type/issue-number-name` | Hook, CI |
| PRs target `develop` and include `Closes #number`; the issue exists and is open | Hook, CI |
| Merge commits only, only PRs with green CI, and a human merges into `main` | Hook, GitHub settings |
| Work in poteto-mode | Rules document only |
| Do not skip git hooks | Hook |
| Do not commit keys or `.env` | Hook, gitleaks in lefthook |
| Do not implement a feature before a human merges its spec PR | Rules document only |
| A spec PR (`spec/` branch) changes only spec documents, sets changed specs to 合意 (agreed), and reviews related specs | CI |
| An implementation PR does not rewrite specs (it only sets the state to 実装済み, implemented) | CI |
| Each acceptance criterion of an implemented spec has a test with its ID in the name | CI |
| A spec PR has no open findings from Claude's consistency check against the full spec set | CI (requires `CLAUDE_CODE_OAUTH_TOKEN`) |
| A `spec/` branch is pushed only after the local spec review passes for that tree | Hook, lefthook (a person may push with `DEV_RULES_SPEC_DECISION=1` to ask for a decision) |
| Only admins can dismiss a finding with `/spec-dismiss` | Hook (blocks Claude from writing it with gh, curl, or MCP tools), CI (counts only unedited comments by admins) |
| The glossary, domain notes, and ADRs are also changed on `spec/` branches | CI |
| A human merges spec PRs | Hook |

The merge rules apply to `gh pr merge`, to merges through GitHub's API (`gh api`, `curl`), to GitHub MCP tools, and to pstack's `merge-gate` script. When the hook cannot tell which PR a command merges, it stops the command. It reads the command line only, so it does not see a merge made inside another script.

Operations people do in the GitHub web UI (such as merging a PR with red CI) cannot be blocked without branch protection. Public repositories, and private ones on a paid GitHub plan, can make the CI checks required. Private repositories on GitHub Free cannot, so a red PR can still be merged there by hand.

### Outside Claude Code

The hooks run only in Claude Code. In another tool, such as Codex, or in a person's terminal:

| Rule | What still enforces it |
| --- | --- |
| Branch name, PR target, issue reference | CI |
| Spec format, contents of spec PRs, a test for each acceptance criterion, the AI review | CI |
| No direct push to `main` or `develop`, no `spec/` push without a local PASS, no secrets | lefthook, once it is installed |
| Merge commits only | GitHub settings |
| Merge only PRs with green CI | Nothing, unless branch protection requires the checks |
| A human merges spec PRs and PRs into `main`; only a person dismisses a finding | Nothing. `AGENTS.md` states the merge rule |
| Do not skip git hooks, branch from `develop` | Nothing. `AGENTS.md` states the branch rule |

## Spec first

In a repository whose `.dev-rules.json` has `"spec": true`, specs are merged first and the implementation comes after.

`scripts/spec-check.mjs` reads the spec format. A spec uses either the English or the Japanese keyword set, in any repository; mixing the two in one spec is an error. The templates show the format: [_template.md](templates/docs/specs/_template.md) (English) and [_template.ja.md](templates/docs/specs/_template.ja.md) (Japanese).

| English | Japanese |
| --- | --- |
| `- Status:` Draft, Agreed, Implemented | `- 状態:` 草案, 合意, 実装済み |
| `- Version:` | `- 版:` |
| `- Prefix:` | `- 接頭辞:` |
| `- Related specs:` (None when there are none) | `- 関わる仕様:` (なし) |
| `## Acceptance criteria`, `## Test data`, `## Non-functional requirements` | `## 受け入れ条件`, `## テストデータ`, `## 非機能の条件` |
| Columns ID, Kind, Precondition, Action, Expected result, Test | ID, 種別, 前提条件, 操作, 期待結果, テスト |
| Kind Normal, Error, Boundary, Permission | 正常, 異常, 境界値, 権限 |
| Test E2E, API, Unit, Manual | E2E, API, 単体, 手動 |
| `No impact: file-name reason` | `影響なし: ファイル名 理由` |

A translation beside a spec, such as `booking.ja.md`, is not a spec: it is not checked and the AI review does not read it.

1. Write specs in `docs/specs/`, one file per feature. Status is Draft, Agreed, or Implemented. Related specs lists the file names of specs this one depends on or affects.
2. Open a spec PR from a `spec/issue-number-name` branch. It may change only `docs/specs`, `docs/domain`, `docs/adr`, and `docs/glossary.md`. Set each changed spec to Agreed. Either update related specs in the same PR, or write `No impact: file-name reason` in the change memo `docs/specs/changes/<issue-number>.md`, where people's decisions for this spec PR also go. Change a spec's version whenever you change more than its status. A human merges it.
3. An implementation PR does not rewrite specs. Put the acceptance criterion ID (such as `BOOK-01`) in the test name. When you set the status to Implemented, CI fails unless every automated ID has a test.
4. Before pushing a `spec/` branch, run the local review: `node <dev-rules>/scripts/spec-review.mjs --local`, where `<dev-rules>` is a clone of dev-rules or the plugin's folder. It records its result for the current tree in `.git/dev-rules/`, and the hook (for Claude) and lefthook (for people) push a `spec/` branch only when that result is PASS. When a person's decision is needed, the person pushes with `DEV_RULES_SPEC_DECISION=1` and opens the PR as a draft; Claude cannot.
5. On a spec PR, the CI job "1 Spec consistency (AI)" runs the same review on the merge commit. It asks Claude Code (`claude -p`, claude-opus-5-5, no tools) twice: once for the quality of each changed spec with the glossary, and once for consistency and impact across the whole spec set (`docs/specs`, `docs/domain`, `docs/adr`, `docs/glossary.md`) with the diff and the change memo. The prompts are in [prompts/](prompts). The result is one of PASS, FAIL (findings or fixes remain), NEEDS_DECISION (a person must choose), INCONCLUSIVE (the AI did not read every document it was given), or ERROR, and only PASS is green. Each fix quotes the original text and gives the replacement; a fix whose original is not in the file is dropped, and an AUTO_FIX is downgraded to APPROVAL_REQUIRED unless its evidence quotes the diff or the change memo. When a finding is wrong, a repository admin comments `/spec-dismiss F-number reason` on the PR, which dismisses it and reruns the check. A dismissal lapses once the passage it pointed at changes. If nothing the review depends on has changed (the spec set, diff, change memo, model, prompts, dismissals, and `lang`), the previous PASS, FAIL, or NEEDS_DECISION is reused without asking Claude again and recorded under the new merge commit; an ERROR or INCONCLUSIVE is asked again.
6. Every Monday at 9:00 JST, "Full spec review (AI)" reviews the whole spec set on the trunk and opens an issue labeled `spec-conflict` for its findings, listing the specs named in them and the specs linked to those. Admins dismiss false findings with `/spec-dismiss` on that issue.

Claude writes with the person's GitHub account, so CI cannot tell Claude's comments from the person's. Only the plugin's hook stops Claude from writing `/spec-dismiss`. A tool the hook does not reach, such as a browser, cannot be stopped, so this relies on the agreement that people decide which findings to dismiss.

The review runs Claude Code on a subscription. Create a token with `claude setup-token` (valid for one year) and register it as the Actions secret `CLAUDE_CODE_OAUTH_TOKEN` in the repository. There is no separate API charge, but it uses the usage limits of the subscription of the person who created the token, and each review reads the whole spec set. The token is tied to that person, so for a shared organization it is better to switch to an API key. Passing a subscription token directly to Anthropic's SDK or API is not allowed by the terms, so it goes through the Claude Code CLI.

The CI job "0 Spec rules" checks the format and the per-PR rules. Locally, running dev-rules' `scripts/spec-check.mjs` inside the repository gives the same result.

## Choosing the CI runner

The CI jobs run on `ubuntu-latest` by default. To run them on another runner, set the repository's Actions variable `CI_RUNNER` to its label, such as `blacksmith-2vcpu-ubuntu-2404`. The templates pass it to the reusable workflows as the `runner` input. Delete the variable to go back to `ubuntu-latest`. This helps when a private repository has used up the organization's included GitHub Actions minutes.

## Development

```sh
node --test
claude plugin validate .
```

dev-rules itself is developed spec first (`"spec": true` in `.dev-rules.json`). Its specs are in `docs/specs/`, and on dev-rules PRs, "0 Spec rules" and "1 Spec consistency (AI)" run with that PR's own scripts (`pr-rules-self.yml`, `spec-review-self.yml`).
