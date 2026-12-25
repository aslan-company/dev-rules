// Has Claude review specs (docs/specs/spec-review.md) and reports one of PASS, FAIL, NEEDS_DECISION, INCONCLUSIVE, ERROR.
//   node spec-review.mjs --local [--base origin/develop]       before a push, on the current branch's commits
//   node spec-review.mjs --base origin/develop --head spec/12-x --pr 12 --repo owner/name
//                                                              in CI, on the merged tree; posts the result on the PR
//   node spec-review.mjs --full [--repo owner/name --issue]    the whole spec set; with --issue, opens a spec-conflict issue
// Exit code: 0 for PASS, 1 for FAIL, NEEDS_DECISION and INCONCLUSIVE, 2 for ERROR.
// Needs the claude CLI with CLAUDE_CODE_OAUTH_TOKEN; in CI also GH_TOKEN. --dry-run prints the material and calls nothing.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { say } from "./lib/messages.mjs";
import { openPullRequest } from "./lib/pull.mjs";
import {
  buildUserPrompt,
  collectDismissals,
  CONFLICT_LABEL,
  EXIT,
  latestReview,
  renderComment,
  renderIssue,
  renderReport,
  review,
  SCHEMA,
} from "./lib/review.mjs";
import { changeMemoPath, isSpecPath, parseSpec } from "./lib/spec.mjs";

const MODEL = "claude-opus-5-5";
const REVIEWER = "github-actions[bot]";
// A translation such as docs/specs/booking.ja.md is not reviewed; its spec is.
const TRANSLATION = /\.[a-z]{2}\.md$/;
const PROMPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "prompts");

function gh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });
}

// The prompts come from dev-rules itself, never from the repository under review.
function loadPrompts(lang) {
  const dir = join(PROMPTS, existsSync(join(PROMPTS, lang)) ? lang : "en");
  const common = readFileSync(join(dir, "common.md"), "utf8");
  return Object.fromEntries(["quality", "consistency", "full"].map((name) => [name, `${common}\n${readFileSync(join(dir, `${name}.md`), "utf8")}`]));
}

// Tracked markdown files only, read from git: a symlink cannot pull in a file from outside the repository.
// Change memos and translations are not part of the spec set.
function specSet(git, show, settings) {
  const memos = `${settings.dir}/changes/`;
  return git("ls-files", "-s", "-z", "--", ...settings.paths)
    .split("\0")
    .filter(Boolean)
    .map((line) => ({ mode: line.split(" ")[0], path: line.slice(line.indexOf("\t") + 1) }))
    .filter((f) => f.mode === "100644" && f.path.endsWith(".md") && !TRANSLATION.test(f.path) && !f.path.startsWith(memos))
    .map((f) => ({ path: f.path, text: show("HEAD", f.path) }));
}

// Runs Claude Code itself, so the review uses the Claude subscription behind CLAUDE_CODE_OAUTH_TOKEN
// (made with `claude setup-token`), not API billing. No tools and a fresh session: Claude reads only what it is given.
function claude(prompts, m) {
  return (call, dismissed) => {
    const system = [prompts[call.prompt], dismissed].filter(Boolean).join("\n\n");
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    let out;
    try {
      out = execFileSync(
        "claude",
        [
          "-p",
          "--model", MODEL,
          "--effort", "high",
          "--tools", "",
          "--strict-mcp-config",
          "--setting-sources", "",
          "--no-session-persistence",
          "--max-turns", "5",
          "--output-format", "json",
          "--json-schema", JSON.stringify(SCHEMA),
          "--system-prompt", system,
        ],
        { input: buildUserPrompt(call), encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024, timeout: 12 * 60 * 1000 },
      );
    } catch (error) {
      out = error.stdout;
      if (!out) throw new Error(m.cannotStart(error.message));
    }
    const result = JSON.parse(out);
    if (result.is_error || !result.structured_output) throw new Error(m.noAnswer(String(result.result ?? result.subtype).slice(0, 300)));
    return result.structured_output;
  };
}

function comments(repo, number) {
  return JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/${number}/comments`]))
    .flat()
    .map((c) => ({ author: c.user.login, body: c.body ?? "", fromReviewer: c.user.login === REVIEWER, edited: c.updated_at !== c.created_at }));
}

function admins(repo) {
  const known = new Map();
  return (login) => {
    if (!known.has(login)) {
      let level = "none";
      try {
        level = gh(["api", `repos/${repo}/collaborators/${login}/permission`, "--jq", ".permission"]).trim();
      } catch {}
      known.set(login, level === "admin");
    }
    return known.get(login);
  };
}

// The open spec-conflict issues the full review opened, each with its body as the first comment.
function conflictIssues(repo) {
  return JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/issues?state=open&labels=${CONFLICT_LABEL}&per_page=100`]))
    .flat()
    .filter((i) => !i.pull_request && i.user.login === REVIEWER)
    .map((i) => [{ author: i.user.login, body: i.body ?? "", fromReviewer: true, edited: false }, ...comments(repo, i.number)]);
}

function localStore(git) {
  const dir = join(resolve(git("rev-parse", "--git-common-dir").trim()), "dev-rules");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      base: { type: "string" },
      head: { type: "string" },
      pr: { type: "string" },
      repo: { type: "string" },
      local: { type: "boolean" },
      full: { type: "boolean" },
      issue: { type: "boolean" },
      "dry-run": { type: "boolean" },
    },
  });
  const probe = openPullRequest(process.cwd());
  const base = args.full ? undefined : (args.base ?? `origin/${probe.config?.trunk ?? "develop"}`);
  const { git, show, mergeBase, config } = openPullRequest(process.cwd(), base);
  const lang = config?.lang ?? "en";
  const m = say(lang);
  if (!config?.spec) {
    console.log(m.specReviewOff());
    return 0;
  }
  if (!args["dry-run"] && !process.env.CLAUDE_CODE_OAUTH_TOKEN) throw new Error(m.noToken());
  const settings = config.spec;
  const documents = specSet(git, show, settings);
  const prompts = loadPrompts(lang);
  const mode = args.full ? "full" : "diff";
  const branch = args.head ?? git("rev-parse", "--abbrev-ref", "HEAD").trim();
  const memoPath = changeMemoPath(settings.dir, branch);
  const diff = mergeBase ? git("diff", "--no-renames", mergeBase, "HEAD", "--", ...settings.paths, `:(exclude)${settings.dir}/changes`) : "";
  const changed = mergeBase
    ? git("diff", "-z", "--name-only", "--no-renames", mergeBase, "HEAD", "--", ...settings.paths).split("\0").filter((p) => isSpecPath(p, settings.dir))
    : [];
  const material = {
    mode,
    documents,
    changed,
    glossary: settings.paths.filter((p) => p.endsWith(".md")),
    diff,
    memo: memoPath ? (show("HEAD", memoPath) ?? "") : "",
    model: MODEL,
    prompts,
    lang,
  };

  // Dismissals and the last result: from the PR's comments in CI, from the open spec-conflict issues for a full
  // review, and from .git/dev-rules/ before a push.
  let threads = [];
  let previous = null;
  const store = args.local ? localStore(git) : null;
  if (args.pr) threads = [comments(args.repo, args.pr)];
  else if (args.full && args.repo) threads = conflictIssues(args.repo);
  if (store) previous = readJson(join(store, "last.json"));
  else if (threads.length > 0) previous = latestReview(threads.flat());
  const canDismiss = args.repo ? admins(args.repo) : () => false;
  const dismissed = threads.flatMap((t) => collectDismissals(t, canDismiss));

  if (args["dry-run"]) {
    console.log(m.dryRun(documents.length, diff.length, dismissed.length));
    return 0;
  }

  const outcome = review({ ...material, dismissed, previous, ask: claude(prompts, m) });
  const tryRev = (ref) => {
    try {
      return git("rev-parse", "--verify", "--quiet", ref).trim();
    } catch {
      return undefined;
    }
  };
  const shas = { baseSha: mergeBase ?? undefined, headSha: tryRev("HEAD^2") ?? tryRev("HEAD"), mergeSha: tryRev("HEAD") };
  console.log(renderReport(outcome, { shas, lang }));

  if (store) {
    const saved = { ...JSON.parse(JSON.stringify(outcome)), ...shas };
    writeFileSync(join(store, "last.json"), JSON.stringify(saved));
    writeFileSync(join(store, `${git("rev-parse", "HEAD^{tree}").trim()}.json`), JSON.stringify(saved));
  } else if (args.pr) {
    // A reused result is recorded again under the new merge commit, so a moved base never passes on an old one.
    if (!outcome.reused || previous?.mergeSha !== shas.mergeSha) {
      const file = join(tmpdir(), "spec-review.md");
      writeFileSync(file, renderComment(outcome, { shas, lang }));
      gh(["api", `repos/${args.repo}/issues/${args.pr}/comments`, "-F", `body=@${file}`]);
    }
  } else if (args.full && args.issue && outcome.problems.length + outcome.decisions.length > 0 && !outcome.reused) {
    const specs = documents.filter((d) => isSpecPath(d.path, settings.dir)).map((d) => parseSpec(d, lang));
    const issue = renderIssue(outcome, specs, { shas, lang });
    gh(["api", `repos/${args.repo}/issues`, "--input", "-"], JSON.stringify(issue));
  }
  return EXIT[outcome.result];
}

try {
  process.exitCode = await main();
} catch (error) {
  console.log(`✗ spec-review: ${error.message}`);
  process.exitCode = 2;
}
