import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { DEFAULTS } from "../scripts/lib/repo.mjs";
import { decide } from "../scripts/lib/rules.mjs";

const POTETO = '{"type":"tool_use","name":"Skill","input":{"skill":"poteto-mode"}}';

function run(tool, input, { branch = "feat/12-login", state = "managed", transcript = POTETO, pr = null, agent } = {}) {
  const event = { tool_name: tool, tool_input: input, cwd: "/repo", transcript_path: "/t.jsonl", agent_id: agent };
  return decide(event, {
    readRepo: () => (state === "not-git" ? { state } : { state, root: "/repo", branch, config: DEFAULTS }),
    lookupPullRequest: () => pr,
    readTranscript: () => transcript,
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
