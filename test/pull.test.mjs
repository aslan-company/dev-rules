import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { openPullRequest } from "../scripts/lib/pull.mjs";

const config = (lang) => JSON.stringify({ trunk: "develop", release: "main", lang, spec: true });

// A repository with one commit on develop, and a work branch with one more commit on top.
function repository(baseFiles, headFiles) {
  const dir = mkdtempSync(join(tmpdir(), "dev-rules-pull-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  const commit = (files) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "c");
  };
  git("init", "-q", "-b", "develop");
  commit(baseFiles);
  git("switch", "-q", "-c", "chore/1-work");
  commit(headFiles);
  return dir;
}

describe("settings of a pull request", () => {
  test("come from the merge base", () => {
    const dir = repository({ ".dev-rules.json": config("ja") }, { ".dev-rules.json": config("en") });
    try {
      assert.equal(openPullRequest(dir, "develop").config.lang, "ja");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("are none when the base has no settings file, so the pull request that adds them is not judged by them", () => {
    const dir = repository({ "README.md": "x" }, { ".dev-rules.json": config("en") });
    try {
      assert.equal(openPullRequest(dir, "develop").config, null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("come from the working tree without a base", () => {
    const dir = repository({ "README.md": "x" }, { ".dev-rules.json": config("en") });
    try {
      assert.equal(openPullRequest(dir, undefined).config.lang, "en");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("pr-rules workflow", () => {
  test("falls back to English when the base has no settings file", () => {
    const workflow = readFileSync(new URL("../.github/workflows/pr-rules.yml", import.meta.url), "utf8");
    const lines = workflow.split("\n").map((l) => l.trim());
    const start = lines.findIndex((l) => l.startsWith("lang=$("));
    const script = [...lines.slice(start, start + 2), 'echo "lang=$lang"'].join("\n");
    const bin = mkdtempSync(join(tmpdir(), "dev-rules-bin-"));
    try {
      // gh answers 404 for a file the base branch does not have.
      writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
      chmodSync(join(bin, "gh"), 0o755);
      const out = execFileSync("bash", ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, REPO: "o/r", BASE: "develop" },
        encoding: "utf8",
      });
      assert.equal(out.trim(), "lang=en");
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });
});
