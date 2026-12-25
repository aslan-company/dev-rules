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
    return lookupByRest(target, repoFlag, cwd);
  }
}

// A commit keeps the check runs of every event (opened, edited, and so on). Only the newest of each name counts,
// and a skipped run does not hide one that ran.
function latestRuns(checkRuns) {
  const latest = new Map();
  const rank = (c) => [c.conclusion === "skipped" ? 0 : 1, Date.parse(c.started_at) || 0];
  for (const c of checkRuns) {
    const old = latest.get(c.name);
    const [ran, at] = rank(c);
    const [oldRan, oldAt] = old ? rank(old) : [-1, 0];
    if (ran > oldRan || (ran === oldRan && at >= oldAt)) latest.set(c.name, c);
  }
  return [...latest.values()];
}

// gh pr view needs GraphQL, which Claude Code cloud sessions refuse. The REST API gives the same facts.
function lookupByRest(target, repoFlag, cwd) {
  if (!/^\d+$/.test(target ?? "")) return null;
  const get = (path) => JSON.parse(run("gh", ["api", `repos/${repoFlag ?? "{owner}/{repo}"}/${path}`], cwd));
  try {
    const pr = get(`pulls/${target}`);
    const runs = get(`commits/${pr.head.sha}/check-runs?per_page=100`);
    const { statuses } = get(`commits/${pr.head.sha}/status?per_page=100`);
    if (runs.total_count > 100 || statuses.length === 100) return null;
    return {
      baseRefName: pr.base.ref,
      headRefName: pr.head.ref,
      statusCheckRollup: [
        ...latestRuns(runs.check_runs).map((c) => ({ name: c.name, conclusion: (c.conclusion ?? c.status).toUpperCase() })),
        ...statuses.map((c) => ({ context: c.context, state: c.state.toUpperCase() })),
      ],
    };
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
