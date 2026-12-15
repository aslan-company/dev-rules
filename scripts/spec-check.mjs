// Checks the specs of the repository in the current folder.
//   node spec-check.mjs                       form of every spec, links between specs, acceptance IDs against tests
//   node spec-check.mjs --base origin/develop --head spec/12-x [--body-file body.md]
//                                             also what this pull request may change. Run it on the merged tree
//                                             (the pull request's merge ref).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { CONFIG_FILE } from "./lib/repo.mjs";
import { openPullRequest } from "./lib/pull.mjs";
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
  const { root, git, show, mergeBase, config, changedPaths } = openPullRequest(process.cwd(), args.base);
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
    const changed = changedPaths().map((path) => ({ path, before: show(mergeBase, path), after: show("HEAD", path) }));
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
