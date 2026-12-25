import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { DEFAULTS, SPEC_DEFAULTS } from "../scripts/lib/repo.mjs";
import { decide } from "../scripts/lib/rules.mjs";

const POTETO = '{"type":"tool_use","name":"Skill","input":{"skill":"poteto-mode"}}';

function run(tool, input, { branch = "feat/12-login", state = "managed", transcript = POTETO, marked = [], pr = null, agent, config = DEFAULTS, local = null } = {}) {
  const event = { tool_name: tool, tool_input: input, cwd: "/repo", session_id: "s1", transcript_path: "/t.jsonl", agent_id: agent };
  return decide(event, {
    readRepo: () => (state === "not-git" ? { state } : { state, root: "/repo", branch, config }),
    lookupPullRequest: () => pr,
    readTranscript: () => transcript,
    potetoMarked: (sessionId) => marked.includes(sessionId),
    localReview: () => local,
  });
}

const bash = (command, opts) => run("Bash", { command }, opts);
const rule = (verdict) => verdict?.rule ?? null;

describe("protected branches", () => {
  test("commit on develop or main is stopped", () => {
    assert.equal(rule(bash("git commit -m x", { branch: "develop" })), "no-commit-on-protected-branch");
    assert.equal(rule(bash("git add . && git commit -m x", { branch: "main" })), "no-commit-on-protected-branch");
  });
  test("commit on a work branch passes", () => {
    assert.equal(bash("git commit -m 'feat: x'"), null);
  });
  test("push to develop in any spelling is stopped", () => {
    for (const cmd of [
      "git push origin develop",
      "git push origin HEAD:develop",
      "git push origin +feat/12-login:refs/heads/develop",
      "git push --all",
      "git -C /repo push origin main",
    ]) {
      assert.equal(rule(bash(cmd)), "no-push-to-protected-branch", cmd);
    }
  });
  test("bare push from develop is stopped", () => {
    assert.equal(rule(bash("git push", { branch: "develop" })), "no-push-to-protected-branch");
  });
  test("push of a work branch passes", () => {
    assert.equal(bash("git push -u origin feat/12-login"), null);
    assert.equal(bash("git push"), null);
  });
});

describe("branch creation", () => {
  test("name without an issue number is stopped", () => {
    assert.equal(rule(bash("git switch -c login origin/develop")), "branch-from-issue-and-trunk");
    assert.equal(rule(bash("git checkout -b feat/login develop")), "branch-from-issue-and-trunk");
    assert.equal(rule(bash("git switch -c Feat/12-Login origin/develop")), "branch-from-issue-and-trunk");
  });
  test("branch cut from somewhere other than develop is stopped", () => {
    assert.equal(rule(bash("git switch -c feat/12-login origin/main")), "branch-from-issue-and-trunk");
    assert.equal(rule(bash("git switch -c feat/12-login", { branch: "feat/9-other" })), "branch-from-issue-and-trunk");
  });
  test("numbered branch from develop passes", () => {
    assert.equal(bash("git fetch origin && git switch -c feat/12-login origin/develop"), null);
    assert.equal(bash("git checkout -b fix/3-typo", { branch: "develop" }), null);
    assert.equal(bash("git worktree add -b docs/40-readme ../wt origin/develop"), null);
  });
  test("switching to an existing branch is not creation", () => {
    assert.equal(bash("git switch develop"), null);
    assert.equal(bash("git branch -d feat/1-old"), null);
  });
});

describe("skipping hooks", () => {
  test("--no-verify, commit -n and LEFTHOOK=0 are stopped", () => {
    assert.equal(rule(bash("git commit --no-verify -m x")), "no-skipping-hooks");
    assert.equal(rule(bash("git commit -n -m x")), "no-skipping-hooks");
    assert.equal(rule(bash("git push --no-verify")), "no-skipping-hooks");
    assert.equal(rule(bash("LEFTHOOK=0 git commit -m x")), "no-skipping-hooks");
    assert.equal(rule(bash("export LEFTHOOK=0; git push")), "no-skipping-hooks");
    assert.equal(rule(bash("git -c core.hooksPath=/dev/null commit -m x")), "no-skipping-hooks");
  });
  test("push -n is a dry run and passes", () => {
    assert.equal(bash("git push -n origin feat/12-login"), null);
  });
  test("applies before the repository is set up", () => {
    assert.equal(rule(bash("git commit --no-verify -m x", { state: "unmanaged", branch: "main" })), "no-skipping-hooks");
  });
});

describe("secret files", () => {
  test("adding .env or a key is stopped", () => {
    assert.equal(rule(bash("git add .env")), "no-secret-files");
    assert.equal(rule(bash("git add config/server.pem")), "no-secret-files");
    assert.equal(rule(bash("git add -f dist")), "no-secret-files");
  });
  test(".env.example passes", () => {
    assert.equal(bash("git add .env.example README.md"), null);
  });
});

describe("pull requests", () => {
  const body = "Closes #12";
  test("PR without an issue reference is stopped", () => {
    assert.equal(rule(bash('gh pr create --base develop --title t --body "fix"')), "pull-request-into-trunk-with-issue");
    assert.equal(rule(bash("gh pr create --base develop --fill")), "pull-request-into-trunk-with-issue");
  });
  test("PR into main from a work branch is stopped", () => {
    assert.equal(rule(bash(`gh pr create --base main --title t --body "${body}"`)), "pull-request-into-trunk-with-issue");
  });
  test("PR without --base is stopped", () => {
    assert.equal(rule(bash(`gh pr create --title t --body "${body}"`)), "pull-request-into-trunk-with-issue");
  });
  test("PR into develop with Closes passes, body inline or from a file", () => {
    assert.equal(bash(`gh pr create --base develop --title t --body "${body}"`), null);
    const dir = mkdtempSync(join(tmpdir(), "dev-rules-"));
    writeFileSync(join(dir, "body.md"), "やること\n\nCloses #12\n");
    assert.equal(bash(`cd ${dir} && gh pr create --base develop --title t --body-file body.md`), null);
  });
  test("release PR develop to main with Refs passes", () => {
    assert.equal(bash('gh pr create --base main --head develop --title "release: x" --body "Refs #25"'), null);
  });
});

describe("merging", () => {
  const green = { baseRefName: "develop", statusCheckRollup: [{ name: "ci", conclusion: "SUCCESS" }] };
  test("squash and rebase are stopped", () => {
    assert.equal(rule(bash("gh pr merge 12 --squash", { pr: green })), "merge-only-green-with-merge-commit");
    assert.equal(rule(bash("gh pr merge 12 -r", { pr: green })), "merge-only-green-with-merge-commit");
  });
  test("red, running or missing CI is stopped", () => {
    const red = { ...green, statusCheckRollup: [{ name: "ci", conclusion: "FAILURE" }] };
    const running = { ...green, statusCheckRollup: [{ name: "ci", conclusion: "", status: "IN_PROGRESS" }] };
    const none = { ...green, statusCheckRollup: [] };
    for (const pr of [red, running, none]) {
      assert.equal(rule(bash("gh pr merge 12 --merge", { pr })), "merge-only-green-with-merge-commit");
    }
  });
  test("release PR into main is left to a person", () => {
    const release = { ...green, baseRefName: "main" };
    assert.equal(rule(bash("gh pr merge 22 --merge", { pr: release })), "merge-only-green-with-merge-commit");
  });
  test("spec PR is left to a person, since merging it is the agreement", () => {
    const spec = { ...green, headRefName: "spec/30-booking" };
    const config = { ...DEFAULTS, lang: "ja", spec: SPEC_DEFAULTS };
    assert.match(bash("gh pr merge 30 --merge", { pr: spec, config }).reason, /仕様の PR は人が/);
    assert.equal(bash("gh pr merge 30 --merge", { pr: spec }), null);
  });
  test("green PR into develop with a merge commit passes", () => {
    assert.equal(bash("gh pr merge 12 --merge --delete-branch", { pr: green }), null);
  });
});

describe("poteto-mode first", () => {
  test("editing before loading poteto-mode is stopped", () => {
    assert.equal(rule(run("Edit", { file_path: "/repo/a.ts", new_string: "x" }, { transcript: "" })), "poteto-mode-first");
    assert.equal(rule(bash("git commit -m x", { transcript: "" })), "poteto-mode-first");
  });
  test("a typed /poteto-mode counts as loaded", () => {
    const typed = "<command-name>/poteto-mode</command-name>";
    assert.equal(run("Write", { file_path: "/repo/a.ts", content: "x" }, { transcript: typed }), null);
  });
  test("subagents are briefed at start instead of checked", () => {
    assert.equal(run("Edit", { file_path: "/repo/a.ts", new_string: "x" }, { transcript: "", agent: "a1" }), null);
  });
  test("outside a managed repository nothing is required", () => {
    assert.equal(run("Edit", { file_path: "/tmp/a.ts", new_string: "x" }, { transcript: "", state: "unmanaged" }), null);
  });
  test("without a transcript file, the session's recorded load counts", () => {
    assert.equal(bash("git commit -m x", { transcript: null, marked: ["s1"] }), null);
    assert.equal(run("Edit", { file_path: "/repo/a.ts", new_string: "x" }, { transcript: null, marked: ["s1"] }), null);
  });
  test("without a transcript file or a record for this session, commits are stopped", () => {
    assert.equal(rule(bash("git commit -m x", { transcript: null })), "poteto-mode-first");
    assert.equal(rule(bash("git commit -m x", { transcript: null, marked: ["other-session"] })), "poteto-mode-first");
  });
});

describe("keeping the rules on", () => {
  test("turning hooks or the plugin off is stopped", () => {
    const off = { file_path: "/repo/.claude/settings.json", content: '{ "disableAllHooks": true }' };
    assert.equal(rule(run("Write", off)), "keep-rules-on");
    const disabled = { file_path: "/repo/.claude/settings.json", new_string: '"dev-rules@aslan": false' };
    assert.equal(rule(run("Edit", disabled)), "keep-rules-on");
  });
});

describe("shell reading", () => {
  test("words inside quotes are not commands", () => {
    assert.equal(bash('echo "git push origin develop"', { branch: "develop" }), null);
  });
  test("a heredoc commit message does not hide the commit", () => {
    assert.equal(rule(bash("git commit -m \"$(cat <<'EOF'\nfeat: x\nEOF\n)\"", { branch: "develop" })), "no-commit-on-protected-branch");
  });
});

describe("review findings", () => {
  test("the branch a command line switches to is the one later commands run on", () => {
    const createThenCommit = "git switch -c feat/12-login origin/develop && git add -A && git commit -m 'feat: x'";
    assert.equal(bash(createThenCommit, { branch: "develop" }), null);
    assert.equal(bash("git checkout develop && git pull && git checkout -b feat/13-next", { branch: "feat/12-login" }), null);
    const createPushPr =
      "git switch -c feat/12-login origin/develop && git push -u origin feat/12-login && gh pr create --base develop --title t --body 'Closes #12'";
    assert.equal(bash(createPushPr, { branch: "develop" }), null);
    assert.equal(rule(bash("git switch develop && git merge --no-ff feat/12-login && git push")), "no-push-to-protected-branch");
    assert.equal(rule(bash("git checkout main && git commit -am 'hotfix'")), "no-commit-on-protected-branch");
  });

  test("a broken .dev-rules.json stops publishing but still allows fixing it", () => {
    const broken = (command) =>
      decide(
        { tool_name: "Bash", tool_input: { command }, cwd: "/repo", transcript_path: "/t" },
        {
          readRepo: () => {
            throw new Error(".dev-rules.json を JSON として読めません");
          },
          lookupPullRequest: () => null,
          readTranscript: () => POTETO,
        },
      );
    assert.equal(rule(broken("git commit -m x")), "readable-config");
    assert.equal(rule(broken("git push origin main --no-verify")), "readable-config");
    assert.equal(broken("git checkout -- .dev-rules.json"), null);
  });

  test("a PR body from a heredoc keeps quoted phrases and the Closes line", () => {
    const cmd =
      'gh pr create --base develop --title "feat: x" --body "$(cat <<\'EOF\'\n## Summary\n- Show "not found" message\n\nCloses #12\nEOF\n)"';
    assert.equal(bash(cmd), null);
    assert.equal(bash("gh pr create --base develop --title t --body-file - <<'EOF'\nCloses #12\nEOF"), null);
  });

  test("heredoc bodies are not commands, and an apostrophe in one hides nothing", () => {
    assert.equal(bash("git commit -F - <<'EOF'\ndocs: rules\n\ngit push origin main is stopped\nEOF"), null);
    assert.equal(bash("cat > /tmp/notes.md <<'EOF'\ngit push origin main\nEOF"), null);
    assert.equal(rule(bash("cat > /tmp/body.md <<'EOF'\nDon't merge yet\nEOF\ngit push origin develop")), "no-push-to-protected-branch");
  });

  test("redirections are not arguments", () => {
    assert.equal(bash("git switch -c feat/12-login 2>&1 | tail -2", { branch: "develop" }), null);
    const green = { baseRefName: "develop", statusCheckRollup: [{ name: "ci", conclusion: "SUCCESS" }] };
    assert.equal(bash("gh pr merge --merge 2>&1 | tail -3", { pr: green }), null);
    assert.equal(bash("git branch > /tmp/b.txt"), null);
    assert.equal(rule(bash("git push > /dev/null 2>&1", { branch: "develop" })), "no-push-to-protected-branch");
  });

  test("a refspec built by substitution counts as the current branch", () => {
    assert.equal(rule(bash("git push origin $(git branch --show-current)", { branch: "develop" })), "no-push-to-protected-branch");
    assert.equal(bash('git push -u origin "$(git rev-parse --abbrev-ref HEAD)"'), null);
  });

  test("the settings guard looks only at settings files, wherever the session runs", () => {
    assert.equal(run("Write", { file_path: "/repo/test/rules.test.mjs", content: '"disableAllHooks": true' }), null);
    const outside = { tool_name: "Write", tool_input: { file_path: "/repo/.claude/settings.json", content: '{ "disableAllHooks": true }' }, cwd: "/private/tmp" };
    const verdict = decide(outside, { readRepo: () => ({ state: "not-git" }), lookupPullRequest: () => null, readTranscript: () => "" });
    assert.equal(rule(verdict), "keep-rules-on");
  });

  test("other ways of skipping hooks", () => {
    assert.equal(rule(bash("git commit -nm 'x'")), "no-skipping-hooks");
    assert.equal(rule(bash("git commit -anm 'x'")), "no-skipping-hooks");
    assert.equal(rule(bash("git config core.hooksPath /dev/null")), "no-skipping-hooks");
  });

  test("bulk adds that pick up a secret file are stopped", () => {
    const verdict = decide(
      { tool_name: "Bash", tool_input: { command: "git add -A" }, cwd: "/repo", transcript_path: "/t" },
      {
        readRepo: () => ({ state: "managed", root: "/repo", branch: "feat/12-login", config: DEFAULTS }),
        lookupPullRequest: () => null,
        readTranscript: () => POTETO,
        listAdded: () => ["src/a.ts", ".env"],
      },
    );
    assert.equal(rule(verdict), "no-secret-files");
  });

  test("shell keywords do not hide a command", () => {
    assert.equal(rule(bash("if ! git diff --cached --quiet; then git commit -m x; fi", { branch: "develop" })), "no-commit-on-protected-branch");
    assert.equal(rule(bash("{ git push origin develop; }")), "no-push-to-protected-branch");
  });

  test("public keys and example env files are not secrets", () => {
    assert.equal(bash("git add keys/id_rsa.pub .env.local.example"), null);
  });

  test("a branch started at HEAD on develop is cut from develop", () => {
    assert.equal(bash("git switch -c feat/12-login HEAD", { branch: "develop" }), null);
  });

  test("Closes with a colon is an issue reference", () => {
    assert.equal(bash('gh pr create --base develop --title t --body "Closes: #12"'), null);
  });
});

describe("spec findings", () => {
  const dismissal = "/spec" + "-dismiss F1 誤検知";
  test("Claude cannot post a dismissal in any spelling", () => {
    for (const cmd of [
      `gh pr comment 12 --body "${dismissal}"`,
      `gh pr comment 12 -b"${dismissal}"`,
      `echo '${dismissal}' | gh pr comment 12 --body-file -`,
      `gh api repos/o/r/issues/12/comments --input - <<'EOF'\n{"body":"${dismissal}"}\nEOF`,
      `curl -X POST https://api.github.com/repos/o/r/issues/12/comments -d '{"body":"${dismissal}"}'`,
      `B='${dismissal}'; /opt/homebrew/bin/gh pr comment 12 --body "$B"`,
      `bash -c 'gh pr comment 12 --body "${dismissal}"'`,
    ]) {
      assert.equal(rule(bash(cmd)), "no-dismissing-spec-findings", cmd);
    }
  });
  test("outside any repository too", () => {
    assert.equal(rule(bash(`cd /tmp && gh pr comment 12 -R o/r --body "${dismissal}"`, { state: "not-git" })), "no-dismissing-spec-findings");
  });
  test("a dismissal written to a file first is caught when the file is posted", () => {
    const dir = mkdtempSync(join(tmpdir(), "dismiss-"));
    writeFileSync(join(dir, "c.md"), `${dismissal}\n`);
    assert.equal(rule(bash(`gh pr comment 12 --body "$(cat ${join(dir, "c.md")})"`)), "no-dismissing-spec-findings");
    assert.equal(rule(bash(`gh pr comment 12 -F ${join(dir, "c.md")}`)), "no-dismissing-spec-findings");
  });
  test("other tools, such as a GitHub or browser tool, are checked too", () => {
    assert.equal(rule(run("mcp__github__add_issue_comment", { body: dismissal })), "no-dismissing-spec-findings");
  });
  test("writing or committing a file that quotes a dismissal, and prose about the command, pass", () => {
    assert.equal(run("Write", { file_path: "/repo/test/x.test.mjs", content: dismissal }), null);
    const dir = mkdtempSync(join(tmpdir(), "quote-"));
    writeFileSync(join(dir, "x.test.mjs"), `${dismissal}\n`);
    assert.equal(bash(`git add ${join(dir, "x.test.mjs")} && git commit -m "test: x"`), null);
    assert.equal(bash('gh pr comment 12 --body "人が `/spec-dismiss F番号 理由` で外せます"'), null);
  });
});

describe("spec push gate", () => {
  const config = { ...DEFAULTS, spec: SPEC_DEFAULTS };
  const on = (local) => ({ branch: "spec/12-booking", config, local });
  test("REVIEW-15 a push from a spec/ branch without a local PASS for its tree is stopped", () => {
    assert.equal(rule(bash("git push -u origin spec/12-booking", on(null))), "spec-push-needs-local-pass");
    assert.equal(rule(bash("git push", on({ result: "FAIL" }))), "spec-push-needs-local-pass");
    assert.match(bash("git push", on(null)).reason, /spec-review\.mjs --local/);
    assert.equal(bash("git push -u origin spec/12-booking", on({ result: "PASS" })), null);
  });
  test("REVIEW-16 Claude cannot push with DEV_RULES_SPEC_DECISION=1", () => {
    assert.equal(rule(bash("DEV_RULES_SPEC_DECISION=1 git push", on(null))), "spec-decision-push-by-human");
    assert.equal(rule(bash("export DEV_RULES_SPEC_DECISION=1 && git push", on({ result: "PASS" }))), "spec-decision-push-by-human");
  });
  test("other branches, and repositories without specs, are not gated", () => {
    assert.equal(bash("git push -u origin feat/12-login", { config, local: null }), null);
    assert.equal(bash("git push", { branch: "spec/12-booking", local: null }), null);
  });
});
