// Every message the hooks, the checks and the review show, in each language a repository can pick with "lang".
// Both languages have the same keys; test/messages.test.mjs keeps them in step.
export const LANGS = ["en", "ja"];

const en = {
  // Hooks: why a tool call is stopped.
  skipHooksEnv: () => "Do not skip git hooks with LEFTHOOK=0 or LEFTHOOK_EXCLUDE. If a hook fails, fix the cause and try again.",
  hooksPath: () => "Do not change core.hooksPath to skip git hooks.",
  noVerify: () => "Do not skip git hooks (lint and tests) with --no-verify. If a hook fails, fix the cause and try again.",
  addForce: () => "Do not use git add -f: it ignores .gitignore, so keys or .env could end up in a commit.",
  secretFile: (file) => `${file} holds keys or secrets. Keep it out of commits and add it to .gitignore.`,
  commitOnProtected: (branch, trunk) =>
    `Do not commit directly on ${branch}. Open an issue and cut a work branch from ${trunk} (for example: git switch -c feat/12-short-name origin/${trunk}).`,
  pushToProtected: (target, trunk) =>
    `Do not push directly to ${target ?? "every branch"}. Push a work branch and open a PR into ${trunk}.`,
  branchName: (name, types) =>
    `Name the branch ${name} as "type/issue-number-short-name" (for example: feat/12-login-form). The type is one of ${types.join(", ")}. If there is no issue yet, open one first with gh issue create.`,
  branchStart: (trunk, name) => `Cut work branches from ${trunk} (for example: git fetch origin && git switch -c ${name} origin/${trunk}).`,
  prBase: (trunk, release) => `Target the PR at --base ${trunk}. The only PR into ${release} is a release PR from ${trunk}.`,
  prBranch: (head) => `Name the PR branch ${head} as "type/issue-number-short-name".`,
  prIssueRef: () =>
    'Name this work\'s issue in the PR body as "Closes #number" ("Refs #number" for a release or a partial step). Pass the body with --body or --body-file <file>. If there is no issue, open one first.',
  mergeCommitOnly: () => "Merge with a merge commit only. Use --merge.",
  noAdminAuto: () => "Do not use --admin or --auto. Merge once you have seen CI turn green.",
  mergeUnchecked: () =>
    "Merge with gh pr merge <number> --merge, or with gh api and the PR's number. The rules cannot check the PR when it is merged this way. A person merges spec PRs and releases.",
  prUnreadable: () => "Could not read the PR to merge. Check its base and CI with gh pr view, then try again.",
  releaseByHuman: (release) => `A person merges PRs into ${release} (releases). Do not merge it; ask a person to.`,
  specPushNeedsPass: () =>
    "Run the local spec review first (node <dev-rules>/scripts/spec-review.mjs --local) and fix its findings. A spec/ branch is pushed only once the review passes for the tree you push. If a person's decision is needed, ask the person: only they push with DEV_RULES_SPEC_DECISION=1.",
  specDecisionByHuman: () =>
    "Only a person pushes with DEV_RULES_SPEC_DECISION=1. Show the person the findings and what needs deciding, and let them push and open the PR as a draft.",
  specByHuman: () => "A person merges spec PRs (the merge is the agreement on the spec). Do not merge it; ask a person to.",
  ciNotRun: () => "CI has not run on this PR yet. Merge once CI is green.",
  ciNotGreen: (names) => `CI is not green (${names.join(", ")}). Check with gh pr checks and merge once everything is green.`,
  keepHooks: () => "Do not write settings that turn off the rules' hooks. To change the rules, open a PR in the dev-rules repository.",
  potetoOff: () => "Do not turn off potetoMode. Talk to a person if it needs to change.",
  poteto: () =>
    "In this repository, load the poteto-mode skill and follow its playbook before working. Call poteto-mode with the Skill tool, then try again.",
  brokenRepo: (error, file) => `${error}. Until ${file} is fixed, commit, push, and creating or merging PRs are blocked.`,
  dismiss: () =>
    "Only a person may dismiss a spec finding with /spec-dismiss. If you think a finding is wrong, ask a person, with your reason. If it is right, fix the spec.",

  // Start of a conversation.
  subagent: () => "You are a subagent. Before working, read the poteto-mode skill's SKILL.md and follow its steps.",
  brokenNote: (error) => `${error}. Fix this first. Until then, commit, push, and creating or merging PRs are blocked.`,
  unmanaged: () =>
    "This repository has no rules setup (.dev-rules.json) yet. Before starting work, suggest to the person that they set it up with /dev-rules:init.",
  notGit: () => "When starting a new project, create the git repository and then set up the rules with /dev-rules:init.",

  // Settings.
  badJson: (where, message) => `Cannot read ${where} as JSON: ${message}`,
  badShape: (where) =>
    `${where} has the wrong shape (trunk and release are strings, branchTypes is an array of lowercase words, potetoMode is true or false, lang is "en" or "ja", and spec has dir and testFile as strings and paths and testDirs as arrays of strings)`,
  notGitRepo: () => "Run this inside a git repository",
  noMergeBase: (base) => `Cannot find a common ancestor of ${base} and the current commit (fetch ${base} with git fetch)`,

  // Spec form. v is the keyword set the spec is written in.
  badState: (v) => `Set "- ${v.status}:" to one of ${v.states.join(", ")}`,
  badPrefix: (v) => `Write an uppercase prefix in "- ${v.prefix}:"`,
  noVersion: (v) => `"- ${v.version}:" is missing`,
  noRelated: (v) => `"- ${v.related}:" is missing (write "${v.none}" when there are none)`,
  noHeading: (v, heading) => `The "## ${heading}" heading is missing (write "${v.none}" when it is empty)`,
  emptyHeading: (v, heading) => `"## ${heading}" is empty (write "${v.none}" when it is empty)`,
  noAcceptance: (v) => `The "## ${v.acceptance}" heading is missing`,
  badColumns: (v) => `Make the acceptance table's columns "${v.columns.join(" | ")}"`,
  mixed: (v, other) => `Write a spec in one keyword set: it uses "- ${v.status}:" but also ${other} keywords`,
  relatedSelf: (v) => `"- ${v.related}:" names the spec itself`,
  relatedMissing: (v, name) => `"- ${v.related}:" names ${name}, which is not a spec`,
  badId: (id, prefix) => `${id}: write the ID as ${prefix}-01`,
  duplicateId: (id, path) => `${id}: duplicates ${path}`,
  badKind: (v, id, kind) => `${id}: kind "${kind}" must be one of ${Object.keys(v.kinds).join(", ")}`,
  badMethod: (v, id, method) => `${id}: test "${method}" must be one of ${Object.keys(v.methods).join(", ")}`,
  noRows: () => "The acceptance table has no rows",
  emptyCell: (id, column) => `${id}: fill in "${column}"`,
  needErrorRow: (v) => `Add at least one ${v.kindName.error} or ${v.kindName.boundary} row`,
  needPermissionRow: (v) => `Add at least one ${v.kindName.permission} row`,
  noTest: (id) => `${id}: no test has this ID in its name`,
  unknownTestId: (id) => `${id}: a test names this ID, but no spec has it`,

  // What a pull request may change.
  specPrPaths: (paths) =>
    `A spec PR may change only ${paths.join(", ")}. Change code and tests in an implementation PR after the spec is merged`,
  specPrAgreed: (v) => `Set the state of a spec changed in a spec PR to "${v.stateName.agreed}". The merge is the agreement`,
  specPrRelated: (other, memo) =>
    `Review the related spec ${other} in this PR too. If it needs no change, write "No impact: ${other} reason" in the change memo ${memo}`,
  specPrVersion: (v) => `This PR changes the spec beyond its state line, so change "- ${v.version}:" too`,
  aroundSpecs: () =>
    "Change the documents around the specs (glossary, domain notes, ADRs, and so on) in a PR from a spec/ branch too. That is where they are checked against the whole spec set",
  specAdded: () => "Add specs in a PR from a spec/ branch",
  specDeleted: () => "Delete specs in a PR from a spec/ branch",
  specRewritten: () =>
    'An implementation PR cannot rewrite specs (the only allowed change is setting the state to implemented). If the spec does not fit the implementation, stop implementing and fix the spec on a spec/ branch',
  badTransition: (from, to, v) =>
    `The only state change an implementation PR may make is from "${v.stateName.agreed}" to "${v.stateName.implemented}" (here it is from "${from}" to "${to}")`,

  // spec-check.
  specCheckOff: (file) => `spec-check: ${file} has no spec setting, so specs are not checked`,
  prKind: { spec: "spec", release: "release", work: "implementation" },
  specCheckPr: (label, count) => `spec-check: checking the ${count} changed files of this ${label} PR`,
  specCheckSummary: (specs, errors, warnings) => `spec-check: ${specs} specs, ${errors} errors, ${warnings} warnings`,

  // spec-review.
  specReviewOff: () => "spec-review: .dev-rules.json has no spec setting, so the spec consistency check does not run",
  noToken: () =>
    "CLAUDE_CODE_OAUTH_TOKEN is missing. Register the token made with claude setup-token under the repository's Settings → Secrets and variables → Actions",
  cannotStart: (message) => `Could not start Claude Code: ${message}`,
  noAnswer: (message) => `The Claude Code review returned no answer: ${message}`,
  dryRun: (docs, chars, dismissed) => `spec-review: ${docs} documents, ${chars} characters of diff, ${dismissed} dismissed findings`,
};

const ja = {
  skipHooksEnv: () => "LEFTHOOK=0 や LEFTHOOK_EXCLUDE で git フックを飛ばさないでください。フックが落ちたら、原因を直してからやり直してください。",
  hooksPath: () => "core.hooksPath を変えて git フックを飛ばさないでください。",
  noVerify: () => "--no-verify で git フック（リントやテスト）を飛ばさないでください。フックが落ちたら、原因を直してからやり直してください。",
  addForce: () => "git add -f は .gitignore を無視するので使わないでください。鍵や .env がコミットに入るおそれがあります。",
  secretFile: (file) => `${file} は鍵や秘密情報が入るファイルなので、コミットに入れないでください。.gitignore に足してください。`,
  commitOnProtected: (branch, trunk) =>
    `${branch} の上で直接コミットしないでください。issue を立て、${trunk} から作業ブランチを切ってください（例: git switch -c feat/12-short-name origin/${trunk}）。`,
  pushToProtected: (target, trunk) => `${target ?? "すべてのブランチ"} へ直接 push しないでください。作業ブランチを push し、${trunk} への PR にしてください。`,
  branchName: (name, types) =>
    `ブランチ名 ${name} は「種類/issue番号-短い名前」にしてください（例: feat/12-login-form）。種類は ${types.join(", ")} のどれかです。issue がなければ先に gh issue create で立ててください。`,
  branchStart: (trunk, name) => `作業ブランチは ${trunk} から切ってください（例: git fetch origin && git switch -c ${name} origin/${trunk}）。`,
  prBase: (trunk, release) => `PR の行き先は --base ${trunk} にしてください。${release} へは ${trunk} からのリリースの PR だけです。`,
  prBranch: (head) => `PR のブランチ ${head} は「種類/issue番号-短い名前」にしてください。`,
  prIssueRef: () =>
    "PR の本文に、この作業の issue を「Closes #番号」で書いてください（リリースや途中の分割なら「Refs #番号」）。本文は --body か --body-file <ファイル> で渡してください。issue がなければ先に立ててください。",
  mergeCommitOnly: () => "マージはマージコミットだけです。--merge を使ってください。",
  noAdminAuto: () => "--admin と --auto は使わないでください。CI が緑になったのを確かめてからマージしてください。",
  mergeUnchecked: () =>
    "マージは gh pr merge <番号> --merge か、PR の番号を付けた gh api で行ってください。この方法では、規約が PR の状態を確かめられません。仕様の PR とリリースは人がマージします。",
  prUnreadable: () => "マージする PR の状態を読めませんでした。gh pr view で行き先と CI を確かめてから、もう一度試してください。",
  releaseByHuman: (release) => `${release} への PR（リリース）は人がマージします。Claude はマージせず、人に頼んでください。`,
  specPushNeedsPass: () =>
    "先に手元の仕様のレビュー（node <dev-rules>/scripts/spec-review.mjs --local）を走らせ、指摘を直してください。spec/ のブランチは、push するツリーでレビューが PASS してから push します。人の判断が要る時は人に頼んでください。DEV_RULES_SPEC_DECISION=1 を付けて push できるのは人だけです。",
  specDecisionByHuman: () =>
    "DEV_RULES_SPEC_DECISION=1 を付けた push は人だけが行います。指摘と決めることを人に見せ、人に push と Draft の PR を頼んでください。",
  specByHuman: () => "仕様の PR は人がマージします（マージが仕様の合意になるため）。Claude はマージせず、人に頼んでください。",
  ciNotRun: () => "この PR の CI がまだ動いていません。CI が緑になってからマージしてください。",
  ciNotGreen: (names) => `CI が緑ではありません（${names.join("、")}）。gh pr checks で確かめ、全部緑になってからマージしてください。`,
  keepHooks: () => "規約のフックを切る設定は書かないでください。規約を変えたい時は dev-rules リポジトリに PR を出してください。",
  potetoOff: () => "potetoMode を切らないでください。変えたい時は人に相談してください。",
  poteto: () =>
    "このリポジトリでは、作業の前に poteto-mode スキルを読み込み、その手順書（playbook）に沿って進める決まりです。Skill ツールで poteto-mode を呼んでから、もう一度試してください。",
  brokenRepo: (error, file) => `${error}。${file} を直すまで、commit、push、PR の作成とマージはできません。`,
  dismiss: () =>
    "/spec-dismiss で仕様の指摘を外せるのは人だけです。指摘が誤りだと思う時は、理由を添えて人に頼んでください。指摘が正しい時は仕様を直してください。",

  subagent: () => "あなたはサブエージェントです。作業の前に poteto-mode スキルの SKILL.md を読み、その手順に沿ってください。",
  brokenNote: (error) => `${error}。最初にこれを直してください。直すまで commit、push、PR の作成とマージは止まります。`,
  unmanaged: () =>
    "このリポジトリには、まだ規約の準備（.dev-rules.json）がありません。作業を始める前に、/dev-rules:init で準備することを人に提案してください。",
  notGit: () => "新しいプロジェクトを始める時は、git リポジトリを作ったあとに /dev-rules:init で規約の準備をしてください。",

  badJson: (where, message) => `${where} を JSON として読めません: ${message}`,
  badShape: (where) =>
    `${where} の形が違います（trunk と release は文字列、branchTypes は小文字の英字の配列、potetoMode は true か false、lang は "en" か "ja"、spec は dir・testFile が文字列で paths・testDirs が文字列の配列）`,
  notGitRepo: () => "git リポジトリの中で実行してください",
  noMergeBase: (base) => `${base} と今のコミットの共通の祖先が見つかりません（git fetch で ${base} を取ってきてください）`,

  badState: (v) => `「- ${v.status}:」は ${v.states.join("・")} のどれかにしてください`,
  badPrefix: (v) => `「- ${v.prefix}:」に英大文字の接頭辞を書いてください`,
  noVersion: (v) => `「- ${v.version}:」がありません`,
  noRelated: (v) => `「- ${v.related}:」がありません（ない時は「${v.none}」と書く）`,
  noHeading: (v, heading) => `「## ${heading}」の見出しがありません（中身がない時は「${v.none}」と書く）`,
  emptyHeading: (v, heading) => `「## ${heading}」が空です（中身がない時は「${v.none}」と書く）`,
  noAcceptance: (v) => `「## ${v.acceptance}」の見出しがありません`,
  badColumns: (v) => `受け入れ条件の表の列は「${v.columns.join("｜")}」にしてください`,
  mixed: (v, other) => `仕様は 1 つの組の言葉で書いてください（「- ${v.status}:」を使っているのに、${other}の組の言葉も混ざっています）`,
  relatedSelf: (v) => `「- ${v.related}:」に自分自身が入っています`,
  relatedMissing: (v, name) => `「- ${v.related}:」の ${name} という仕様がありません`,
  badId: (id, prefix) => `${id}: ID は ${prefix}-01 の形にしてください`,
  duplicateId: (id, path) => `${id}: ${path} と重複しています`,
  badKind: (v, id, kind) => `${id}: 種別「${kind}」は ${Object.keys(v.kinds).join("・")} のどれかにしてください`,
  badMethod: (v, id, method) => `${id}: テスト「${method}」は ${Object.keys(v.methods).join("・")} のどれかにしてください`,
  noRows: () => "受け入れ条件の行がありません",
  emptyCell: (id, column) => `${id}: 「${column}」が空です`,
  needErrorRow: (v) => `${v.kindName.error}か${v.kindName.boundary}の行が1つ以上必要です`,
  needPermissionRow: (v) => `${v.kindName.permission}の行が1つ以上必要です`,
  noTest: (id) => `${id}: この ID を名前に持つテストがありません`,
  unknownTestId: (id) => `${id}: テストの名前にある ID がどの仕様にもありません`,

  specPrPaths: (paths) =>
    `仕様の PR で変えてよいのは ${paths.join("、")} だけです。コードやテストは、仕様をマージした後の実装の PR で変えてください`,
  specPrAgreed: (v) => `仕様の PR で変えた仕様は、状態を「${v.stateName.agreed}」にしてください。マージが合意になります`,
  specPrRelated: (other, memo) =>
    `関わる仕様 ${other} を一緒に見直してください。直す必要がなければ、変更メモ ${memo} に「影響なし: ${other} 理由」と書いてください`,
  specPrVersion: (v) => `状態の行のほかも変えたので、「- ${v.version}:」も変えてください`,
  aroundSpecs: () =>
    "仕様のまわりの文書（用語集、ドメインの説明、ADR など）も、spec/ のブランチの PR で変えてください。そこで仕様一式との突き合わせを受けます",
  specAdded: () => "仕様の追加は spec/ のブランチの PR で行ってください",
  specDeleted: () => "仕様の削除は spec/ のブランチの PR で行ってください",
  specRewritten: () =>
    "実装の PR では仕様を書き換えられません（変えてよいのは状態を「実装済み」にすることだけ）。仕様が実装と合わない時は、実装を止めて spec/ のブランチで仕様を直してください",
  badTransition: (from, to, v) =>
    `実装の PR で変えてよい状態は「${v.stateName.agreed}」から「${v.stateName.implemented}」だけです（今は「${from}」から「${to}」）`,

  specCheckOff: (file) => `spec-check: ${file} に spec がないので、仕様の確認はしません`,
  prKind: { spec: "仕様", release: "リリース", work: "実装" },
  specCheckPr: (label, count) => `spec-check: ${label}の PR として、変えたファイル ${count} 件を確かめます`,
  specCheckSummary: (specs, errors, warnings) => `spec-check: 仕様 ${specs} 件、エラー ${errors} 件、警告 ${warnings} 件`,

  specReviewOff: () => "spec-review: .dev-rules.json に spec がないので、仕様の整合チェックはしません",
  noToken: () =>
    "CLAUDE_CODE_OAUTH_TOKEN がありません。claude setup-token で作ったトークンを、リポジトリの Settings → Secrets and variables → Actions に登録してください",
  cannotStart: (message) => `Claude Code を起動できませんでした: ${message}`,
  noAnswer: (message) => `Claude Code のレビューが答えを返しませんでした: ${message}`,
  dryRun: (docs, chars, dismissed) => `spec-review: 文書 ${docs} 件、差分 ${chars} 文字、外した指摘 ${dismissed} 件`,
};

export const MESSAGES = { en, ja };

export function say(lang) {
  return MESSAGES[lang] ?? en;
}
