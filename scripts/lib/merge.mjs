// Finds the ways a command or tool call can merge a pull request or move a branch on GitHub without git push,
// so that the merge rules apply to all of them and not only to gh pr merge.
import { basename } from "node:path";
import { flagValue, ghInvocation, hasFlag, positionals } from "./shell.mjs";

const PR_MERGE_VALUE_FLAGS = ["--body", "-b", "--body-file", "-F", "--subject", "-t", "--match-head-commit", "--author-email", "-A", "--repo", "-R"];
const API_VALUE_FLAGS = [
  "-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "--input", "-q", "--jq", "-t", "--template", "-p", "--preview", "--hostname", "--cache",
];
const API_BODY_FLAGS = ["-f", "--raw-field", "-F", "--field", "--input"];
const HTTP_CLIENTS = new Set(["curl", "wget", "http", "https", "xh"]);
const MERGE_MUTATION = /\b(mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch|updateRefs?)\b/;
const MERGE_TOOL = /^mcp__.*(merge_pull_request|merge_pr|enable_pr_auto_merge|enable_auto_merge)$/;

// The value of -X PUT, -XPUT, -sX PUT, --method PUT, --request=PUT, or (httpie) a bare PUT.
function methodOf(args) {
  const at = args.findIndex((a) => /^-[A-Za-z]*X/.test(a));
  const short = at === -1 ? undefined : args[at].replace(/^-[A-Za-z]*?X=?/, "") || args[at + 1];
  const named = short ?? flagValue(args, ["--method", "--request"]);
  return (named ?? args.find((a) => /^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(a)))?.toUpperCase();
}

// A call to GitHub's API: { path, method, args }. path has no host, leading slash or query string.
function apiCall(cmd) {
  const gh = ghInvocation(cmd);
  if (gh?.group === "api") {
    const args = cmd.words.slice(2);
    const endpoint = positionals(args, API_VALUE_FLAGS)[0] ?? "";
    const writes = args.some((a) => API_BODY_FLAGS.some((f) => a === f || a.startsWith(`${f}=`) || (/^-[fF]$/.test(f) && a.startsWith(f))));
    return { path: cleanPath(endpoint), method: methodOf(args) ?? (writes ? "POST" : "GET"), args };
  }
  if (HTTP_CLIENTS.has(basename(cmd.words[0] ?? ""))) {
    const args = cmd.words.slice(1);
    const url = args.find((a) => /api\.github\.com\//.test(a));
    if (!url) return null;
    const uploads = args.some((a) => /^(-T|--upload-file)/.test(a));
    const sends = args.some((a) => /^(-d|--data|--json|--post-)/.test(a));
    return { path: cleanPath(url), method: methodOf(args) ?? (uploads ? "PUT" : sends ? "POST" : "GET"), args };
  }
  return null;
}

function cleanPath(endpoint) {
  return endpoint
    .replace(/^.*api\.github\.com\//, "")
    .replace(/^\//, "")
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "");
}

// Everything the call sends: its arguments, its stdin, and the files it names with @file or --input file.
function sent(call, cmd, readFile) {
  const files = call.args.flatMap((a) => /(?:^|=)@(.+)$/.exec(a)?.[1] ?? []);
  const input = flagValue(call.args, ["--input"]);
  if (input !== undefined) files.push(input);
  return [...call.args, cmd.stdin ?? "", ...files.map((f) => readFile(f) ?? "")].join("\n");
}

function methodIn(text) {
  return /merge_method["']?\s*[=:]+\s*["']?(squash|rebase)/i.exec(text)?.[1].toLowerCase() ?? "merge";
}

// The merge this command makes, or null. { target, repoName, method, auto } can be checked against the PR;
// { unchecked: true } is a merge whose PR the hook cannot tell.
export function mergeAttempt(cmd, readFile = () => undefined) {
  const gh = ghInvocation(cmd);
  if (gh?.group === "pr" && gh.action === "merge") {
    return {
      target: positionals(gh.args, PR_MERGE_VALUE_FLAGS)[0],
      repoName: flagValue(gh.args, ["--repo", "-R"]),
      method: hasFlag(gh.args, ["--squash", "-s", "--rebase", "-r"]) ? "other" : "merge",
      auto: hasFlag(gh.args, ["--admin", "--auto"]),
    };
  }

  const words = cmd.words;
  // pstack's merge-gate runs gh pr merge --squash inside the script. With --check it only reports.
  if (words.slice(0, 3).some((w) => /^merge-gate(-cli\.ts)?$/.test(basename(w)))) {
    const runs = !["cat", "ls", "head", "tail", "less", "grep", "rg", "sed", "wc", "git"].includes(words[0]);
    return runs && !words.includes("--check") && !words.includes("--help") ? { method: "squash" } : null;
  }
  if (words[0] === "origin" && words[1] === "pr" && words[2] === "merge") return { unchecked: true };

  const call = apiCall(cmd);
  if (!call) return null;
  if (call.path === "graphql") return MERGE_MUTATION.test(sent(call, cmd, readFile)) ? { unchecked: true } : null;
  if (["GET", "HEAD"].includes(call.method)) return null;
  if (/(^|\/)pulls\/[^/]+\/(ccr\/)?auto_merge$/.test(call.path)) return call.method === "DELETE" ? null : { method: "merge", auto: true };
  const pull = /^(?:repos\/([^/]+\/[^/]+)\/)?(?:.*\/)?pulls\/([^/]+)\/merge$/.exec(call.path);
  if (!pull) return null;
  const [, repoName, target] = pull;
  if (!/^\d+$/.test(target) || /\$/.test(repoName ?? "$")) return { unchecked: true };
  return { target, repoName: repoName.includes("{") ? undefined : repoName, method: methodIn(sent(call, cmd, readFile)) };
}

// The branch a GitHub API call moves or deletes: { branch }, with branch undefined when it cannot be told. Null for any other command.
export function branchUpdate(cmd) {
  const call = apiCall(cmd);
  if (!call || ["GET", "HEAD"].includes(call.method)) return null;
  const known = (name) => (name === undefined || /[$`]/.test(name) ? undefined : name);
  const ref = /^repos\/.+\/git\/refs\/heads\/(.+)$/.exec(call.path);
  if (ref) return { branch: known(ref[1]) };
  if (/^repos\/[^/]+\/[^/]+\/merges$/.test(call.path)) {
    return { branch: known(/(?:^|[\n{,"'\s])base["']?\s*[=:]\s*["']?([^\s"',}]+)/.exec(call.args.join("\n"))?.[1]) };
  }
  return null;
}

export function isMergeTool(tool) {
  return MERGE_TOOL.test(tool ?? "");
}

export function toolMerge(tool, input) {
  const number = input.pullNumber ?? input.pull_number ?? input.number;
  if (!/^\d+$/.test(String(number ?? "")) || !input.owner || !input.repo) return { unchecked: true };
  return {
    target: String(number),
    repoName: `${input.owner}/${input.repo}`,
    method: input.merge_method ?? input.mergeMethod ?? "merge",
    auto: /auto_merge$/.test(tool),
  };
}
