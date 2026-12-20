// Has Claude check a spec pull request against the whole spec set, posts the findings on the pull request,
// and fails while any finding is left. Run in CI on the merged tree:
//   node spec-review.mjs --base origin/develop --pr 12 --repo owner/name --body-file body.md [--dry-run]
// Needs the claude CLI with CLAUDE_CODE_OAUTH_TOKEN, and GH_TOKEN with pull-requests: write. --dry-run prints the prompt and calls nothing.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openPullRequest } from "./lib/pull.mjs";
import {
  buildUserPrompt,
  collectDismissals,
  dismissedPrompt,
  findingsSchema,
  inputHash,
  latestReview,
  numbered,
  renderComment,
  systemPrompt,
} from "./lib/review.mjs";
import { say } from "./lib/messages.mjs";

const MODEL = "claude-opus-5-5";
// A translation such as docs/specs/booking.ja.md is not reviewed; its spec is.
const TRANSLATION = /\.[a-z]{2}\.md$/;
let lang = "en";
const REVIEWER = "github-actions[bot]";

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// Tracked markdown files only, read from git: a symlink cannot pull in a file from outside the repository.
function documents(git, show, paths) {
  return git("ls-files", "-s", "-z", "--", ...paths)
    .split("\0")
    .filter(Boolean)
    .map((line) => ({ mode: line.split(" ")[0], path: line.slice(line.indexOf("\t") + 1) }))
    .filter((f) => f.mode === "100644" && f.path.endsWith(".md"))
    .map((f) => ({ path: f.path, text: show("HEAD", f.path) }));
}

// Runs Claude Code itself, so the review uses the Claude subscription behind CLAUDE_CODE_OAUTH_TOKEN
// (made with `claude setup-token`), not API billing. No tools: Claude only reads what it is given.
// The dismissals go in the system prompt, apart from the material, so nothing in the material can pose as one.
function ask(userPrompt, dismissed, lang) {
  const m = say(lang);
  const base = systemPrompt(lang);
  const system = dismissed ? `${base}\n\n${dismissed}` : base;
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
        "--json-schema", JSON.stringify(findingsSchema(lang)),
        "--system-prompt", system,
      ],
      { input: userPrompt, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024, timeout: 25 * 60 * 1000 },
    );
  } catch (error) {
    out = error.stdout;
    if (!out) throw new Error(m.cannotStart(error.message));
  }
  const result = JSON.parse(out);
  if (result.is_error || !result.structured_output) {
    throw new Error(m.noAnswer(String(result.result ?? result.subtype).slice(0, 300)));
  }
  return result.structured_output.findings;
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      base: { type: "string" },
      pr: { type: "string" },
      repo: { type: "string" },
      "body-file": { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  const { git, show, mergeBase, config } = openPullRequest(process.cwd(), args.base);
  lang = config?.lang ?? "en";
  const m = say(lang);
  if (!config?.spec) {
    console.log(m.specReviewOff());
    return 0;
  }
  if (!args["dry-run"] && !process.env.CLAUDE_CODE_OAUTH_TOKEN) throw new Error(m.noToken());
  const paths = config.spec.paths;
  const docs = documents(git, show, paths).filter((d) => !TRANSLATION.test(d.path));
  const diff = git("diff", "--no-renames", mergeBase, "HEAD", "--", ...paths);
  const body = args["body-file"] ? readFileSync(args["body-file"], "utf8") : "";

  const permissions = new Map();
  const canDismiss = (login) => {
    if (!permissions.has(login)) {
      let level = "none";
      try {
        level = gh(["api", `repos/${args.repo}/collaborators/${login}/permission`, "--jq", ".permission"]).trim();
      } catch {}
      permissions.set(login, level === "admin");
    }
    return permissions.get(login);
  };
  const comments = args["dry-run"]
    ? []
    : JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${args.repo}/issues/${args.pr}/comments`]))
        .flat()
        .map((c) => ({
          author: c.user.login,
          body: c.body ?? "",
          fromReviewer: c.user.login === REVIEWER,
          edited: c.updated_at !== c.created_at,
        }));
  const dismissed = collectDismissals(comments, canDismiss);
  const userPrompt = buildUserPrompt({ documents: docs, diff, body, lang });
  const hash = inputHash(userPrompt, dismissed, lang);

  if (args["dry-run"]) {
    console.log(m.dryRun(docs.length, diff.length, dismissed.length));
    console.log(userPrompt);
    return 0;
  }

  const previous = latestReview(comments);
  let findings;
  if (previous?.hash === hash) {
    console.log(m.reuse());
    findings = previous.findings;
  } else {
    findings = numbered(ask(userPrompt, dismissedPrompt(dismissed, lang), lang));
  }
  for (const f of findings) console.log(m.findingLine(f));
  if (previous?.hash !== hash) {
    const sha = git("rev-parse", "HEAD").trim();
    const file = join(tmpdir(), "spec-review.md");
    writeFileSync(file, renderComment({ findings, dismissed, sha, hash, lang }));
    gh(["pr", "comment", args.pr, "--repo", args.repo, "--body-file", file]);
  }
  console.log(m.reviewSummary(findings.length, dismissed.length));
  return findings.length > 0 ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.log(`✗ spec-review: ${error.message}`);
  process.exitCode = 2;
}
