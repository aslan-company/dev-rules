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
  FINDINGS_SCHEMA,
  inputHash,
  latestReview,
  numbered,
  renderComment,
  SYSTEM_PROMPT,
} from "./lib/review.mjs";

const MODEL = "claude-opus-5-5";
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
function ask(userPrompt, dismissed) {
  const system = dismissed ? `${SYSTEM_PROMPT}\n\n${dismissed}` : SYSTEM_PROMPT;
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
        "--json-schema", JSON.stringify(FINDINGS_SCHEMA),
        "--system-prompt", system,
      ],
      { input: userPrompt, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024, timeout: 25 * 60 * 1000 },
    );
  } catch (error) {
    out = error.stdout;
    if (!out) throw new Error(`Claude Code を起動できませんでした: ${error.message}`);
  }
  const result = JSON.parse(out);
  if (result.is_error || !result.structured_output) {
    throw new Error(`Claude Code のレビューが答えを返しませんでした: ${String(result.result ?? result.subtype).slice(0, 300)}`);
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
  if (!config?.spec) {
    console.log("spec-review: .dev-rules.json に spec がないので、仕様の整合チェックはしません");
    return 0;
  }
  if (!args["dry-run"] && !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    throw new Error("CLAUDE_CODE_OAUTH_TOKEN がありません。claude setup-token で作ったトークンを、リポジトリの Settings → Secrets and variables → Actions に登録してください");
  }
  const paths = config.spec.paths;
  const docs = documents(git, show, paths);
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
  const userPrompt = buildUserPrompt({ documents: docs, diff, body });
  const hash = inputHash(userPrompt, dismissed);

  if (args["dry-run"]) {
    console.log(`spec-review: 文書 ${docs.length} 件、差分 ${diff.length} 文字、外した指摘 ${dismissed.length} 件`);
    console.log(userPrompt);
    return 0;
  }

  const previous = latestReview(comments);
  let findings;
  if (previous?.hash === hash) {
    console.log("spec-review: 仕様も本文も外した指摘も前回と同じなので、前回のレビューを使います");
    findings = previous.findings;
  } else {
    findings = numbered(ask(userPrompt, dismissedPrompt(dismissed)));
  }
  for (const f of findings) console.log(`✗ ${f.id}（${f.kind}）${f.specs.join("、")}: ${f.summary}\n  ${f.detail}\n  直し方: ${f.suggestion}`);
  if (previous?.hash !== hash) {
    const sha = git("rev-parse", "HEAD").trim();
    const file = join(tmpdir(), "spec-review.md");
    writeFileSync(file, renderComment({ findings, dismissed, sha, hash }));
    gh(["pr", "comment", args.pr, "--repo", args.repo, "--body-file", file]);
  }
  console.log(`spec-review: 指摘 ${findings.length} 件、外した指摘 ${dismissed.length} 件`);
  return findings.length > 0 ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.log(`✗ spec-review: ${error.message}`);
  process.exitCode = 2;
}
