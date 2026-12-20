// A pull request as CI sees it: the merged tree checked out, the base branch fetched.
import { execFileSync } from "node:child_process";
import { say } from "./messages.mjs";
import { CONFIG_FILE, parseConfig, readRepo } from "./repo.mjs";

export function gitIn(root) {
  const git = (...args) =>
    execFileSync("git", ["-c", "core.quotePath=false", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  const show = (ref, path) => {
    try {
      return git("show", `${ref}:${path}`);
    } catch {
      return null;
    }
  };
  return { git, show };
}

// The settings come from the merge base, so a pull request cannot loosen the rules that judge it.
// A base without the settings file has no rules yet: the pull request that adds them is judged by none.
export function openPullRequest(cwd, base) {
  const repo = readRepo(cwd);
  const m = say(repo.config?.lang);
  if (repo.state === "not-git") throw new Error(m.notGitRepo());
  const { git, show } = gitIn(repo.root);
  let mergeBase = null;
  if (base) {
    try {
      mergeBase = git("merge-base", base, "HEAD").trim();
    } catch {
      throw new Error(m.noMergeBase(base));
    }
  }
  const baseConfig = mergeBase ? show(mergeBase, CONFIG_FILE) : null;
  const config = !mergeBase ? repo.config : baseConfig === null ? null : parseConfig(baseConfig, `${CONFIG_FILE} (${base})`);
  const changedPaths = () =>
    git("diff", "-z", "--name-only", "--no-renames", mergeBase, "HEAD")
      .split("\0")
      .filter(Boolean);
  return { root: repo.root, git, show, mergeBase, config, changedPaths };
}
