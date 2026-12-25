// Specs are markdown files with a few "- key: value" lines and an acceptance table.
// This module parses them, checks their form, and checks what a pull request may change.
// A spec is written in the Japanese or the English keyword set; values are kept in a language-neutral form.
import { basename, dirname } from "node:path";
import { say } from "./messages.mjs";

const STATE = { draft: "draft", agreed: "agreed", implemented: "implemented" };

export const VOCAB = {
  ja: {
    name: "日本語",
    status: "状態",
    version: "版",
    prefix: "接頭辞",
    related: "関わる仕様",
    none: "なし",
    acceptance: "受け入れ条件",
    testData: "テストデータ",
    nonFunctional: "非機能の条件",
    columns: ["ID", "種別", "前提条件", "操作", "期待結果", "テスト"],
    stateName: { draft: "草案", agreed: "合意", implemented: "実装済み" },
    kindName: { normal: "正常", error: "異常", boundary: "境界値", permission: "権限" },
    methodName: { e2e: "E2E", api: "API", unit: "単体", manual: "手動" },
  },
  en: {
    name: "English",
    status: "Status",
    version: "Version",
    prefix: "Prefix",
    related: "Related specs",
    none: "None",
    acceptance: "Acceptance criteria",
    testData: "Test data",
    nonFunctional: "Non-functional requirements",
    columns: ["ID", "Kind", "Precondition", "Action", "Expected result", "Test"],
    stateName: { draft: "Draft", agreed: "Agreed", implemented: "Implemented" },
    kindName: { normal: "Normal", error: "Error", boundary: "Boundary", permission: "Permission" },
    methodName: { e2e: "E2E", api: "API", unit: "Unit", manual: "Manual" },
  },
};
const invert = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
for (const v of Object.values(VOCAB)) {
  v.states = Object.values(v.stateName);
  v.stateOf = invert(v.stateName);
  v.kinds = invert(v.kindName);
  v.methods = invert(v.methodName);
}

const NO_IMPACT = /^[ \t]*[-*]?[ \t]*(?:影響なし|No impact)[:：][ \t]*([^\s（(]+\.md)[ \t]*[（(]?[ \t]*(\S[^\n]*)$/gim;

function section(text, heading) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

function meta(text, key) {
  return text.match(new RegExp(`^- ${key}: (.+)$`, "m"))?.[1]?.trim();
}

function cells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

// The keyword set of a spec: the one whose status line it has. Without one, the repository's language.
function vocabOf(text, lang) {
  if (meta(text, VOCAB.en.status) !== undefined) return "en";
  if (meta(text, VOCAB.ja.status) !== undefined) return "ja";
  return lang in VOCAB ? lang : "en";
}

function stateOf(text, lang = "en") {
  const v = VOCAB[vocabOf(text, lang)];
  return { text: meta(text, v.status), value: v.stateOf[meta(text, v.status)], v };
}

export function parseSpec({ path, text }, lang = "en") {
  const m = say(lang);
  const errors = [];
  const set = vocabOf(text, lang);
  const v = VOCAB[set];
  const o = VOCAB[set === "en" ? "ja" : "en"];
  const stateText = meta(text, v.status);
  const state = v.stateOf[stateText];
  const prefix = meta(text, v.prefix);
  const version = meta(text, v.version);
  const relatedLine = meta(text, v.related);
  const usesOther =
    [o.status, o.version, o.prefix, o.related].some((k) => meta(text, k) !== undefined) ||
    [o.acceptance, o.testData, o.nonFunctional].some((h) => section(text, h) !== undefined);
  if (meta(text, v.status) !== undefined && usesOther) errors.push(m.mixed(v, o.name));
  if (!state) errors.push(m.badState(v));
  if (!prefix || !/^[A-Z][A-Z0-9]*$/.test(prefix)) errors.push(m.badPrefix(v));
  if (!version) errors.push(m.noVersion(v));
  if (relatedLine === undefined) errors.push(m.noRelated(v));
  const related =
    relatedLine === undefined || relatedLine === v.none
      ? []
      : relatedLine
          .split(/[,、，]/)
          .map((s) => s.trim())
          .filter(Boolean);

  for (const heading of [v.testData, v.nonFunctional]) {
    const body = section(text, heading);
    if (body === undefined) errors.push(m.noHeading(v, heading));
    else if (body === "") errors.push(m.emptyHeading(v, heading));
  }

  let rows = null;
  const acceptance = section(text, v.acceptance);
  if (acceptance === undefined) {
    errors.push(m.noAcceptance(v));
  } else {
    const tableLines = acceptance.split("\n").filter((l) => l.trim().startsWith("|"));
    const header = tableLines[0] ? cells(tableLines[0]) : [];
    if (header.join("|") !== v.columns.join("|")) {
      errors.push(m.badColumns(v));
    } else {
      rows = [];
      for (const line of tableLines.slice(2)) {
        const [id = "", kindText = "", precondition = "", action = "", expected = "", method = ""] = cells(line);
        [precondition, action, expected].forEach((cell, i) => {
          if (cell === "") errors.push(m.emptyCell(id, v.columns[i + 2]));
        });
        const methodTexts = method.split("+").map((t) => t.trim());
        rows.push({ id, kindText, kind: v.kinds[kindText], methodTexts, methods: methodTexts.map((t) => v.methods[t]) });
      }
    }
  }
  return { path, name: basename(path), vocab: set, state, stateText, version, prefix, related, rows, errors };
}

// Checks every spec on its own, the links between specs, and the link from each acceptance ID to a test.
export function lintSpecs(specs, tests, lang = "en") {
  const m = say(lang);
  const findings = [];
  const error = (path, message) => findings.push({ level: "error", path, message });
  const names = new Set(specs.map((s) => s.name));
  const seen = new Map();
  const prefixes = specs.map((s) => s.prefix).filter((p) => p && /^[A-Z][A-Z0-9]*$/.test(p));
  const idInTest = prefixes.length > 0 ? new RegExp(`\\b(?:${prefixes.join("|")})-\\d{2}\\b`, "g") : null;
  const tested = new Map();
  if (idInTest) for (const t of tests) for (const m of t.text.matchAll(idInTest)) tested.set(m[0], t.path);

  for (const spec of specs) {
    for (const message of spec.errors) error(spec.path, message);
    const v = VOCAB[spec.vocab];
    for (const other of spec.related) {
      if (other === spec.name) error(spec.path, m.relatedSelf(v));
      else if (!names.has(other)) error(spec.path, m.relatedMissing(v, other));
    }
    if (spec.rows === null) continue;
    for (const row of spec.rows) {
      if (prefixes.includes(spec.prefix) && !new RegExp(`^${spec.prefix}-\\d{2}$`).test(row.id)) error(spec.path, m.badId(row.id, spec.prefix));
      if (seen.has(row.id)) error(spec.path, m.duplicateId(row.id, seen.get(row.id)));
      seen.set(row.id, spec.path);
      if (!row.kind) error(spec.path, m.badKind(v, row.id, row.kindText));
      row.methods.forEach((method, i) => {
        if (!method) error(spec.path, m.badMethod(v, row.id, row.methodTexts[i]));
      });
    }
    if (spec.rows.length === 0) error(spec.path, m.noRows());
    if (!spec.rows.some((r) => r.kind === "error" || r.kind === "boundary")) error(spec.path, m.needErrorRow(v));
    if (!spec.rows.some((r) => r.kind === "permission")) error(spec.path, m.needPermissionRow(v));
    for (const row of spec.rows) {
      if (row.methods.every((method) => method === "manual") || tested.has(row.id)) continue;
      findings.push({
        level: spec.state === STATE.implemented ? "error" : "warning",
        path: spec.path,
        message: m.noTest(row.id),
      });
    }
  }
  // A spec pull request may drop an ID before the implementation pull request removes its test.
  for (const [id, path] of tested) {
    if (!seen.has(id)) findings.push({ level: "warning", path, message: m.unknownTestId(id) });
  }
  return findings;
}

// Specs that name this one, and specs this one names.
export function neighbors(specs, name) {
  const out = new Set(specs.find((s) => s.name === name)?.related ?? []);
  for (const s of specs) if (s.related.includes(name)) out.add(s.name);
  out.delete(name);
  return [...out];
}

// A translation such as booking.ja.md sits beside its spec and is not a spec itself.
const TRANSLATION = /\.[a-z]{2}\.md$/;

export function isSpecPath(path, dir) {
  const name = basename(path);
  return dirname(path) === dir && name.endsWith(".md") && !TRANSLATION.test(name) && name !== "README.md" && !name.startsWith("_");
}

// "spec" changes only specs and the documents around them; "work" builds what agreed specs say; "release" ships the trunk.
export function pullRequestKind({ base, head, trunk, release }) {
  if (base === release && head === trunk) return "release";
  return head.startsWith("spec/") ? "spec" : "work";
}

function underAny(path, paths) {
  return paths.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
}

// A spec PR's change memo: <spec dir>/changes/<issue number>.md, the number taken from the branch name.
export function changeMemoPath(dir, branch) {
  const issue = branch?.match(/^[a-z]+\/(\d+)-/)?.[1];
  return issue ? `${dir}/changes/${issue}.md` : null;
}

// The version line in either keyword set.
function versionOf(text) {
  return meta(text, VOCAB.ja.version) ?? meta(text, VOCAB.en.version);
}

function withoutState(text) {
  return text.replace(new RegExp(`^- (?:${VOCAB.ja.status}|${VOCAB.en.status}): .*$`, "m"), "");
}

// changed: [{ path, before, after }], with before or after null for an added or deleted file.
// specsBefore and specsAfter: every spec at the merge base and in the merged tree, parsed.
// memo: the text of a spec PR's change memo (changeMemoPath), where "No impact" lines are read; memoPath names it.
export function checkPullRequest({ kind, changed, specsBefore = [], specsAfter, memo = "", memoPath, spec: settings, lang = "en" }) {
  const m = say(lang);
  const findings = [];
  const error = (path, message) => findings.push({ level: "error", path, message });
  const isSpec = (path) => isSpecPath(path, settings.dir);

  if (kind === "release") return findings;

  if (kind === "spec") {
    for (const file of changed) {
      if (!underAny(file.path, settings.paths)) {
        error(file.path, m.specPrPaths(settings.paths));
      }
    }
    const acknowledged = new Set([...(memo ?? "").matchAll(NO_IMPACT)].map((m) => m[1]));
    const changedNames = new Set(changed.filter((f) => isSpec(f.path)).map((f) => basename(f.path)));
    for (const file of changed) {
      const spec = specsAfter.find((s) => s.path === file.path);
      if (!spec) continue;
      if (spec.state !== STATE.agreed) error(file.path, m.specPrAgreed(VOCAB[spec.vocab]));
      if (file.before !== null && file.after !== null && withoutState(file.before) !== withoutState(file.after) && versionOf(file.before) === versionOf(file.after)) {
        error(file.path, m.specPrVersion(VOCAB[spec.vocab]));
      }
      const around = new Set([...neighbors(specsBefore, spec.name), ...neighbors(specsAfter, spec.name)]);
      for (const other of around) {
        if (changedNames.has(other) || acknowledged.has(other)) continue;
        error(file.path, m.specPrRelated(other, memoPath ?? `${settings.dir}/changes/<issue>.md`));
      }
    }
    return findings;
  }

  for (const file of changed) {
    if (!isSpec(file.path)) {
      if (underAny(file.path, settings.paths)) {
        error(file.path, m.aroundSpecs());
      }
      continue;
    }
    if (file.before === null) {
      error(file.path, m.specAdded());
      continue;
    }
    if (file.after === null) {
      error(file.path, m.specDeleted());
      continue;
    }
    if (withoutState(file.before) !== withoutState(file.after)) {
      error(file.path, m.specRewritten());
      continue;
    }
    const from = stateOf(file.before, lang);
    const to = stateOf(file.after, lang);
    if (from.text !== to.text && !(from.value === STATE.agreed && to.value === STATE.implemented)) {
      error(file.path, m.badTransition(from.text, to.text, from.v));
    }
  }
  return findings;
}
