import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULTS, SPEC_DEFAULTS } from "../scripts/lib/repo.mjs";
import { decide } from "../scripts/lib/rules.mjs";

const green = [{ name: "test", conclusion: "SUCCESS" }];
const SPEC = { headRefName: "spec/7-booking", baseRefName: "develop", statusCheckRollup: green };
const RELEASE = { headRefName: "develop", baseRefName: "main", statusCheckRollup: green };
const WORK = { headRefName: "feat/7-booking", baseRefName: "develop", statusCheckRollup: green };

function run(tool, input, pr, { state = "managed", cwd = "/repo" } = {}) {
  const asked = [];
  const verdict = decide(
    { tool_name: tool, tool_input: input, cwd, session_id: "s1" },
    {
      readRepo: () => ({ state, root: cwd, branch: "feat/7-booking", config: { ...DEFAULTS, spec: SPEC_DEFAULTS } }),
      lookupPullRequest: (...args) => (asked.push(args), pr),
      readTranscript: () => null,
      potetoMarked: () => true,
    },
  );
  return { rule: verdict?.rule ?? null, reason: verdict?.reason, asked };
}
const bash = (command, pr, opts) => run("Bash", { command }, pr, opts);
const MERGE = "merge-only-green-with-merge-commit";
const PUSH = "no-push-to-protected-branch";

const MERGES = [
  "gh pr merge 5 --merge",
  "gh api -X PUT repos/o/r/pulls/5/merge",
  "gh api -XPUT /repos/o/r/pulls/5/merge -f merge_method=merge",
  "gh api --method=PUT 'repos/{owner}/{repo}/pulls/5/merge'",
  'gh api -X PUT "repos/$REPO/pulls/$N/merge"',
  "gh api -X PUT repos/o/r/pulls/5/ccr/auto_merge -f merge_method=merge",
  "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
  "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
  "curl -X PUT https://api.github.com/repos/o/r/pulls/5/merge",
  "curl -sSX PUT https://api.github.com/repos/o/r/pulls/5/merge",
  "curl -sS -H 'Accept: x' --request PUT -d '{\"merge_method\":\"merge\"}' https://api.github.com/repos/o/r/pulls/5/merge",
  "scripts/watch-pr/merge-gate --pr 5 --subject x --body-file b.md",
  "bun /x/watch-pr/merge-gate-cli.ts --pr 5 --subject x --body-file b.md",
  "origin pr merge 5",
];

describe("a person merges spec and release PRs, whatever the tool", () => {
  for (const [name, pr] of [["spec", SPEC], ["release", RELEASE]]) {
    for (const command of MERGES) {
      test(`${name}: ${command}`, () => assert.equal(bash(command, pr).rule, MERGE));
    }
    for (const tool of ["mcp__github__merge_pull_request", "mcp__github__enable_pr_auto_merge"]) {
      test(`${name}: ${tool}`, () => assert.equal(run(tool, { owner: "o", repo: "r", pullNumber: 5 }, pr).rule, MERGE));
    }
  }
  test("the reason says that a person merges", () => {
    assert.match(bash("gh api -X PUT repos/o/r/pulls/5/merge", SPEC).reason, /person merges spec PRs/);
    assert.match(run("mcp__github__merge_pull_request", { owner: "o", repo: "r", pullNumber: 5 }, RELEASE).reason, /person merges PRs into main/);
  });
  test("a GraphQL merge read from a file is stopped", () => {
    const cwd = mkdtempSync(join(tmpdir(), "merge-"));
    writeFileSync(join(cwd, "q.graphql"), "mutation { mergePullRequest(input: {}) { clientMutationId } }");
    assert.equal(bash("gh api graphql -F query=@q.graphql", WORK, { cwd }).rule, MERGE);
  });
});

describe("moving a protected branch through the API", () => {
  for (const command of [
    "gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc",
    "gh api -X DELETE repos/o/r/git/refs/heads/develop",
    "gh api repos/o/r/merges -f base=develop -f head=feat/7-booking",
    'gh api -X PATCH "repos/o/r/git/refs/heads/$B" -f sha=abc',
    "curl -X PATCH -d '{\"sha\":\"abc\"}' https://api.github.com/repos/o/r/git/refs/heads/main",
  ]) {
    test(`stopped: ${command}`, () => assert.equal(bash(command, WORK).rule, PUSH));
  }
  test("a work branch passes", () => {
    assert.equal(bash("gh api -X DELETE repos/o/r/git/refs/heads/feat/7-booking", WORK).rule, null);
    assert.equal(bash("gh api repos/o/r/merges -f base=feat/7-booking -f head=develop", WORK).rule, null);
  });
});

describe("merges that stay allowed", () => {
  for (const command of ["gh pr merge 5 --merge", "gh api -X PUT repos/o/r/pulls/5/merge", "curl -X PUT https://api.github.com/repos/o/r/pulls/5/merge"]) {
    test(`a green implementation PR: ${command}`, () => assert.equal(bash(command, WORK).rule, null));
  }
  test("the PR named in the call is the one looked up", () => {
    assert.deepEqual(bash("gh api -X PUT repos/o/r/pulls/5/merge", WORK).asked, [["5", "o/r", "/repo"]]);
    assert.deepEqual(run("mcp__github__merge_pull_request", { owner: "o", repo: "r", pullNumber: 5 }, WORK).asked, [["5", "o/r", "/repo"]]);
  });
  test("the other merge rules apply to the API too", () => {
    const red = { ...WORK, statusCheckRollup: [{ name: "test", conclusion: "FAILURE" }] };
    assert.equal(bash("gh api -X PUT repos/o/r/pulls/5/merge", red).rule, MERGE);
    assert.equal(bash("gh api -X PUT repos/o/r/pulls/5/merge -f merge_method=squash", WORK).rule, MERGE);
    assert.equal(run("mcp__github__merge_pull_request", { owner: "o", repo: "r", pullNumber: 5, merge_method: "rebase" }, WORK).rule, MERGE);
    assert.equal(bash("gh api -X PUT repos/o/r/pulls/5/merge", null).rule, MERGE);
  });
  test("a repository without the rules is left alone", () => {
    assert.equal(run("mcp__github__merge_pull_request", { owner: "o", repo: "r", pullNumber: 5 }, SPEC, { state: "unmanaged" }).rule, null);
  });
});

describe("commands that do not merge", () => {
  for (const command of [
    "gh api repos/o/r/pulls/5",
    "gh api repos/o/r/pulls/5/merge",
    "gh api repos/o/r/git/refs/heads/main",
    "gh api -X PATCH repos/o/r/pulls/5 -f body='merged with pulls/5/merge'",
    "gh api graphql -f query='{ repository(owner: \"o\", name: \"r\") { id } }'",
    "curl https://api.github.com/repos/o/r/pulls/5/merge",
    "grep -rn 'pulls/5/merge' scripts",
    "cat scripts/watch-pr/merge-gate",
    "scripts/watch-pr/merge-gate --pr 5 --check",
  ]) {
    test(command, () => assert.equal(bash(command, SPEC).rule, null));
  }
});

// The guard as Claude Code runs it, with a gh that refuses GraphQL as cloud sessions do.
describe("reading the PR without GraphQL", () => {
  function guard({ head, base, checks }) {
    const dir = mkdtempSync(join(tmpdir(), "guard-"));
    execFileSync("git", ["init", "-q", "-b", "develop", dir]);
    writeFileSync(join(dir, ".dev-rules.json"), '{"spec": true}');
    const replies = {
      "repos/o/r/pulls/5": { head: { ref: head, sha: "abc" }, base: { ref: base } },
      "repos/o/r/commits/abc/check-runs?per_page=100": { total_count: checks.length, check_runs: checks },
      "repos/o/r/commits/abc/status?per_page=100": { statuses: [] },
    };
    writeFileSync(join(dir, "replies.json"), JSON.stringify(replies));
    writeFileSync(
      join(dir, "gh"),
      `#!${process.execPath}\nconst r = require(${JSON.stringify(join(dir, "replies.json"))})[process.argv[3]];\nif (process.argv[2] !== "api" || !r) process.exit(1);\nconsole.log(JSON.stringify(r));\n`,
    );
    chmodSync(join(dir, "gh"), 0o755);
    const event = { tool_name: "Bash", tool_input: { command: "gh api -X PUT repos/o/r/pulls/5/merge" }, cwd: dir, session_id: "s1" };
    const out = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/guard.mjs", import.meta.url))], {
      input: JSON.stringify(event),
      encoding: "utf8",
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` },
    });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout;
  }
  const passed = [{ name: "test", status: "completed", conclusion: "success" }];
  test("a green implementation PR passes", () => {
    assert.equal(guard({ head: "feat/7-booking", base: "develop", checks: passed }), "");
  });
  test("only the newest run of a check counts, and a skipped run does not hide a failed one", () => {
    const at = (minute, conclusion) => ({ name: "test", status: "completed", conclusion, started_at: `2026-12-25T01:${minute}:00Z` });
    const pr = { head: "feat/7-booking", base: "develop" };
    assert.equal(guard({ ...pr, checks: [at(20, "success"), at(10, "failure")] }), "");
    assert.match(guard({ ...pr, checks: [at(10, "success"), at(20, "failure")] }), /CI is not green/);
    assert.match(guard({ ...pr, checks: [at(20, "skipped"), at(10, "failure")] }), /CI is not green/);
  });
  test("a spec PR, and one whose CI is still running, are stopped", () => {
    assert.match(guard({ head: "spec/7-booking", base: "develop", checks: passed }), /person merges spec PRs/);
    assert.match(guard({ head: "feat/7-booking", base: "develop", checks: [{ name: "test", status: "in_progress", conclusion: null }] }), /CI is not green/);
  });
});
