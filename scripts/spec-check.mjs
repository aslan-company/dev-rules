// Checks the specs of the repository in the current folder.
//   node spec-check.mjs                       form of every spec, links between specs, acceptance IDs against tests
//   node spec-check.mjs --base origin/develop --head spec/12-x [--body-file body.md]
//                                             also what this pull request may change. Run it on the merged tree
//                                             (the pull request's merge ref); the settings come from the merge base,
//                                             so a pull request cannot loosen the rules that judge it.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { CONFIG_FILE, parseConfig, readRepo } from "./lib/repo.mjs";
import { checkPullRequest, isSpecPath, lintSpecs, parseSpec, pullRequestKind } from "./lib/spec.mjs";

const skipDirs = new Set(["node_modules", "dist", "build", ".git", ".turbo", "tmp", "vendor", "test-results", "playwright-report"]);

function walk(dir, keep, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) walk(path, keep, out);
    } else if (keep(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

function main() {
  const { values: args } = parseArgs({
    options: { base: { type: "string" }, head: { type: "string" }, "body-file": { type: "string" } },
  });
  const repo = readRepo(process.cwd());
  if (repo.state === "not-git") throw new Error("git リポジトリの中で実行してください");
  const root = repo.root;
  const git = (...a) =>
    execFileSync("git", ["-c", "core.quotePath=false", ...a], {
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

  let mergeBase = null;
  if (args.base) {
    try {
      mergeBase = git("merge-base", args.base, "HEAD").trim();
    } catch {
      throw new Error(`${args.base} と今のコミットの共通の祖先が見つかりません（git fetch で ${args.base} を取ってきてください）`);
    }
  }
  const baseConfig = mergeBase ? show(mergeBase, CONFIG_FILE) : null;
  const config = baseConfig !== null ? parseConfig(baseConfig, `${args.base} の ${CONFIG_FILE}`) : repo.config;
  if (!config?.spec) {
    console.log(`spec-check: ${CONFIG_FILE} に spec がないので、仕様の確認はしません`);
    return 0;
  }
  const settings = config.spec;
  const testFile = new RegExp(settings.testFile);
  const read = (path) => ({ path: relative(root, path), text: readFileSync(path, "utf8") });
  const specDir = join(root, settings.dir);
  const specs = existsSync(specDir)
    ? readdirSync(specDir)
        .map((name) => `${settings.dir}/${name}`)
        .filter((path) => isSpecPath(path, settings.dir))
        .map((path) => parseSpec(read(join(root, path))))
    : [];
  const tests = settings.testDirs
    .map((dir) => join(root, dir))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => walk(dir, (name) => testFile.test(name)))
    .map(read);

  const findings = lintSpecs(specs, tests);

  if (mergeBase) {
    const changed = git("diff", "-z", "--name-only", "--no-renames", mergeBase, "HEAD")
      .split("\0")
      .filter(Boolean)
      .map((path) => ({ path, before: show(mergeBase, path), after: show("HEAD", path) }));
    const specsBefore = git("ls-tree", "-z", "--name-only", mergeBase, `${settings.dir}/`)
      .split("\0")
      .filter((path) => isSpecPath(path, settings.dir))
      .map((path) => parseSpec({ path, text: show(mergeBase, path) }));
    const head = args.head ?? git("rev-parse", "--abbrev-ref", "HEAD").trim();
    const base = args.base.replace(/^origin\//, "");
    const kind = pullRequestKind({ base, head, trunk: config.trunk, release: config.release });
    const body = args["body-file"] ? readFileSync(args["body-file"], "utf8") : "";
    const label = { spec: "仕様", release: "リリース", work: "実装" }[kind];
    console.log(`spec-check: ${label}の PR として、変えたファイル ${changed.length} 件を確かめます`);
    findings.push(...checkPullRequest({ kind, changed, specsBefore, specsAfter: specs, body, spec: settings }));
  }

  for (const f of findings) console.log(`${f.level === "error" ? "✗" : "!"} ${f.path}: ${f.message}`);
  const errors = findings.filter((f) => f.level === "error").length;
  console.log(`spec-check: 仕様 ${specs.length} 件、エラー ${errors} 件、警告 ${findings.length - errors} 件`);
  return errors > 0 ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.log(`✗ spec-check: ${error.message}`);
  process.exitCode = 2;
}
