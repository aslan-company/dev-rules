import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const CONFIG_FILE = ".dev-rules.json";

export const DEFAULTS = {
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

function parseConfig(text, where) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${where} を JSON として読めません: ${error.message}`);
  }
  const config = { ...DEFAULTS, ...raw };
  const ok =
    typeof config.trunk === "string" &&
    typeof config.release === "string" &&
    Array.isArray(config.branchTypes) &&
    config.branchTypes.every((t) => typeof t === "string" && /^[a-z]+$/.test(t)) &&
    typeof config.potetoMode === "boolean";
  if (!ok) throw new Error(`${where} の形が違います（trunk と release は文字列、branchTypes は小文字の英字の配列、potetoMode は true か false）`);
  return config;
}

// A folder is one of: not a git repository, a repository without the rules yet, or a managed repository.
// A checkout whose tree lacks the config (an old branch, or main before the first release) still counts
// as managed when the remote's default branch or develop has it.
export function readRepo(path) {
  let cwd = path;
  while (!existsSync(cwd) && dirname(cwd) !== cwd) cwd = dirname(cwd);
  const root = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) return { state: "not-git" };
  const branch = git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const file = join(root, CONFIG_FILE);
  if (existsSync(file)) {
    return { state: "managed", root, branch, config: parseConfig(readFileSync(file, "utf8"), CONFIG_FILE) };
  }
  for (const ref of ["origin/HEAD", "origin/develop", "origin/main"]) {
    const text = git(root, ["show", `${ref}:${CONFIG_FILE}`]);
    if (text !== null) return { state: "managed", root, branch, config: parseConfig(text, `${ref} の ${CONFIG_FILE}`) };
  }
  return { state: "unmanaged", root, branch };
}

export function branchPattern(config) {
  return new RegExp(`^(${config.branchTypes.join("|")})/(\\d+)-[a-z0-9][a-z0-9-]*$`);
}

export function protectedBranches(config) {
  return [config.trunk, config.release];
}
