// A pull request as CI sees it: the merged tree checked out, the base branch fetched.
import { execFileSync } from "node:child_process";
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
export function openPullRequest(cwd, base) {
  const repo = readRepo(cwd);
  if (repo.state === "not-git") throw new Error("git リポジトリの中で実行してください");
  const { git, show } = gitIn(repo.root);
  let mergeBase = null;
  if (base) {
    try {
      mergeBase = git("merge-base", base, "HEAD").trim();
    } catch {
      throw new Error(`${base} と今のコミットの共通の祖先が見つかりません（git fetch で ${base} を取ってきてください）`);
    }
  }
  const baseConfig = mergeBase ? show(mergeBase, CONFIG_FILE) : null;
  const config = baseConfig !== null ? parseConfig(baseConfig, `${base} の ${CONFIG_FILE}`) : repo.config;
  const changedPaths = () =>
    git("diff", "-z", "--name-only", "--no-renames", mergeBase, "HEAD")
      .split("\0")
      .filter(Boolean);
  return { root: repo.root, git, show, mergeBase, config, changedPaths };
}
