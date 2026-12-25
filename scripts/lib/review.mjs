// The AI review of specs (docs/specs/spec-review.md): what Claude is asked, how its answer becomes one of five results,
// when the last result is reused, and how an admin dismisses a finding.
import { createHash } from "node:crypto";

export const REVIEW_MARKER = "<!-- dev-rules:spec-review -->";
const DATA_OPEN = "<!-- dev-rules:review-data ";
const DATA_CLOSE = " -->";
const DISMISS = /^[ \t]*\/spec-dismiss[ \t]+(F\d+)[ \t]+(\S[^\n]*)$/gm;
const MAX_COMMENT = 60000;

// Bump when the way answers are judged changes: it is part of the cache key.
export const PROCESSING_VERSION = 1;
export const EXIT = { PASS: 0, FAIL: 1, NEEDS_DECISION: 1, INCONCLUSIVE: 1, ERROR: 2 };
// Only these results are worth reusing; the others are asked again (REVIEW-29).
const REUSABLE = new Set(["PASS", "FAIL", "NEEDS_DECISION"]);
export const CATEGORIES = ["AUTO_FIX", "APPROVAL_REQUIRED", "DECISION_REQUIRED"];

const quote = { type: "object", properties: { file: { type: "string" }, text: { type: "string" } }, required: ["file", "text"], additionalProperties: false };
const strings = { type: "array", items: { type: "string" } };
const object = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

export const SCHEMA = object({
  findings: {
    type: "array",
    items: object({ file: { type: "string" }, location: { type: "string" }, summary: { type: "string" }, quotes: { type: "array", items: quote }, reason: { type: "string" } }),
  },
  mustChange: {
    type: "array",
    items: object({
      file: { type: "string" },
      section: { type: "string" },
      reason: { type: "string" },
      original: { type: "string" },
      replacement: { type: "string" },
      category: { type: "string", enum: CATEGORIES },
      evidence: { type: "string" },
    }),
  },
  missingRelations: { type: "array", items: object({ file: { type: "string" }, missing: { type: "string" }, reason: { type: "string" } }) },
  decisionsRequired: {
    type: "array",
    items: object({
      question: { type: "string" },
      options: { type: "array", items: object({ label: { type: "string" }, pros: { type: "string" }, cons: { type: "string" } }) },
      affectedSpecs: strings,
      recommendation: { type: "string" },
      reason: { type: "string" },
    }),
  },
  affectedAcceptanceCriteria: strings,
  reviewedDocuments: strings,
});

// Untrusted text goes inside tags; a closing tag inside it must not end the tag early.
function quoteData(text) {
  return text.replace(/<\/(document|diff|memo)/gi, "<\\/$1");
}

const doc = (d) => `<document path="${d.path.replace(/"/g, "&quot;")}">\n${quoteData(d.text)}\n</document>`;

export function buildUserPrompt({ documents, diff, memo }) {
  const parts = [`<documents>\n${documents.map(doc).join("\n\n")}\n</documents>`];
  if (diff !== undefined) parts.push(`<diff>\n${quoteData(diff)}\n</diff>`);
  if (memo !== undefined) parts.push(`<memo>\n${quoteData(memo)}\n</memo>`);
  return parts.join("\n\n");
}

// Sent in the system prompt, apart from the material, so nothing inside the material can pose as a person's decision.
export function dismissedPrompt(dismissed, lang = "en") {
  if (dismissed.length === 0) return null;
  const lines = dismissed.map((d) => `- ${d.summary} (${d.anchor.map((a) => `${a.file}: "${a.text}"`).join("; ")}) — ${d.reason}`);
  const head =
    lang === "ja"
      ? "リポジトリの管理者が「指摘にあたらない」と判断したものです。次と同じ問題は、言い換えても指摘しないでください。"
      : "A repository admin decided these are not findings. Do not report the same problems again, even reworded.";
  return [head, ...lines].join("\n");
}

// The calls one review makes. A diff review asks twice: the quality of each changed spec alone (with the glossary),
// then consistency and impact across the whole set with the diff and the change memo. A full review asks once.
export function plan({ mode, documents, changed = [], glossary = [], diff = "", memo = "" }) {
  if (mode === "full") return [{ prompt: "full", documents, diff: undefined, memo: undefined }];
  const alone = documents.filter((d) => changed.includes(d.path) || glossary.includes(d.path));
  return [
    { prompt: "quality", documents: alone, diff: undefined, memo: undefined },
    { prompt: "consistency", documents, diff, memo },
  ];
}

const sameSet = (a, b) => a.length === b.length && [...new Set(a)].sort().join("\0") === [...new Set(b)].sort().join("\0");

// Everything the answer depends on. The merge commit's SHA is left out, so a base that moved only outside the specs
// gives the same key (REVIEW-20).
export function cacheKey({ calls, model, prompts, dismissed, lang }) {
  const material = calls.map((c) => ({ prompt: c.prompt, documents: c.documents, diff: c.diff ?? null, memo: c.memo ?? null }));
  const anchors = dismissed.map((d) => d.anchor);
  return createHash("sha256")
    .update(JSON.stringify({ material, model, prompts, schema: SCHEMA, version: PROCESSING_VERSION, anchors, lang }))
    .digest("hex");
}

const relatedLine = (text) => text?.match(/^- (?:関わる仕様|Related specs): .*$/m)?.[0] ?? "";

// What a problem points at. A dismissal holds while every quote it points at is still in its file (REVIEW-11).
function anchorOf(problem, texts) {
  if (problem.type === "finding") return problem.quotes.map((q) => ({ file: q.file, text: q.text }));
  if (problem.type === "change") return [{ file: problem.file, text: problem.original }];
  return [{ file: problem.file, text: relatedLine(texts.get(problem.file)) }];
}

const sameAnchor = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function stillHolds(dismissal, documents) {
  const texts = new Map(documents.map((d) => [d.path, d.text]));
  return dismissal.anchor.every((a) => texts.has(a.file) && texts.get(a.file).includes(a.text));
}

// The lines a diff adds or removes, without the +/- marks: what an AUTO_FIX may cite besides the change memo.
function changedLines(diff) {
  return diff
    .split("\n")
    .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
    .map((l) => l.slice(1))
    .join("\n");
}

// Turns the answers into one result. answers: one per call, or an Error for a call that failed.
export function judge({ calls, answers, dismissed = [] }) {
  if (answers.some((a) => a instanceof Error)) {
    return { result: "ERROR", error: answers.find((a) => a instanceof Error).message, problems: [], decisions: [], dropped: [], affected: [] };
  }
  const texts = new Map(calls.flatMap((c) => c.documents.map((d) => [d.path, d.text])));
  const cited = calls.map((c) => [changedLines(c.diff ?? ""), c.memo ?? ""].join("\n")).join("\n");
  const missing = calls.flatMap((c, i) =>
    sameSet(c.documents.map((d) => d.path), answers[i].reviewedDocuments) ? [] : [{ prompt: c.prompt, given: c.documents.map((d) => d.path), reviewed: answers[i].reviewedDocuments }],
  );

  const problems = [];
  const dropped = [];
  for (const a of answers) {
    for (const f of a.findings) problems.push({ type: "finding", ...f });
    for (const c of a.mustChange) {
      if (!texts.get(c.file)?.includes(c.original)) {
        dropped.push(c);
        continue;
      }
      const grounded = c.category !== "AUTO_FIX" || (c.evidence.trim() !== "" && cited.includes(c.evidence.trim()));
      problems.push({ type: "change", ...c, category: grounded ? c.category : "APPROVAL_REQUIRED", downgraded: !grounded });
    }
    for (const r of a.missingRelations) problems.push({ type: "relation", ...r });
  }
  const open = problems
    .map((p) => ({ ...p, anchor: anchorOf(p, texts) }))
    .filter((p) => !dismissed.some((d) => sameAnchor(d.anchor, p.anchor)))
    .map((p, i) => ({ id: `F${i + 1}`, ...p }));
  const decisions = answers.flatMap((a) => a.decisionsRequired).map((d, i) => ({ id: `D${i + 1}`, ...d }));
  const affected = [...new Set(answers.flatMap((a) => a.affectedAcceptanceCriteria))];

  let result = "PASS";
  if (missing.length > 0) result = "INCONCLUSIVE";
  else if (decisions.length > 0) result = "NEEDS_DECISION";
  else if (open.length > 0) result = "FAIL";
  return { result, problems: open, decisions, dropped, affected, missing };
}

// One review from start to end. ask(call) returns Claude's answer for a call, or throws.
// previous: the last recorded review, { key, result, ... }, reused when nothing it depended on has changed.
export function review({ mode, documents, changed, glossary, diff, memo, dismissed: all = [], previous, model, prompts, lang = "en", ask }) {
  const dismissed = all.filter((d) => stillHolds(d, documents));
  const calls = plan({ mode, documents, changed, glossary, diff, memo });
  const key = cacheKey({ calls, model, prompts: calls.map((c) => prompts[c.prompt]), dismissed, lang });
  if (previous?.key === key && REUSABLE.has(previous.result)) return { ...previous, reused: true, dismissed };
  const answers = calls.map((call) => {
    try {
      return ask(call, dismissedPrompt(dismissed, lang));
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  });
  return { ...judge({ calls, answers, dismissed }), key, reused: false, dismissed };
}

// What a later run needs from this one: the key, the result, and the findings an admin may dismiss.
// shas: { baseSha, headSha, mergeSha }, filled by the script, never by the AI.
export function record(outcome, shas = {}) {
  const { key, result, problems, decisions, dropped, affected, missing, error } = outcome;
  return { key, result, ...shas, problems, decisions, dropped, affected, missing, error };
}

const TEXT = {
  ja: {
    title: (r, sha) => `### 仕様の整合チェック: ${r}${sha ? `（${sha}）` : ""}`,
    reused: "入力が前回と同じなので、前回の結果を使いました。",
    error: (e) => `レビューが失敗しました: ${e}`,
    missing: (m) => `渡した文書と AI が読んだ文書が合いません（${m.prompt}）。渡した: ${m.given.join("、") || "なし"}／読んだ: ${m.reviewed.join("、") || "なし"}`,
    none: "指摘はありません。",
    problems: "直すこと",
    dismissHint: "指摘にあたらない時は、リポジトリの管理者が `/spec-dismiss 番号 理由` とコメントします。",
    finding: (p) => [`**${p.id}** ${p.file}（${p.location}）: ${p.summary}`, ...p.quotes.map((q) => `> ${q.file}: ${q.text}`), p.reason],
    change: (p) => [`**${p.id}** ${p.file}（${p.section}）${p.category}${p.downgraded ? "（根拠の引用が差分にも変更メモにもないので AUTO_FIX から変えた）" : ""}: ${p.reason}`, `元の文: ${p.original}`, `直した文: ${p.replacement}`],
    relation: (p) => [`**${p.id}** ${p.file}: 「- 関わる仕様:」に ${p.missing} がない。${p.reason}`],
    decisions: "人が決めること",
    decision: (d) => [`**${d.id}** ${d.question}`, ...d.options.map((o) => `- ${o.label}（利点: ${o.pros}／欠点: ${o.cons}）`), `影響する仕様: ${d.affectedSpecs.join("、")}`, `推奨: ${d.recommendation}（${d.reason}）`],
    dropped: (c) => `元の文がファイルにないので捨てた修正案: ${c.file}「${c.original}」`,
    affected: (ids) => `影響を受ける受け入れ条件: ${ids.join("、")}`,
    dismissed: (d) => `- 外した指摘: ${d.summary}（${d.by}: ${d.reason}）`,
    cut: "（長すぎるので途中で切りました。全文は CI のログにあります）",
  },
  en: {
    title: (r, sha) => `### Spec consistency check: ${r}${sha ? ` (${sha})` : ""}`,
    reused: "The input is the same as last time, so the last result is used.",
    error: (e) => `The review failed: ${e}`,
    missing: (m) => `The documents given and the documents the AI read do not match (${m.prompt}). Given: ${m.given.join(", ") || "none"} / read: ${m.reviewed.join(", ") || "none"}`,
    none: "No findings.",
    problems: "To fix",
    dismissHint: "If one is not a real problem, a repository admin comments `/spec-dismiss number reason`.",
    finding: (p) => [`**${p.id}** ${p.file} (${p.location}): ${p.summary}`, ...p.quotes.map((q) => `> ${q.file}: ${q.text}`), p.reason],
    change: (p) => [`**${p.id}** ${p.file} (${p.section}) ${p.category}${p.downgraded ? " (changed from AUTO_FIX: its evidence is in neither the diff nor the change memo)" : ""}: ${p.reason}`, `Original: ${p.original}`, `Replace with: ${p.replacement}`],
    relation: (p) => [`**${p.id}** ${p.file}: "- Related specs:" lacks ${p.missing}. ${p.reason}`],
    decisions: "For a person to decide",
    decision: (d) => [`**${d.id}** ${d.question}`, ...d.options.map((o) => `- ${o.label} (pros: ${o.pros} / cons: ${o.cons})`), `Affected specs: ${d.affectedSpecs.join(", ")}`, `Recommended: ${d.recommendation} (${d.reason})`],
    dropped: (c) => `Dropped a fix whose original text is not in the file: ${c.file} "${c.original}"`,
    affected: (ids) => `Affected acceptance criteria: ${ids.join(", ")}`,
    dismissed: (d) => `- Dismissed: ${d.summary} (${d.by}: ${d.reason})`,
    cut: "(Cut short because it is too long. The full text is in the CI log.)",
  },
};

const textOf = (lang) => TEXT[lang] ?? TEXT.en;

// The report a person reads, in the repository's language. Result values and categories stay in English (LANG-16).
export function renderReport(outcome, { shas = {}, lang = "en" } = {}) {
  const t = textOf(lang);
  const out = [t.title(outcome.result, shas.mergeSha?.slice(0, 7)), ""];
  if (outcome.reused) out.push(t.reused, "");
  if (outcome.result === "ERROR") out.push(t.error(outcome.error), "");
  for (const m of outcome.missing ?? []) out.push(t.missing(m), "");
  if (outcome.problems.length === 0 && outcome.decisions.length === 0 && outcome.result !== "ERROR") out.push(t.none, "");
  if (outcome.problems.length > 0) {
    out.push(`#### ${t.problems}`, "", t.dismissHint, "");
    for (const p of outcome.problems) out.push(...t[p.type](p), "");
  }
  if (outcome.decisions.length > 0) {
    out.push(`#### ${t.decisions}`, "");
    for (const d of outcome.decisions) out.push(...t.decision(d), "");
  }
  for (const c of outcome.dropped ?? []) out.push(t.dropped(c));
  if ((outcome.affected ?? []).length > 0) out.push(t.affected(outcome.affected));
  for (const d of outcome.dismissed ?? []) out.push(t.dismissed(d));
  return out.join("\n").trimEnd();
}

function encodeData(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

// A PR comment or an issue body: the report, then the record a later run reads back.
export function renderComment(outcome, { shas = {}, lang = "en" } = {}) {
  const data = `${DATA_OPEN}${encodeData(record(outcome, shas))}${DATA_CLOSE}`;
  let text = renderReport(outcome, { shas, lang });
  const room = MAX_COMMENT - REVIEW_MARKER.length - data.length - 100;
  if (text.length > room) text = `${text.slice(0, room)}\n\n${textOf(lang).cut}`;
  return [REVIEW_MARKER, text, "", data].join("\n");
}

export function reviewData(body) {
  const start = body.lastIndexOf(DATA_OPEN);
  if (start === -1) return null;
  const end = body.indexOf(DATA_CLOSE, start + DATA_OPEN.length);
  try {
    return JSON.parse(body.slice(start + DATA_OPEN.length, end));
  } catch {
    return null;
  }
}

function withoutCode(text) {
  return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
}

const isReview = (c) => c.fromReviewer && !c.edited && c.body.startsWith(REVIEW_MARKER);

// comments: a pull request's or an issue's comments in time order, each { author, body, fromReviewer, edited }.
// An issue opened by the full review counts its body as the first comment.
// A dismissal names a finding of the latest review before it. Only people canDismiss allows count,
// and an edited comment never counts: anyone with write access can edit someone else's comment.
export function collectDismissals(comments, canDismiss) {
  const dismissed = [];
  let latest = [];
  for (const comment of comments) {
    if (comment.edited) continue;
    if (comment.fromReviewer && comment.body.startsWith(REVIEW_MARKER)) {
      latest = reviewData(comment.body)?.problems ?? [];
      continue;
    }
    if (!canDismiss(comment.author)) continue;
    for (const m of withoutCode(comment.body).matchAll(DISMISS)) {
      const problem = latest.find((p) => p.id === m[1]);
      if (problem) dismissed.push({ anchor: problem.anchor, summary: problem.summary ?? problem.reason, reason: m[2].trim(), by: comment.author });
    }
  }
  return dismissed;
}

// The latest review record, to reuse when nothing it was given has changed.
export function latestReview(comments) {
  const reviews = comments.filter(isReview);
  return reviews.length > 0 ? reviewData(reviews.at(-1).body) : null;
}

// A dismissal names a finding by number; prose such as "/spec-dismiss F番号 理由" does not.
export function dismissesFinding(text) {
  return typeof text === "string" && /\/spec-dismiss\s+F\d/.test(text);
}

// The specs a spec-conflict issue asks people to revisit: those named in the findings, and those linked to them
// by "- Related specs:" in either direction (REVIEW-23).
export function specsToRevisit(problems, specs) {
  const named = new Set(problems.flatMap((p) => [p.file, ...(p.quotes ?? []).map((q) => q.file)]).map((f) => f.split("/").at(-1)));
  const linked = new Set();
  for (const s of specs) {
    if (named.has(s.name)) for (const r of s.related) linked.add(r);
    if (s.related.some((r) => named.has(r))) linked.add(s.name);
  }
  for (const n of named) linked.delete(n);
  return { named: [...named].sort(), linked: [...linked].sort() };
}

export const CONFLICT_LABEL = "spec-conflict";

const ISSUE = {
  ja: {
    title: (n) => `仕様の全体レビューで指摘が ${n} 件あります`,
    named: "指摘に名前が出た仕様",
    linked: "それとつながる仕様（見直しが要る）",
    rules:
      "この issue が開いている間、指摘に名前が出た仕様の実装の PR は、本文に `矛盾の確認: #番号 理由` が要ります。仕様を直す仕様の PR と実装の PR で直したら、実装の PR の `Closes #番号` で閉じます。",
  },
  en: {
    title: (n) => `The full spec review found ${n} problems`,
    named: "Specs named in the findings",
    linked: "Specs linked to them (to revisit)",
    rules:
      "While this issue is open, an implementation PR for a spec named in the findings needs `Conflict acknowledged: #number reason` in its body. Once a spec PR and an implementation PR fix it, the implementation PR closes this issue with `Closes #number`.",
  },
};

// The issue the weekly full review opens. The specs' states do not change.
export function renderIssue(outcome, specs, { shas = {}, lang = "en" } = {}) {
  const t = ISSUE[lang] ?? ISSUE.en;
  const { named, linked } = specsToRevisit(outcome.problems, specs);
  const list = (names) => (names.length > 0 ? names.map((n) => `- ${n}`).join("\n") : "-");
  const head = [`## ${t.named}`, "", list(named), "", `## ${t.linked}`, "", list(linked), "", t.rules, ""].join("\n");
  const comment = renderComment(outcome, { shas, lang });
  return { title: t.title(outcome.problems.length + outcome.decisions.length), labels: [CONFLICT_LABEL], body: `${REVIEW_MARKER}\n${head}\n${comment.slice(REVIEW_MARKER.length + 1)}` };
}
