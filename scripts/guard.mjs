// PreToolUse hook: stops a tool call that breaks the development rules and tells Claude why.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readRepo } from "./lib/repo.mjs";
import { decide } from "./lib/rules.mjs";

function lookupPullRequest(target, cwd) {
  const args = ["pr", "view", ...(target ? [target] : []), "--json", "baseRefName,statusCheckRollup"];
  try {
    return JSON.parse(execFileSync("gh", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return null;
  }
}

function readTranscript(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

const event = JSON.parse(readFileSync(0, "utf8"));
const verdict = decide(event, { readRepo, lookupPullRequest, readTranscript });
if (verdict) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `[dev-rules: ${verdict.rule}] ${verdict.reason}`,
      },
    }),
  );
}
