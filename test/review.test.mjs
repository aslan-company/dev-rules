import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildUserPrompt, collectDismissals, mentionsDismiss, numbered, renderComment, REVIEW_MARKER } from "../scripts/lib/review.mjs";

const finding = (summary, kind = "矛盾") => ({ kind, specs: ["booking.md", "messages.md"], summary, detail: "d", suggestion: "s" });
const review = (findings) => ({ author: "github-actions[bot]", fromReviewer: true, body: renderComment({ findings: numbered(findings), dismissed: [], sha: "abcdef0123" }) });
const say = (author, body) => ({ author, fromReviewer: false, body });
const admins = (login) => login === "wats";

describe("dismissals", () => {
  test("an admin's dismissal names a finding of the latest review before it", () => {
    const comments = [review([finding("古い指摘")]), review([finding("料金が食い違う"), finding("通知が抜けている", "連動")]), say("wats", "/spec-dismiss F2 通知は別の PR で直す")];
    assert.deepEqual(collectDismissals(comments, admins), [{ kind: "連動", summary: "通知が抜けている", reason: "通知は別の PR で直す", by: "wats" }]);
  });
  test("someone who is not an admin cannot dismiss", () => {
    assert.deepEqual(collectDismissals([review([finding("x")]), say("someone", "/spec-dismiss F1 違う")], admins), []);
  });
  test("a dismissal needs a reason and a finding that exists", () => {
    const comments = [review([finding("x")]), say("wats", "/spec-dismiss F1"), say("wats", "/spec-dismiss F9 ない番号")];
    assert.deepEqual(collectDismissals(comments, admins), []);
  });
  test("a dismissal written before a review does not reach that review's findings", () => {
    const comments = [say("wats", "/spec-dismiss F1 早すぎる"), review([finding("x")])];
    assert.deepEqual(collectDismissals(comments, admins), []);
  });
  test("several dismissals in one comment all count", () => {
    const comments = [review([finding("a"), finding("b")]), say("wats", "/spec-dismiss F1 理由1\n/spec-dismiss F2 理由2")];
    assert.equal(collectDismissals(comments, admins).length, 2);
  });
  test("a comment that only looks like a review is not one", () => {
    const fake = say("wats", `${REVIEW_MARKER}\n<!-- dev-rules:findings [] -->`);
    const comments = [review([finding("x")]), fake, say("wats", "/spec-dismiss F1 理由")];
    assert.equal(collectDismissals(comments, admins).length, 1);
  });
});

describe("review comment", () => {
  test("no findings says so", () => {
    assert.match(renderComment({ findings: [], dismissed: [], sha: "abcdef0123" }), /指摘はありません/);
  });
  test("findings are numbered and listed", () => {
    const body = renderComment({ findings: numbered([finding("料金が食い違う")]), dismissed: [], sha: "abcdef0123" });
    assert.match(body, /F1（矛盾）料金が食い違う/);
    assert.match(body, /abcdef0/);
  });
});

describe("prompt", () => {
  test("dismissed findings are passed on so they are not raised again", () => {
    const prompt = buildUserPrompt({ documents: [{ path: "docs/specs/a.md", text: "A" }], diff: "+x", body: "", dismissed: [{ kind: "矛盾", summary: "料金", reason: "別の PR", by: "wats" }] });
    assert.match(prompt, /<document path="docs\/specs\/a.md">\nA\n<\/document>/);
    assert.match(prompt, /\[矛盾\] 料金（理由: 別の PR）/);
  });
});

describe("dismiss mention", () => {
  test("only a line that starts with the command counts", () => {
    assert.ok(mentionsDismiss("ok\n  /spec-dismiss F1 x"));
    assert.ok(!mentionsDismiss("`/spec-dismiss F1 理由` とコメント"));
    assert.ok(!mentionsDismiss(undefined));
  });
});
