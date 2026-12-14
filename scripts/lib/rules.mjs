import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { branchPattern, CONFIG_FILE, protectedBranches } from "./repo.mjs";
import { dismissesFinding } from "./review.mjs";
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

const DISMISS_REASON =
  "/spec-dismiss で仕様の指摘を外せるのは人だけです。指摘が誤りだと思う時は、理由を添えて人に頼んでください。指摘が正しい時は仕様を直してください。";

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

// Each rule looks at one simple command and returns the reason to stop it, or null.
const bashRules = [
  {
    id: "no-skipping-hooks",
    appliesTo: ["unmanaged", "managed"],
    check({ cmd, git }) {
      if (["0", "false"].includes(cmd.env.LEFTHOOK) || cmd.env.LEFTHOOK_EXCLUDE !== undefined) {
        return "LEFTHOOK=0 や LEFTHOOK_EXCLUDE で git フックを飛ばさないでください。フックが落ちたら、原因を直してからやり直してください。";
      }
      if (!git) return null;
      if (git.config.some((c) => c.startsWith("core.hooksPath")) || (git.sub === "config" && git.args.includes("core.hooksPath"))) {
        return "core.hooksPath を変えて git フックを飛ばさないでください。";
      }
      const skipped =
        (git.sub === "commit" && (hasFlag(git.args, ["--no-verify"]) || hasShortFlag(git.args, "n"))) ||
        (git.sub === "push" && hasFlag(git.args, ["--no-verify"]));
      if (skipped) {
        return "--no-verify で git フック（リントやテスト）を飛ばさないでください。フックが落ちたら、原因を直してからやり直してください。";
      }
      return null;
    },
  },
  {
    id: "no-secret-files",
    appliesTo: ["unmanaged", "managed"],
    check({ git, listAdded }) {
      if (git?.sub !== "add") return null;
      if (hasFlag(git.args, ["-f", "--force"])) {
        return "git add -f は .gitignore を無視するので使わないでください。鍵や .env がコミットに入るおそれがあります。";
      }
      const named = positionals(git.args, ["--chmod", "--pathspec-from-file"]);
      const secret = named.find(isSecretFile) ?? listAdded(git.cwd, git.args).find(isSecretFile);
      if (secret) return `${secret} は鍵や秘密情報が入るファイルなので、コミットに入れないでください。.gitignore に足してください。`;
      return null;
    },
  },
  {
    id: "no-commit-on-protected-branch",
    appliesTo: ["managed"],
    check({ git, repo }) {
      if (git?.sub !== "commit") return null;
      if (!protectedBranches(repo.config).includes(repo.branch)) return null;
      return `${repo.branch} の上で直接コミットしないでください。issue を立て、${repo.config.trunk} から作業ブランチを切ってください（例: git switch -c feat/12-short-name origin/${repo.config.trunk}）。`;
    },
  },
  {
    id: "no-push-to-protected-branch",
    appliesTo: ["managed"],
    check({ git, repo }) {
      if (git?.sub !== "push") return null;
      const blocked = protectedBranches(repo.config);
      const hit = pushDestinations(git.args, repo.branch).find((d) => d === "*" || blocked.includes(d));
      if (!hit) return null;
      return `${hit === "*" ? "すべてのブランチ" : hit} へ直接 push しないでください。作業ブランチを push し、${repo.config.trunk} への PR にしてください。`;
    },
  },
  {
    id: "branch-from-issue-and-trunk",
    appliesTo: ["managed"],
    check({ git, repo }) {
      if (!git) return null;
      const created = branchCreation(git);
      if (!created) return null;
      const { trunk } = repo.config;
      if (!branchPattern(repo.config).test(created.name)) {
        return `ブランチ名 ${created.name} は「種類/issue番号-短い名前」にしてください（例: feat/12-login-form）。種類は ${repo.config.branchTypes.join(", ")} のどれかです。issue がなければ先に gh issue create で立ててください。`;
      }
      const start = created.start === undefined || created.start === "HEAD" ? repo.branch : created.start;
      if (![trunk, `origin/${trunk}`].includes(start)) {
        return `作業ブランチは ${trunk} から切ってください（例: git fetch origin && git switch -c ${created.name} origin/${trunk}）。`;
      }
      return null;
    },
  },
  {
    id: "pull-request-into-trunk-with-issue",
    appliesTo: ["managed"],
    check({ cmd, repo }) {
      const gh = ghInvocation(cmd);
      if (gh?.group !== "pr" || gh.action !== "create") return null;
      const { trunk, release } = repo.config;
      const base = flagValue(gh.args, ["--base", "-B"]);
      const head = flagValue(gh.args, ["--head", "-H"]) ?? repo.branch;
      const isRelease = base === release && head === trunk;
      if (base !== trunk && !isRelease) {
        return `PR の行き先は --base ${trunk} にしてください。${release} へは ${trunk} からのリリースの PR だけです。`;
      }
      if (!isRelease && !branchPattern(repo.config).test(head ?? "")) {
        return `PR のブランチ ${head} は「種類/issue番号-短い名前」にしてください。`;
      }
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
      if (body === undefined || !ISSUE_REFERENCE.test(body)) {
        return "PR の本文に、この作業の issue を「Closes #番号」で書いてください（リリースや途中の分割なら「Refs #番号」）。本文は --body か --body-file <ファイル> で渡してください。issue がなければ先に立ててください。";
      }
      return null;
    },
  },
  {
    id: "merge-only-green-with-merge-commit",
    appliesTo: ["managed"],
    check({ cmd, repo, lookupPullRequest }) {
      const gh = ghInvocation(cmd);
      if (gh?.group !== "pr" || gh.action !== "merge") return null;
      if (hasFlag(gh.args, ["--squash", "-s", "--rebase", "-r"])) {
        return "マージはマージコミットだけです。--merge を使ってください。";
      }
      if (hasFlag(gh.args, ["--admin", "--auto"])) {
        return "--admin と --auto は使わないでください。CI が緑になったのを確かめてからマージしてください。";
      }
      const valueFlags = ["--body", "-b", "--body-file", "-F", "--subject", "-t", "--match-head-commit", "--author-email", "-A", "--repo", "-R"];
      const target = positionals(gh.args, valueFlags)[0];
      const pr = lookupPullRequest(target, flagValue(gh.args, ["--repo", "-R"]), cmd.cwd);
      if (!pr) return "マージする PR の状態を読めませんでした。gh pr view で行き先と CI を確かめてから、もう一度試してください。";
      if (pr.baseRefName === repo.config.release) {
        return `${repo.config.release} への PR（リリース）は人がマージします。Claude はマージせず、人に頼んでください。`;
      }
      if (repo.config.spec && pr.headRefName?.startsWith("spec/")) {
        return "仕様の PR は人がマージします（マージが仕様の合意になるため）。Claude はマージせず、人に頼んでください。";
      }
      const checks = pr.statusCheckRollup ?? [];
      if (checks.length === 0) return "この PR の CI がまだ動いていません。CI が緑になってからマージしてください。";
      const notGreen = checks.filter((c) => !["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.conclusion || c.state));
      if (notGreen.length > 0) {
        const names = notGreen.map((c) => c.name ?? c.context).join("、");
        return `CI が緑ではありません（${names}）。gh pr checks で確かめ、全部緑になってからマージしてください。`;
      }
      return null;
    },
  },
];

function keepRulesOn(input) {
  const path = input.file_path ?? input.notebook_path ?? "";
  if (!isSettingsFile(path) && resolve(path) !== resolve(homedir(), ".claude/settings.json")) return null;
  const text = [input.content, input.new_string, ...(input.edits ?? []).map((e) => e.new_string)].join("\n");
  if (/"disableAllHooks"\s*:\s*true/.test(text) || /"dev-rules@[\w-]+"\s*:\s*false/.test(text)) {
    return "規約のフックを切る設定は書かないでください。規約を変えたい時は dev-rules リポジトリに PR を出してください。";
  }
  if (basename(path) === CONFIG_FILE && /"potetoMode"\s*:\s*false/.test(text)) {
    return "potetoMode を切らないでください。変えたい時は人に相談してください。";
  }
  return null;
}

function potetoRule({ event, repo, readTranscript }) {
  if (repo.state !== "managed" || !repo.config.potetoMode) return null;
  if (event.agent_id) return null;
  const transcript = readTranscript(event.transcript_path);
  if (transcript !== null && POTETO_LOADED.some((p) => p.test(transcript))) return null;
  return "このリポジトリでは、作業の前に poteto-mode スキルを読み込み、その手順書（playbook）に沿って進める決まりです。Skill ツールで poteto-mode を呼んでから、もう一度試してください。";
}

function brokenRepoRule({ cmd, git, repo }) {
  const gh = ghInvocation(cmd);
  const publishes = ["commit", "push", "merge"].includes(git?.sub) || (gh?.group === "pr" && ["create", "merge"].includes(gh.action));
  if (!publishes) return null;
  return `${repo.error}。${CONFIG_FILE} を直すまで、commit、push、PR の作成とマージはできません。`;
}

export function decide(event, { readRepo: read, lookupPullRequest, readTranscript, listAdded = () => [] }) {
  const readRepo = (path) => {
    try {
      return read(path);
    } catch (error) {
      return { state: "broken", error: error.message };
    }
  };
  const tool = event.tool_name;
  const input = event.tool_input ?? {};
  if (dismissalIn(tool, input, event.cwd)) return { rule: "no-dismissing-spec-findings", reason: DISMISS_REASON };

  if (EDIT_TOOLS.has(tool)) {
    const reason = keepRulesOn(input);
    if (reason) return { rule: "keep-rules-on", reason };
    const path = input.file_path ?? input.notebook_path;
    const fileRepo = readRepo(path ? dirname(resolve(event.cwd, path)) : event.cwd);
    const poteto = potetoRule({ event, repo: fileRepo, readTranscript });
    return poteto ? { rule: "poteto-mode-first", reason: poteto } : null;
  }

  if (tool !== "Bash") return null;
  const repos = new Map();
  const branchMoves = new Map();
  for (const cmd of commands(input.command ?? "", event.cwd)) {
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
      const reason = rule.check({ cmd, git, repo, lookupPullRequest, listAdded });
      if (reason) return { rule: rule.id, reason };
    }
    if (git?.sub === "commit") {
      const reason = potetoRule({ event, repo, readTranscript });
      if (reason) return { rule: "poteto-mode-first", reason };
    }
    const moved = branchAfter(git);
    if (moved !== undefined && found.root) branchMoves.set(found.root, moved);
  }
  return null;
}
