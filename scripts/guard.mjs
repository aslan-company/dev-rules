// PreToolUse hook: stops a tool call that breaks the development rules and tells Claude why.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { potetoMarked } from "./lib/poteto.mjs";
import { readRepo } from "./lib/repo.mjs";
import { decide } from "./lib/rules.mjs";

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "ignore"] });
}

function lookupPullRequest(target, repoFlag, cwd) {
  const args = ["pr", "view", ...(target ? [target] : []), ...(repoFlag ? ["-R", repoFlag] : [])];
  try {
    return JSON.parse(run("gh", [...args, "--json", "baseRefName,headRefName,statusCheckRollup"], cwd));
  } catch {
    return null;
  }
}

function listAdded(cwd, args) {
  try {
    return run("git", ["add", "--dry-run", ...args], cwd)
      .split("\n")
      .map((line) => /^add '(.*)'$/.exec(line)?.[1])
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readTranscript(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

// The local spec review records its result per tree in .git/dev-rules/ (scripts/spec-review.mjs --local).
function localReview(cwd, ref) {
  try {
    const tree = run("git", ["rev-parse", `${ref}^{tree}`], cwd).trim();
    const dir = resolve(cwd, run("git", ["rev-parse", "--git-common-dir"], cwd).trim());
    return JSON.parse(readFileSync(join(dir, "dev-rules", `${tree}.json`), "utf8"));
  } catch {
    return null;
  }
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
    }),
  );
}

try {
  const event = JSON.parse(readFileSync(0, "utf8"));
  const verdict = decide(event, { readRepo, lookupPullRequest, readTranscript, potetoMarked, listAdded, localReview });
  if (verdict) deny(`[dev-rules: ${verdict.rule}] ${verdict.reason}`);
} catch (error) {
  deny(`[dev-rules] Could not check the rules (${error.message}). Fix the cause, then try again.`);
}
