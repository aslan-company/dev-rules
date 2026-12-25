import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../templates/.lefthook/pre-push/spec-review-gate.sh", import.meta.url));

// A repository with one commit on spec/12-booking; result is the local review recorded for its tree, if any.
function repo({ lang = "en", result } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "spec/12-booking");
  writeFileSync(join(dir, ".dev-rules.json"), JSON.stringify({ lang, spec: true }));
  git("add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "x");
  if (result) {
    mkdirSync(join(dir, ".git", "dev-rules"), { recursive: true });
    writeFileSync(join(dir, ".git", "dev-rules", `${git("rev-parse", "HEAD^{tree}")}.json`), JSON.stringify({ result }));
  }
  return { dir, sha: git("rev-parse", "HEAD") };
}

function push({ dir, sha }, { branch = "spec/12-booking", env = {} } = {}) {
  const input = `refs/heads/${branch} ${sha} refs/heads/${branch} ${"0".repeat(40)}\n`;
  return spawnSync("sh", [SCRIPT], { cwd: dir, input, encoding: "utf8", env: { ...process.env, DEV_RULES_SPEC_DECISION: "", ...env } });
}

describe("lefthook spec push gate", () => {
  test("a spec/ branch with a local PASS for its tree is pushed", () => {
    assert.equal(push(repo({ result: "PASS" })).status, 0);
  });
  test("a spec/ branch without a local PASS is stopped", () => {
    for (const r of [repo(), repo({ result: "FAIL" })]) {
      const out = push(r);
      assert.equal(out.status, 1);
      assert.match(out.stdout, /spec-review\.mjs --local/);
    }
  });
  test("REVIEW-17 a person's push with DEV_RULES_SPEC_DECISION=1 goes through and asks for a draft PR", () => {
    const out = push(repo(), { env: { DEV_RULES_SPEC_DECISION: "1" } });
    assert.equal(out.status, 0);
    assert.match(out.stdout, /draft/);
  });
  test("LANG-18 with lang ja the push is stopped with the reason in Japanese", () => {
    const out = push(repo({ lang: "ja" }));
    assert.equal(out.status, 1);
    assert.match(out.stdout, /手元の仕様のレビュー/);
  });
  test("other branches are not gated", () => {
    assert.equal(push(repo(), { branch: "feat/12-booking" }).status, 0);
  });
});
