import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { branchPattern, CONFIG_FILE, protectedBranches } from "./repo.mjs";
import { say } from "./messages.mjs";
import { dismissesFinding } from "./review.mjs";
import { branchUpdate, isMergeTool, mergeAttempt, toolMerge } from "./merge.mjs";
import { commands, flagValue, ghInvocation, gitInvocation, hasFlag, hasShortFlag, positionals } from "./shell.mjs";

const ISSUE_REFERENCE = /\b(close[sd]?|fix(e[sd])?|resolve[sd]?|refs?):? +#\d+/i;
const SECRET_FILE = /^(\.env(\..+)?|.*\.pem|.*\.key|.*\.p12|.*\.pfx|id_(rsa|ed25519|ecdsa)(\..*)?|credentials\.json|service-account.*\.json)$/;
const SECRET_FILE_ALLOWED = /(^\.env(\..+)?\.(example|sample|template)$)|\.pub$/;
const POTETO_LOADED = [/"skill":"(?:[\w-]+:)?poteto-mode"/, /<command-name>\/?(?:[\w-]+:)?poteto-mode<\/command-name>/];
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

function isSecretFile(path) {
  const name = basename(path);
  return SECRET_FILE.test(name) && !SECRET_FILE_ALLOWED.test(name);
}

function isSettingsFile(path) {
  const name = basename(path);
  if (name === CONFIG_FILE) return true;
  return ["settings.json", "settings.local.json"].includes(name) && basename(dirname(path)) === ".claude";
}

function pushDestinations(args, currentBranch) {
  const valueFlags = ["--repo", "-o", "--push-option", "--receive-pack", "--exec"];
  const [, ...refspecs] = positionals(args, valueFlags);
  if (hasFlag(args, ["--all", "--mirror"])) return ["*"];
  if (refspecs.length === 0) return currentBranch ? [currentBranch] : [];
  return refspecs.map((spec) => {
    if (/[$`]/.test(spec)) return currentBranch ?? "HEAD";
    const dest = spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : spec;
    return dest
      .replace(/^\+/, "")
      .replace(/^refs\/heads\//, "")
      .replace(/^HEAD$/, currentBranch ?? "HEAD");
  });
}

function readText(cwd, path) {
  if (!path || path.length > 4096) return undefined;
  try {
    const full = resolve(cwd, path);
    if (statSync(full).size > 1024 * 1024) return undefined;
    return readFileSync(full, "utf8");
  } catch {
    return undefined;
  }
}

// Claude posts with the person's GitHub login, so CI cannot tell who wrote a dismissal. Stop it at the source:
// a command or other tool call (a GitHub or browser tool) whose input carries one, or a command naming a file that does.
// Writing such a file, or committing it, is allowed (tests and docs quote dismissals); posting it is not.
function dismissalIn(tool, input, cwd) {
  if (EDIT_TOOLS.has(tool)) return false;
  if (tool !== "Bash") return dismissesFinding(JSON.stringify(input));
  const command = input.command ?? "";
  if (dismissesFinding(command)) return true;
  if (!/\b(gh|curl|wget|http|xh)\b|api\.github\.com/.test(command)) return false;
  const paths = new Set(command.split(/[\s"'`()<>|;&=@]+/).filter((t) => /[\w./~-]/.test(t)));
  return [...paths].some((p) => dismissesFinding(readText(cwd, p.replace(/^~(?=\/)/, homedir()))));
}

function branchCreation(git) {
  const { sub, args } = git;
  if (sub === "switch") {
    const name = flagValue(args, ["-c", "-C", "--create", "--force-create"]);
    if (name === undefined) return null;
    const rest = positionals(args, ["-c", "-C", "--create", "--force-create"]);
    return { name, start: rest[0] };
  }
  if (sub === "checkout") {
    const name = flagValue(args, ["-b", "-B"]);
    if (name === undefined) return null;
    const rest = positionals(args, ["-b", "-B"]);
    return { name, start: rest[0] };
  }
  if (sub === "branch") {
    if (args.some((a) => a.startsWith("-"))) return null;
    if (args.length === 0) return null;
    return { name: args[0], start: args[1] };
  }
  if (sub === "worktree" && args[0] === "add") {
    const name = flagValue(args, ["-b", "-B"]);
    if (name === undefined) return null;
    const rest = positionals(args.slice(1), ["-b", "-B", "--reason"]);
    return { name, start: rest[1] };
  }
  return null;
}

// The branch the rest of the command line runs on after this command, when it moves HEAD.
function branchAfter(git) {
  if (!git) return undefined;
  const created = branchCreation(git);
  if (created) return git.sub === "branch" || git.sub === "worktree" ? undefined : created.name;
  if (git.sub !== "switch" && git.sub !== "checkout") return undefined;
  if (git.args.includes("--")) return undefined;
  const rest = positionals(git.args, []);
  return rest.length === 1 ? rest[0].replace(/^origin\//, "") : undefined;
}

// Why this merge must not happen, or null. The attempt comes from merge.mjs, whatever tool it was made with.
function refuseMerge({ target, repoName, method, auto, unchecked }, { repo, lookupPullRequest, cwd, m }) {
  if (unchecked) return m.mergeUnchecked();
  if (method !== "merge") return m.mergeCommitOnly();
  if (auto) return m.noAdminAuto();
  const pr = lookupPullRequest(target, repoName, cwd);
  if (!pr) return m.prUnreadable();
  if (pr.baseRefName === repo.config.release) return m.releaseByHuman(repo.config.release);
  if (repo.config.spec && pr.headRefName?.startsWith("spec/")) return m.specByHuman();
  const checks = pr.statusCheckRollup ?? [];
  if (checks.length === 0) return m.ciNotRun();
  const notGreen = checks.filter((c) => !["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.conclusion || c.state));
  return notGreen.length > 0 ? m.ciNotGreen(notGreen.map((c) => c.name ?? c.context)) : null;
}

// Each rule looks at one simple command and returns the reason to stop it, or null.
const bashRules = [
  {
    id: "no-skipping-hooks",
    appliesTo: ["unmanaged", "managed"],
    check({ cmd, git, m }) {
      if (["0", "false"].includes(cmd.env.LEFTHOOK) || cmd.env.LEFTHOOK_EXCLUDE !== undefined) return m.skipHooksEnv();
      if (!git) return null;
      if (git.config.some((c) => c.startsWith("core.hooksPath")) || (git.sub === "config" && git.args.includes("core.hooksPath"))) {
        return m.hooksPath();
      }
      const skipped =
        (git.sub === "commit" && (hasFlag(git.args, ["--no-verify"]) || hasShortFlag(git.args, "n"))) ||
        (git.sub === "push" && hasFlag(git.args, ["--no-verify"]));
      return skipped ? m.noVerify() : null;
    },
  },
  {
    id: "no-secret-files",
    appliesTo: ["unmanaged", "managed"],
    check({ git, listAdded, m }) {
      if (git?.sub !== "add") return null;
      if (hasFlag(git.args, ["-f", "--force"])) return m.addForce();
      const named = positionals(git.args, ["--chmod", "--pathspec-from-file"]);
      const secret = named.find(isSecretFile) ?? listAdded(git.cwd, git.args).find(isSecretFile);
      return secret ? m.secretFile(secret) : null;
    },
  },
  {
    id: "no-commit-on-protected-branch",
    appliesTo: ["managed"],
    check({ git, repo, m }) {
      if (git?.sub !== "commit") return null;
      if (!protectedBranches(repo.config).includes(repo.branch)) return null;
      return m.commitOnProtected(repo.branch, repo.config.trunk);
    },
  },
  {
    id: "no-push-to-protected-branch",
    appliesTo: ["managed"],
    check({ cmd, git, repo, m }) {
      const blocked = protectedBranches(repo.config);
      const updated = branchUpdate(cmd);
      if (updated && (updated.branch === undefined || blocked.includes(updated.branch))) {
        return m.pushToProtected(updated.branch ?? repo.config.trunk, repo.config.trunk);
      }
      if (git?.sub !== "push") return null;
      const hit = pushDestinations(git.args, repo.branch).find((d) => d === "*" || blocked.includes(d));
      if (!hit) return null;
      return m.pushToProtected(hit === "*" ? undefined : hit, repo.config.trunk);
    },
  },
  {
    id: "spec-decision-push-by-human",
    appliesTo: ["managed"],
    check({ git, env, repo, m }) {
      if (git?.sub !== "push" || !repo.config.spec || env.DEV_RULES_SPEC_DECISION === undefined) return null;
      return m.specDecisionByHuman();
    },
  },
  {
    id: "spec-push-needs-local-pass",
    appliesTo: ["managed"],
    check({ git, repo, localReview, m }) {
      if (git?.sub !== "push" || !repo.config.spec) return null;
      const valueFlags = ["--repo", "-o", "--push-option", "--receive-pack", "--exec"];
      const [, ...refspecs] = positionals(git.args, valueFlags);
      const pushed = refspecs.length === 0 ? [[repo.branch, repo.branch]] : refspecs.map((spec) => {
        const [src, dest = src] = spec.replace(/^\+/, "").split(":");
        const local = src === "HEAD" ? repo.branch : src;
        return [local, dest.replace(/^refs\/heads\//, "").replace(/^HEAD$/, repo.branch ?? "HEAD")];
      });
      const spec = pushed.find(([, dest]) => dest?.startsWith("spec/"));
      if (!spec) return null;
      return localReview(git.cwd ?? repo.root, spec[0] ?? "HEAD")?.result === "PASS" ? null : m.specPushNeedsPass();
    },
  },
  {
    id: "branch-from-issue-and-trunk",
    appliesTo: ["managed"],
    check({ git, repo, m }) {
      if (!git) return null;
      const created = branchCreation(git);
      if (!created) return null;
      const { trunk } = repo.config;
      if (!branchPattern(repo.config).test(created.name)) {
        return m.branchName(created.name, repo.config.branchTypes);
      }
      const start = created.start === undefined || created.start === "HEAD" ? repo.branch : created.start;
      if (![trunk, `origin/${trunk}`].includes(start)) {
        return m.branchStart(trunk, created.name);
      }
      return null;
    },
  },
  {
    id: "pull-request-into-trunk-with-issue",
    appliesTo: ["managed"],
    check({ cmd, repo, m }) {
      const gh = ghInvocation(cmd);
      if (gh?.group !== "pr" || gh.action !== "create") return null;
      const { trunk, release } = repo.config;
      const base = flagValue(gh.args, ["--base", "-B"]);
      const head = flagValue(gh.args, ["--head", "-H"]) ?? repo.branch;
      const isRelease = base === release && head === trunk;
      if (base !== trunk && !isRelease) return m.prBase(trunk, release);
      if (!isRelease && !branchPattern(repo.config).test(head ?? "")) return m.prBranch(head);
      let body = flagValue(gh.args, ["--body", "-b"]);
      const bodyFile = flagValue(gh.args, ["--body-file", "-F"]);
      if (body === undefined && bodyFile === "-") body = cmd.stdin;
      else if (body === undefined && bodyFile !== undefined) {
        try {
          body = readFileSync(resolve(cmd.cwd, bodyFile), "utf8");
        } catch {
          body = undefined;
        }
      }
      return body === undefined || !ISSUE_REFERENCE.test(body) ? m.prIssueRef() : null;
    },
  },
  {
    id: "merge-only-green-with-merge-commit",
    appliesTo: ["managed"],
    check({ cmd, repo, lookupPullRequest, m }) {
      const attempt = mergeAttempt(cmd, (path) => readText(cmd.cwd, path));
      return attempt && refuseMerge(attempt, { repo, lookupPullRequest, cwd: cmd.cwd, m });
    },
  },
];

function keepRulesOn(input, m) {
  const path = input.file_path ?? input.notebook_path ?? "";
  if (!isSettingsFile(path) && resolve(path) !== resolve(homedir(), ".claude/settings.json")) return null;
  const text = [input.content, input.new_string, ...(input.edits ?? []).map((e) => e.new_string)].join("\n");
  if (/"disableAllHooks"\s*:\s*true/.test(text) || /"dev-rules@[\w-]+"\s*:\s*false/.test(text)) {
    return m.keepHooks();
  }
  if (basename(path) === CONFIG_FILE && /"potetoMode"\s*:\s*false/.test(text)) {
    return m.potetoOff();
  }
  return null;
}

function potetoRule({ event, repo, readTranscript, potetoMarked }) {
  if (repo.state !== "managed" || !repo.config.potetoMode) return null;
  if (event.agent_id) return null;
  if (potetoMarked(event.session_id)) return null;
  const transcript = readTranscript(event.transcript_path);
  if (transcript !== null && POTETO_LOADED.some((p) => p.test(transcript))) return null;
  return say(repo.config.lang).poteto();
}

function brokenRepoRule({ cmd, git, repo }) {
  const gh = ghInvocation(cmd);
  const publishes = ["commit", "push", "merge"].includes(git?.sub) || (gh?.group === "pr" && ["create", "merge"].includes(gh.action));
  if (!publishes) return null;
  return say("en").brokenRepo(repo.error, CONFIG_FILE);
}

// localReview(cwd, ref): the local review recorded for the tree of ref (.git/dev-rules/<tree>.json), or null.
export function decide(event, { readRepo: read, lookupPullRequest, readTranscript, potetoMarked = () => false, listAdded = () => [], localReview = () => null }) {
  const readRepo = (path) => {
    try {
      return read(path);
    } catch (error) {
      return { state: "broken", error: error.message };
    }
  };
  const tool = event.tool_name;
  const input = event.tool_input ?? {};
  const langOf = (repo) => repo.config?.lang ?? "en";
  if (dismissalIn(tool, input, event.cwd)) {
    return { rule: "no-dismissing-spec-findings", reason: say(langOf(readRepo(event.cwd))).dismiss() };
  }

  if (EDIT_TOOLS.has(tool)) {
    const path = input.file_path ?? input.notebook_path;
    const fileRepo = readRepo(path ? dirname(resolve(event.cwd, path)) : event.cwd);
    const reason = keepRulesOn(input, say(langOf(fileRepo)));
    if (reason) return { rule: "keep-rules-on", reason };
    const poteto = potetoRule({ event, repo: fileRepo, readTranscript, potetoMarked });
    return poteto ? { rule: "poteto-mode-first", reason: poteto } : null;
  }

  if (isMergeTool(tool)) {
    const repo = readRepo(event.cwd);
    if (repo.state === "broken") return { rule: "readable-config", reason: say("en").brokenRepo(repo.error, CONFIG_FILE) };
    if (repo.state !== "managed") return null;
    const reason = refuseMerge(toolMerge(tool, input), { repo, lookupPullRequest, cwd: event.cwd, m: say(langOf(repo)) });
    return reason ? { rule: "merge-only-green-with-merge-commit", reason } : null;
  }
  if (tool !== "Bash") return null;
  const repos = new Map();
  const branchMoves = new Map();
  const exported = {};
  for (const cmd of commands(input.command ?? "", event.cwd)) {
    if (cmd.words.length === 0) Object.assign(exported, cmd.env);
    const env = { ...exported, ...cmd.env };
    const git = gitInvocation(cmd);
    const cwd = git?.cwd ?? cmd.cwd;
    if (!repos.has(cwd)) repos.set(cwd, readRepo(cwd));
    const found = repos.get(cwd);
    const repo = branchMoves.has(found.root) ? { ...found, branch: branchMoves.get(found.root) } : found;
    if (repo.state === "broken") {
      const reason = brokenRepoRule({ cmd, git, repo });
      if (reason) return { rule: "readable-config", reason };
      continue;
    }
    for (const rule of bashRules) {
      if (!rule.appliesTo.includes(repo.state)) continue;
      const reason = rule.check({ cmd, git, env, repo, lookupPullRequest, listAdded, localReview, m: say(langOf(repo)) });
      if (reason) return { rule: rule.id, reason };
    }
    if (git?.sub === "commit") {
      const reason = potetoRule({ event, repo, readTranscript, potetoMarked });
      if (reason) return { rule: "poteto-mode-first", reason };
    }
    const moved = branchAfter(git);
    if (moved !== undefined && found.root) branchMoves.set(found.root, moved);
  }
  return null;
}
