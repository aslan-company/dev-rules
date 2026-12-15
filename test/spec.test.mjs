import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { branchPattern, DEFAULTS, parseConfig, SPEC_DEFAULTS } from "../scripts/lib/repo.mjs";
import { checkPullRequest, lintSpecs, neighbors, parseSpec, pullRequestKind } from "../scripts/lib/spec.mjs";

function specText({ state = "合意", prefix = "BOOK", related = "なし", rows } = {}) {
  const table = (rows ?? [
    `| ${prefix}-01 | 正常 | a | b | c | API |`,
    `| ${prefix}-02 | 異常 | a | b | c | API |`,
    `| ${prefix}-03 | 権限 | a | b | c | 手動 |`,
  ]).join("\n");
  const relatedLine = related === null ? "" : `- 関わる仕様: ${related}\n`;
  return `# x\n\n- 状態: ${state}\n- 版: v1\n- 接頭辞: ${prefix}\n${relatedLine}\n## 受け入れ条件\n\n| ID | 種別 | 前提条件 | 操作 | 期待結果 | テスト |\n| -- | -- | -- | -- | -- | -- |\n${table}\n\n## テストデータ\n\nなし\n\n## 非機能の条件\n\nなし\n`;
}

// These specs are in the Japanese keyword set and the messages are checked in Japanese.
const JA = "ja";
const spec = (name, opts) => parseSpec({ path: `docs/specs/${name}`, text: specText(opts) }, JA);
const messages = (findings) => findings.filter((f) => f.level === "error").map((f) => `${f.path}: ${f.message}`);
const settings = SPEC_DEFAULTS;

describe("spec form", () => {
  test("a complete spec has no errors", () => {
    assert.deepEqual(spec("booking.md").errors, []);
  });
  test("related specs are read from a comma list, and なし is empty", () => {
    assert.deepEqual(spec("booking.md", { related: "messages.md、reviews.md, search.md" }).related, ["messages.md", "reviews.md", "search.md"]);
    assert.deepEqual(spec("booking.md").related, []);
  });
  test("a spec without the related line is an error", () => {
    assert.match(spec("booking.md", { related: null }).errors.join(), /関わる仕様/);
  });
  test("a related spec that does not exist, or the spec itself, is an error", () => {
    const specs = [spec("booking.md", { related: "nothing.md" }), spec("messages.md", { prefix: "MSG", related: "messages.md" })];
    const errors = messages(lintSpecs(specs, [], JA));
    assert.ok(errors.some((e) => e.includes("nothing.md という仕様がありません")));
    assert.ok(errors.some((e) => e.includes("自分自身")));
  });
  test("an unreadable table is reported once and does not stop the other specs", () => {
    const broken = parseSpec({ path: "docs/specs/a.md", text: "- 状態: 合意\n- 版: v1\n- 接頭辞: A\n- 関わる仕様: なし\n## 受け入れ条件\n\n| x |\n" }, JA);
    const errors = messages(lintSpecs([broken, spec("booking.md")], [], JA));
    assert.equal(errors.filter((e) => e.includes("表の列")).length, 1);
    assert.ok(!errors.some((e) => e.startsWith("docs/specs/booking.md")));
  });
  test("an implemented spec needs a test for every automated ID; an agreed one only warns", () => {
    const tests = [{ path: "e2e/book.spec.ts", text: "test('BOOK-01 books', ...)" }];
    assert.deepEqual(messages(lintSpecs([spec("booking.md", { state: "実装済み" })], tests, JA)), [
      "docs/specs/booking.md: BOOK-02: この ID を名前に持つテストがありません",
    ]);
    const agreed = lintSpecs([spec("booking.md")], tests, JA);
    assert.deepEqual(messages(agreed), []);
    assert.equal(agreed.filter((f) => f.level === "warning").length, 1);
  });
  test("a test naming a dropped ID only warns, so a spec PR can drop it before the test goes", () => {
    const findings = lintSpecs([spec("booking.md")], [{ path: "e2e/x.spec.ts", text: "test('BOOK-09 x')" }], JA);
    assert.deepEqual(messages(findings), []);
    assert.ok(findings.some((f) => f.level === "warning" && f.message.includes("BOOK-09")));
  });
  test("tokens that look like IDs but use no spec's prefix are ignored", () => {
    const findings = lintSpecs([spec("booking.md")], [{ path: "e2e/x.spec.ts", text: "UTF-16 JP-13 BOOK-01 BOOK-02" }], JA);
    assert.deepEqual(findings, []);
  });
  test("a prefix with regex characters is reported, not thrown", () => {
    const odd = spec("booking.md", { prefix: "BOOK)" });
    assert.ok(messages(lintSpecs([odd], [], JA)).some((e) => e.includes("接頭辞")));
  });
});

describe("neighbors", () => {
  test("a link counts in both directions", () => {
    const specs = [spec("booking.md", { related: "messages.md" }), spec("messages.md", { prefix: "MSG" }), spec("reviews.md", { prefix: "REV", related: "booking.md" })];
    assert.deepEqual(neighbors(specs, "booking.md").sort(), ["messages.md", "reviews.md"]);
    assert.deepEqual(neighbors(specs, "messages.md"), ["booking.md"]);
  });
});

describe("pull request kind", () => {
  const kind = (base, head) => pullRequestKind({ base, head, trunk: "develop", release: "main" });
  test("spec, work and release", () => {
    assert.equal(kind("develop", "spec/12-booking"), "spec");
    assert.equal(kind("develop", "feat/13-booking"), "work");
    assert.equal(kind("main", "develop"), "release");
  });
});

describe("spec pull request", () => {
  const specs = [spec("booking.md", { related: "messages.md" }), spec("messages.md", { prefix: "MSG" })];
  const change = (path) => ({ path, before: "", after: "" });
  const check = (changed, { body = "", specsAfter = specs, specsBefore = [] } = {}) =>
    messages(checkPullRequest({ kind: "spec", changed, specsBefore, specsAfter, body, spec: settings, lang: JA }));

  test("code or tests in a spec pull request are an error", () => {
    const errors = check([change("docs/specs/booking.md"), change("docs/specs/messages.md"), change("server/booking.go"), change("e2e/book.spec.ts")]);
    assert.equal(errors.length, 2);
    assert.ok(errors.every((e) => e.includes("仕様の PR で変えてよいのは")));
  });
  test("documents around the specs may change", () => {
    assert.deepEqual(check([change("docs/adr/0030-x.md"), change("docs/glossary.md"), change("docs/specs/README.md")]), []);
  });
  test("a changed spec must be agreed", () => {
    const draft = [spec("booking.md", { state: "草案" })];
    assert.ok(check([change("docs/specs/booking.md")], { specsAfter: draft }).some((e) => e.includes("合意")));
  });
  test("a related spec left untouched without a reason is an error", () => {
    assert.deepEqual(check([change("docs/specs/booking.md")]), [
      "docs/specs/booking.md: 関わる仕様 messages.md を一緒に見直してください。直す必要がなければ、PR の本文に「影響なし: messages.md 理由」と書いてください",
    ]);
  });
  test("the related spec is fine when changed too, or declared unaffected with a reason", () => {
    assert.deepEqual(check([change("docs/specs/booking.md"), change("docs/specs/messages.md")]), []);
    assert.deepEqual(check([change("docs/specs/booking.md")], { body: "- 影響なし: messages.md 通知の文面は変わらない" }), []);
    assert.deepEqual(check([change("docs/specs/booking.md")], { body: "影響なし：messages.md（通知は同じ）" }), []);
  });
  test("a declaration without a reason does not count, even with more lines after it", () => {
    assert.equal(check([change("docs/specs/booking.md")], { body: "影響なし: messages.md" }).length, 1);
    assert.equal(check([change("docs/specs/booking.md")], { body: "影響なし: messages.md\n\nCloses #12" }).length, 1);
    assert.equal(check([change("docs/specs/booking.md")], { body: "影響なし: messages.md\r\nCloses #12" }).length, 1);
  });
  test("dropping a link still asks for a look at the spec that was linked", () => {
    const before = [spec("booking.md", { related: "messages.md" }), spec("messages.md", { prefix: "MSG" })];
    const after = [spec("booking.md"), spec("messages.md", { prefix: "MSG" })];
    assert.equal(check([change("docs/specs/booking.md")], { specsAfter: after, specsBefore: before }).length, 1);
  });
});

describe("work pull request", () => {
  const before = specText();
  const check = (changed) => messages(checkPullRequest({ kind: "work", changed, specsAfter: [], body: "", spec: settings, lang: JA }));
  const file = (b, a) => ({ path: "docs/specs/booking.md", before: b, after: a });

  test("code changes alone pass", () => {
    assert.deepEqual(check([{ path: "server/booking.go", before: "a", after: "b" }]), []);
  });
  test("marking an agreed spec implemented passes", () => {
    assert.deepEqual(check([file(before, specText({ state: "実装済み" }))]), []);
  });
  test("changing the acceptance table is an error", () => {
    const after = specText({ rows: ["| BOOK-01 | 正常 | a | b | 違う | API |", "| BOOK-02 | 異常 | a | b | c | API |", "| BOOK-03 | 権限 | a | b | c | 手動 |"] });
    assert.match(check([file(before, after)]).join(), /仕様を書き換えられません/);
  });
  test("a draft cannot be marked implemented", () => {
    assert.match(check([file(specText({ state: "草案" }), specText({ state: "実装済み" }))]).join(), /合意」から「実装済み」だけ/);
  });
  test("adding or deleting a spec is an error", () => {
    assert.match(check([file(null, before)]).join(), /追加は spec/);
    assert.match(check([file(before, null)]).join(), /削除は spec/);
  });
  test("documents around the specs go through a spec pull request too", () => {
    for (const path of ["docs/glossary.md", "docs/domain/booking.md", "docs/adr/0001-x.md", "docs/specs/README.md", "docs/specs/notes/memo.md"]) {
      assert.match(check([{ path, before: "a", after: "b" }]).join(), /spec\/ のブランチの PR で変えて/, path);
    }
  });
});

describe("release pull request", () => {
  test("anything goes, since its parts were checked on the way in", () => {
    assert.deepEqual(checkPullRequest({ kind: "release", changed: [{ path: "docs/specs/booking.md", before: null, after: "x" }], specsAfter: [], body: "", spec: settings }), []);
  });
});

describe("config", () => {
  test("spec is off unless the config turns it on", () => {
    assert.equal(parseConfig("{}", "x").spec, null);
    assert.deepEqual(parseConfig('{"spec": true}', "x").spec, SPEC_DEFAULTS);
    assert.equal(parseConfig('{"spec": {"dir": "specs"}}', "x").spec.dir, "specs");
  });
  test("spec false is off, and a trailing slash on dir is dropped", () => {
    assert.equal(parseConfig('{"spec": false}', "x").spec, null);
    assert.equal(parseConfig('{"spec": {"dir": "docs/specs/"}}', "x").spec.dir, "docs/specs");
  });
  test("a malformed spec setting is reported", () => {
    assert.throws(() => parseConfig('{"spec": {"paths": "docs"}}', "x"), /spec has dir/);
  });
  test("spec is a branch type", () => {
    assert.ok(branchPattern(DEFAULTS).test("spec/12-booking"));
  });
});
