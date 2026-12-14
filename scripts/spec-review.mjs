// Has Claude check a spec pull request against the whole spec set, posts the findings on the pull request,
// and fails while any finding is left. Run in CI on the merged tree:
//   node spec-review.mjs --base origin/develop --pr 12 --repo owner/name --body-file body.md [--dry-run]
// Needs ANTHROPIC_API_KEY, and GH_TOKEN with pull-requests: write. --dry-run prints the prompt and calls nothing.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openPullRequest } from "./lib/pull.mjs";
import { buildUserPrompt, collectDismissals, FINDINGS_SCHEMA, numbered, renderComment, SYSTEM_PROMPT } from "./lib/review.mjs";

const MODEL = "claude-opus-5-5";
const REVIEWER = "github-actions[bot]";

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function documentsUnder(root, path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return path.endsWith(".md") ? [path] : [];
  return readdirSync(full).flatMap((name) => documentsUnder(root, `${path}/${name}`));
}

async function ask(userPrompt) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const message = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      cache_control: { type: "ephemeral" },
      output_config: { effort: "high", format: { type: "json_schema", schema: FINDINGS_SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    })
    .finalMessage();
  if (message.stop_reason === "refusal") throw new Error(`Claude がレビューを断りました（${message.stop_details?.category ?? "理由不明"}）`);
  if (message.stop_reason === "max_tokens") throw new Error("レビューの答えが長すぎて途中で切れました");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text).findings;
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
  const { root, git, mergeBase, config } = openPullRequest(process.cwd(), args.base);
  if (!config?.spec) {
    console.log("spec-review: .dev-rules.json に spec がないので、仕様の整合チェックはしません");
    return 0;
  }
  const paths = config.spec.paths;
  const documents = paths.flatMap((p) => documentsUnder(root, p)).map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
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
        .map((c) => ({ author: c.user.login, body: c.body ?? "", fromReviewer: c.user.login === REVIEWER }));
  const dismissed = collectDismissals(comments, canDismiss);
  const userPrompt = buildUserPrompt({ documents, diff, body, dismissed });

  if (args["dry-run"]) {
    console.log(`spec-review: 文書 ${documents.length} 件、差分 ${diff.length} 文字、外した指摘 ${dismissed.length} 件`);
    console.log(userPrompt);
    return 0;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY がありません。リポジトリの Settings → Secrets and variables → Actions に登録してください");
  }

  const findings = numbered(await ask(userPrompt));
  const sha = git("rev-parse", "HEAD").trim();
  const file = join(tmpdir(), "spec-review.md");
  writeFileSync(file, renderComment({ findings, dismissed, sha }));
  gh(["pr", "comment", args.pr, "--repo", args.repo, "--body-file", file]);
  for (const f of findings) console.log(`✗ ${f.id}（${f.kind}）${f.specs.join("、")}: ${f.summary}`);
  console.log(`spec-review: 指摘 ${findings.length} 件、外した指摘 ${dismissed.length} 件`);
  return findings.length > 0 ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.log(`✗ spec-review: ${error.message}`);
  process.exitCode = 2;
}
