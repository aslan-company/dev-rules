import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { MESSAGES } from "../scripts/lib/messages.mjs";
import { DEFAULTS, parseConfig, SPEC_DEFAULTS } from "../scripts/lib/repo.mjs";
import { collectDismissals, renderComment, renderIssue, renderReport, review as runReview } from "../scripts/lib/review.mjs";
import { decide } from "../scripts/lib/rules.mjs";
import { checkPullRequest, isSpecPath, lintSpecs, parseSpec } from "../scripts/lib/spec.mjs";


function commitOn(branch, config) {
  const event = { tool_name: "Bash", tool_input: { command: "git commit -m x" }, cwd: "/repo" };
  return decide(event, {
    readRepo: () => ({ state: "managed", root: "/repo", branch, config }),
    lookupPullRequest: () => null,
  });
}

const jaSpec = ({ state = "合意", check = "c" } = {}) =>
  `# x\n\n- 状態: ${state}\n- 版: v1\n- 接頭辞: BOOK\n- 関わる仕様: なし\n\n## 受け入れ条件\n\n| ID | 種別 | 前提条件 | 操作 | 期待結果 | テスト |\n| -- | -- | -- | -- | -- | -- |\n| BOOK-01 | 正常 | a | b | ${check} | API |\n| BOOK-02 | 異常 | a | b | c | 単体+E2E |\n| BOOK-03 | 権限 | a | b | c | 手動 |\n\n## テストデータ\n\nなし\n\n## 非機能の条件\n\nなし\n`;

const enSpec = ({ state = "Agreed", related = "None" } = {}) =>
  `# x\n\n- Status: ${state}\n- Version: v1\n- Prefix: BOOK\n- Related specs: ${related}\n\n## Acceptance criteria\n\n| ID | Kind | Precondition | Action | Expected result | Test |\n| -- | -- | -- | -- | -- | -- |\n| BOOK-01 | Normal | a | b | c | API |\n| BOOK-02 | Error | a | b | c | Unit+E2E |\n| BOOK-03 | Permission | a | b | c | Manual |\n\n## Test data\n\nNone\n\n## Non-functional requirements\n\nNone\n`;

const errorsOf = (findings) => findings.filter((f) => f.level === "error").map((f) => f.message);
const workPr = (before, after, lang) =>
  errorsOf(checkPullRequest({ kind: "work", changed: [{ path: "docs/specs/booking.md", before, after }], specsAfter: [], spec: SPEC_DEFAULTS, lang }));

describe("messages", () => {
  test("every message exists in both languages", () => {
    assert.deepEqual(Object.keys(MESSAGES.ja).sort(), Object.keys(MESSAGES.en).sort());
  });
});

describe("language of the hooks", () => {
  test("LANG-01 a repository with lang ja is told why in Japanese", () => {
    assert.match(commitOn("develop", { ...DEFAULTS, lang: "ja" }).reason, /直接コミットしないでください/);
  });
  test("LANG-02 a repository without lang is told why in English", () => {
    const { lang, ...config } = DEFAULTS;
    assert.equal(lang, "en");
    assert.match(commitOn("develop", parseConfig(JSON.stringify(config), ".dev-rules.json")).reason, /^Do not commit directly on develop/);
  });
  test("LANG-03 an unknown lang is a config error, in English", () => {
    assert.throws(() => parseConfig('{"lang": "fr"}', ".dev-rules.json"), /lang is "en" or "ja"/);
    assert.throws(() => parseConfig('{"lang": "fr"}', ".dev-rules.json"), /^Error: \.dev-rules\.json has the wrong shape/);
  });
});

describe("rules given at the start of a conversation", () => {
  const start = (config) => {
    const dir = mkdtempSync(join(tmpdir(), "dev-rules-lang-"));
    execFileSync("git", ["init", "-q", dir]);
    writeFileSync(join(dir, ".dev-rules.json"), JSON.stringify(config));
    const script = new URL("../scripts/context.mjs", import.meta.url).pathname;
    const out = execFileSync("node", [script], { input: JSON.stringify({ cwd: dir }), encoding: "utf8" });
    return JSON.parse(out).hookSpecificOutput.additionalContext;
  };
  test("LANG-04 lang en gives rules.md, with spec paths joined by commas", () => {
    const text = start({ lang: "en", spec: true });
    assert.match(text, /^# Development rules/);
    assert.match(text, /PRs into `main` are the operator's items/);
    assert.match(text, /Spec PRs are the operator's items too/);
    assert.match(text, /docs\/specs, docs\/domain, docs\/adr, docs\/glossary\.md/);
  });
  test("LANG-05 lang ja gives rules.ja.md and rules-spec.ja.md, with spec paths joined by 、", () => {
    const text = start({ lang: "ja", spec: true });
    assert.match(text, /^# 開発の規約/);
    assert.match(text, /`main` 宛ての PR は、人が受け持つもの/);
    assert.match(text, /仕様が先、実装が後/);
    assert.match(text, /docs\/specs、docs\/domain、docs\/adr、docs\/glossary\.md/);
  });
});

describe("spec keyword sets", () => {
  const read = (text, lang = "en") => parseSpec({ path: "docs/specs/booking.md", text }, lang);
  const facts = ({ state, version, prefix, related, rows, errors }) => ({ state, version, prefix, related, rows: rows.map(({ id, kind, methods }) => ({ id, kind, methods })), errors });

  test("LANG-06 a spec in the English set reads the same as one in the Japanese set", () => {
    const en = read(enSpec());
    assert.deepEqual(en.errors, []);
    assert.deepEqual(facts(en), facts(read(jaSpec())));
    assert.deepEqual(errorsOf(lintSpecs([en], [{ path: "e2e/b.spec.ts", text: "BOOK-01 BOOK-02" }])), []);
  });
  test("LANG-07 a spec in the Japanese set is fine in a repository with lang en", () => {
    assert.deepEqual(read(jaSpec(), "en").errors, []);
  });
  test("LANG-08 mixing the sets in one spec is an error", () => {
    const mixed = enSpec().replace("## Acceptance criteria", "## 受け入れ条件");
    assert.ok(read(mixed).errors.some((e) => /one keyword set/.test(e)));
    assert.ok(read(mixed, "ja").errors.some((e) => /1 つの組の言葉/.test(e)));
  });
  test("LANG-09 an implementation PR may mark an English spec Implemented", () => {
    assert.deepEqual(workPr(enSpec(), enSpec({ state: "Implemented" }), "en"), []);
    assert.equal(workPr(enSpec({ state: "Draft" }), enSpec({ state: "Implemented" }), "en").length, 1);
  });
  test("LANG-10 an implementation PR cannot switch a spec to the other set", () => {
    assert.match(workPr(jaSpec(), enSpec(), "en").join(), /cannot rewrite specs/);
    assert.match(workPr(jaSpec(), enSpec(), "ja").join(), /仕様を書き換えられません/);
  });
  test("LANG-11 a translation beside a spec is not a spec", () => {
    const paths = ["docs/specs/booking.md", "docs/specs/booking.ja.md"].filter((p) => isSpecPath(p, "docs/specs"));
    assert.deepEqual(paths, ["docs/specs/booking.md"]);
    const specs = paths.map((path) => parseSpec({ path, text: enSpec() }));
    assert.deepEqual(errorsOf(lintSpecs(specs, [])), []);
  });
  test("LANG-12 No impact counts in a repository with lang ja", () => {
    const specs = [read(enSpec({ related: "messages.md" })), { ...read(jaSpec()), path: "docs/specs/messages.md", name: "messages.md", prefix: "MSG", rows: [] }];
    const check = (memo) =>
      errorsOf(checkPullRequest({ kind: "spec", changed: [{ path: "docs/specs/booking.md", before: "", after: "" }], specsAfter: specs, memo, spec: SPEC_DEFAULTS, lang: "ja" }));
    assert.equal(check("").length, 1);
    assert.deepEqual(check("No impact: messages.md the messages do not change"), []);
    assert.deepEqual(check("- 影響なし: messages.md 文面は同じ"), []);
  });
});

describe("spec review", () => {
  const doc = { path: "docs/specs/booking.md", text: "# Booking\n\nThe price is 1000 yen.\n" };
  const finding = { file: doc.path, location: "Price", summary: "Prices differ", quotes: [{ file: doc.path, text: "The price is 1000 yen." }], reason: "r" };
  const change = { file: doc.path, section: "Price", reason: "r", original: "The price is 1000 yen.", replacement: "The price is 1200 yen.", category: "AUTO_FIX", evidence: "1200" };
  const failed = (lang, extra = { findings: [finding] }) =>
    runReview({
      mode: "diff",
      documents: [doc],
      changed: [doc.path],
      diff: "+1200",
      memo: "",
      model: "m",
      prompts: { quality: "q", consistency: "c", full: "f" },
      lang,
      ask: (call) => ({ findings: [], mustChange: [], missingRelations: [], decisionsRequired: [], affectedAcceptanceCriteria: [], reviewedDocuments: call.documents.map((d) => d.path), ...(call.prompt === "consistency" ? extra : {}) }),
    });
  const prompt = (lang, name) => readFileSync(new URL(`../prompts/${lang}/${name}.md`, import.meta.url), "utf8");
  test("LANG-13 lang en asks Claude for English and heads the comment in English", () => {
    assert.match(prompt("en", "common"), /Write every text field in English\./);
    assert.match(prompt("ja", "common"), /文章の欄はすべて日本語で書きます。/);
    const body = renderComment(failed("en"), { shas: { mergeSha: "abcdef0123" }, lang: "en" });
    assert.match(body, /### Spec consistency check: FAIL \(abcdef0\)/);
    assert.match(body, /\*\*F1\*\* docs\/specs\/booking.md \(Price\): Prices differ/);
  });
  test("LANG-16 lang ja shows the local review in Japanese, with result values and categories in English", () => {
    const text = renderReport(failed("ja", { findings: [finding], mustChange: [change] }), { lang: "ja" });
    assert.match(text, /### 仕様の整合チェック: FAIL/);
    assert.match(text, /#### 直すこと/);
    assert.match(text, /AUTO_FIX: r/);
    assert.match(text, /元の文: The price is 1000 yen\./);
  });
  test("LANG-17 lang ja opens the spec-conflict issue in Japanese, and the label stays spec-conflict", () => {
    const issue = renderIssue(failed("ja"), [], { lang: "ja" });
    assert.match(issue.title, /仕様の全体レビューで指摘が 1 件あります/);
    assert.match(issue.body, /## 指摘に名前が出た仕様/);
    assert.deepEqual(issue.labels, ["spec-conflict"]);
  });
  test("LANG-14 a non-admin's /spec-dismiss does not count, whatever the language", () => {
    const review = { author: "github-actions[bot]", fromReviewer: true, body: renderComment(failed("en"), { lang: "en" }) };
    const comments = [review, { author: "someone", fromReviewer: false, body: "/spec-dismiss F1 not a problem" }];
    const admins = (login) => login === "wats";
    assert.deepEqual(collectDismissals(comments, admins), []);
    assert.equal(collectDismissals([review, { ...comments[1], author: "wats" }], admins).length, 1);
  });
});
