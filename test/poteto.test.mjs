import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { loadsPoteto, markPoteto, potetoMarked } from "../scripts/lib/poteto.mjs";

const skill = (name, extra = {}) => ({ hook_event_name: "PostToolUse", tool_name: "Skill", tool_input: { skill: name }, ...extra });
const prompt = (text) => ({ hook_event_name: "UserPromptSubmit", prompt: text });

describe("recognizing a poteto-mode load", () => {
  test("the Skill tool loading poteto-mode, with or without a plugin prefix", () => {
    assert.equal(loadsPoteto(skill("poteto-mode")), true);
    assert.equal(loadsPoteto(skill("anthropic-skills:poteto-mode")), true);
  });
  test("a typed /poteto-mode", () => {
    assert.equal(loadsPoteto(prompt("/poteto-mode")), true);
    assert.equal(loadsPoteto(prompt("/pstack:poteto-mode fix the login bug")), true);
  });
  test("other skills, other prompts, and subagents do not count", () => {
    assert.equal(loadsPoteto(skill("poteto-tdd")), false);
    assert.equal(loadsPoteto(skill("not-poteto-mode")), false);
    assert.equal(loadsPoteto(prompt("please use /poteto-mode later")), false);
    assert.equal(loadsPoteto(prompt("/poteto-mode-ish")), false);
    assert.equal(loadsPoteto(skill("poteto-mode", { agent_id: "a1" })), false);
    assert.equal(loadsPoteto({ ...skill("poteto-mode"), hook_event_name: "PreToolUse" }), false);
  });
});

describe("the per-session record", () => {
  test("is kept per session", () => {
    const dir = mkdtempSync(join(tmpdir(), "poteto-"));
    assert.equal(potetoMarked("s1", dir), false);
    markPoteto("s1", dir);
    assert.equal(potetoMarked("s1", dir), true);
    assert.equal(potetoMarked("s2", dir), false);
  });
  test("ignores a missing or path-like session id", () => {
    const dir = mkdtempSync(join(tmpdir(), "poteto-"));
    markPoteto(undefined, dir);
    markPoteto("../escape", dir);
    assert.equal(potetoMarked(undefined, dir), false);
    assert.equal(potetoMarked("../escape", dir), false);
  });
});

describe("the hooks together, in a session with no transcript file", () => {
  const root = new URL("..", import.meta.url).pathname;
  const hook = (script, event, env) =>
    execFileSync("node", [join(root, "scripts", script)], { input: JSON.stringify(event), env: { ...process.env, ...env }, encoding: "utf8" });

  test("a commit is stopped until record.mjs sees poteto-mode load, then it passes", () => {
    const repo = mkdtempSync(join(tmpdir(), "repo-"));
    execFileSync("git", ["init", "-q", "-b", "fix/1-x"], { cwd: repo });
    writeFileSync(join(repo, ".dev-rules.json"), '{ "trunk": "develop", "release": "main" }\n');
    const env = { CLAUDE_PLUGIN_DATA: mkdtempSync(join(tmpdir(), "data-")) };
    const commit = {
      hook_event_name: "PreToolUse",
      session_id: "cloud-1",
      transcript_path: join(repo, "missing.jsonl"),
      cwd: repo,
      tool_name: "Bash",
      tool_input: { command: "git commit -m x" },
    };
    assert.match(hook("guard.mjs", commit, env), /poteto-mode-first/);
    assert.equal(hook("record.mjs", { ...skill("anthropic-skills:poteto-mode"), session_id: "cloud-1", cwd: repo }, env), "");
    assert.equal(hook("guard.mjs", commit, env), "");
    assert.match(hook("guard.mjs", { ...commit, session_id: "cloud-2" }, env), /poteto-mode-first/);
  });
});
