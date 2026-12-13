import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const CONFIG_FILE = ".dev-rules.json";

const DEFAULTS = {
  trunk: "develop",
  release: "main",
  branchTypes: ["feat", "fix", "docs", "ci", "chore", "refactor", "test", "perf", "build", "revert"],
  potetoMode: true,
};

function git(cwd, args) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

// A folder is one of: not a git repository, a repository without the rules yet, or a managed repository.
export function readRepo(path) {
  let cwd = path;
  while (!existsSync(cwd) && dirname(cwd) !== cwd) cwd = dirname(cwd);
  const root = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) return { state: "not-git" };
  const branch = git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) return { state: "unmanaged", root, branch };
  const config = { ...DEFAULTS, ...JSON.parse(readFileSync(file, "utf8")) };
  return { state: "managed", root, branch, config };
}

export function branchPattern(config) {
  return new RegExp(`^(${config.branchTypes.join("|")})/(\\d+)-[a-z0-9][a-z0-9-]*$`);
}

export function protectedBranches(config) {
  return [config.trunk, config.release];
}

export { DEFAULTS };
