// Specs are markdown files with a few "- key: value" lines and an acceptance table.
// This module parses them, checks their form, and checks what a pull request may change.
import { basename, dirname } from "node:path";

export const COLUMNS = ["ID", "種別", "前提条件", "操作", "期待結果", "テスト"];
export const KINDS = ["正常", "異常", "境界値", "権限"];
export const METHODS = ["E2E", "API", "単体", "手動"];
export const STATES = ["草案", "合意", "実装済み"];
const NO_RELATED = "なし";
const NO_IMPACT = /^[ \t]*[-*]?[ \t]*影響なし[:：][ \t]*([^\s（(]+\.md)[ \t]*[（(]?[ \t]*(\S[^\n]*)$/gm;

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

export function parseSpec({ path, text }) {
  const errors = [];
  const state = meta(text, "状態");
  const prefix = meta(text, "接頭辞");
  const version = meta(text, "版");
  const relatedLine = meta(text, "関わる仕様");
  if (!STATES.includes(state)) errors.push(`「- 状態:」は ${STATES.join("・")} のどれかにしてください`);
  if (!prefix || !/^[A-Z][A-Z0-9]*$/.test(prefix)) errors.push("「- 接頭辞:」に英大文字の接頭辞を書いてください");
  if (!version) errors.push("「- 版:」がありません");
  if (relatedLine === undefined) errors.push(`「- 関わる仕様:」がありません（ない時は「${NO_RELATED}」と書く）`);
  const related =
    relatedLine === undefined || relatedLine === NO_RELATED
      ? []
      : relatedLine
          .split(/[,、，]/)
          .map((s) => s.trim())
          .filter(Boolean);

  for (const heading of ["テストデータ", "非機能の条件"]) {
    const body = section(text, heading);
    if (body === undefined) errors.push(`「## ${heading}」の見出しがありません（中身がない時は「なし」と書く）`);
    else if (body === "") errors.push(`「## ${heading}」が空です（中身がない時は「なし」と書く）`);
  }

  let rows = null;
  const acceptance = section(text, "受け入れ条件");
  if (acceptance === undefined) {
    errors.push("「## 受け入れ条件」の見出しがありません");
  } else {
    const tableLines = acceptance.split("\n").filter((l) => l.trim().startsWith("|"));
    const header = tableLines[0] ? cells(tableLines[0]) : [];
    if (header.join("|") !== COLUMNS.join("|")) {
      errors.push(`受け入れ条件の表の列は「${COLUMNS.join("｜")}」にしてください`);
    } else {
      rows = [];
      for (const line of tableLines.slice(2)) {
        const [id = "", kind = "", , , , method = ""] = cells(line);
        rows.push({ id, kind, methods: method.split("+").map((m) => m.trim()) });
      }
    }
  }
  return { path, name: basename(path), state, version, prefix, related, rows, errors };
}

// Checks every spec on its own, the links between specs, and the link from each acceptance ID to a test.
export function lintSpecs(specs, tests) {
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
    for (const other of spec.related) {
      if (other === spec.name) error(spec.path, "「- 関わる仕様:」に自分自身が入っています");
      else if (!names.has(other)) error(spec.path, `「- 関わる仕様:」の ${other} という仕様がありません`);
    }
    if (spec.rows === null) continue;
    for (const row of spec.rows) {
      if (prefixes.includes(spec.prefix) && !new RegExp(`^${spec.prefix}-\\d{2}$`).test(row.id)) error(spec.path, `${row.id}: ID は ${spec.prefix}-01 の形にしてください`);
      if (seen.has(row.id)) error(spec.path, `${row.id}: ${seen.get(row.id)} と重複しています`);
      seen.set(row.id, spec.path);
      if (!KINDS.includes(row.kind)) error(spec.path, `${row.id}: 種別「${row.kind}」は ${KINDS.join("・")} のどれかにしてください`);
      for (const m of row.methods) {
        if (!METHODS.includes(m)) error(spec.path, `${row.id}: テスト「${m}」は ${METHODS.join("・")} のどれかにしてください`);
      }
    }
    if (spec.rows.length === 0) error(spec.path, "受け入れ条件の行がありません");
    if (!spec.rows.some((r) => r.kind === "異常" || r.kind === "境界値")) error(spec.path, "異常か境界値の行が1つ以上必要です");
    if (!spec.rows.some((r) => r.kind === "権限")) error(spec.path, "権限の行が1つ以上必要です");
    for (const row of spec.rows) {
      if (row.methods.every((m) => m === "手動") || tested.has(row.id)) continue;
      findings.push({
        level: spec.state === "実装済み" ? "error" : "warning",
        path: spec.path,
        message: `${row.id}: この ID を名前に持つテストがありません`,
      });
    }
  }
  // A spec pull request may drop an ID before the implementation pull request removes its test.
  for (const [id, path] of tested) {
    if (!seen.has(id)) findings.push({ level: "warning", path, message: `${id}: テストの名前にある ID がどの仕様にもありません` });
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

export function isSpecPath(path, dir) {
  const name = basename(path);
  return dirname(path) === dir && name.endsWith(".md") && name !== "README.md" && !name.startsWith("_");
}

// "spec" changes only specs and the documents around them; "work" builds what agreed specs say; "release" ships the trunk.
export function pullRequestKind({ base, head, trunk, release }) {
  if (base === release && head === trunk) return "release";
  return head.startsWith("spec/") ? "spec" : "work";
}

function underAny(path, paths) {
  return paths.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
}

function withoutState(text) {
  return text.replace(/^- 状態: .*$/m, "");
}

// changed: [{ path, before, after }], with before or after null for an added or deleted file.
// specsBefore and specsAfter: every spec at the merge base and in the merged tree, parsed.
export function checkPullRequest({ kind, changed, specsBefore = [], specsAfter, body, spec: settings }) {
  const findings = [];
  const error = (path, message) => findings.push({ level: "error", path, message });
  const isSpec = (path) => isSpecPath(path, settings.dir);

  if (kind === "release") return findings;

  if (kind === "spec") {
    for (const file of changed) {
      if (!underAny(file.path, settings.paths)) {
        error(file.path, `仕様の PR で変えてよいのは ${settings.paths.join("、")} だけです。コードやテストは、仕様をマージした後の実装の PR で変えてください`);
      }
    }
    const acknowledged = new Set([...(body ?? "").matchAll(NO_IMPACT)].map((m) => m[1]));
    const changedNames = new Set(changed.filter((f) => isSpec(f.path)).map((f) => basename(f.path)));
    for (const file of changed) {
      const spec = specsAfter.find((s) => s.path === file.path);
      if (!spec) continue;
      if (spec.state !== "合意") error(file.path, "仕様の PR で変えた仕様は、状態を「合意」にしてください。マージが合意になります");
      const around = new Set([...neighbors(specsBefore, spec.name), ...neighbors(specsAfter, spec.name)]);
      for (const other of around) {
        if (changedNames.has(other) || acknowledged.has(other)) continue;
        error(file.path, `関わる仕様 ${other} を一緒に見直してください。直す必要がなければ、PR の本文に「影響なし: ${other} 理由」と書いてください`);
      }
    }
    return findings;
  }

  for (const file of changed) {
    if (!isSpec(file.path)) {
      if (underAny(file.path, settings.paths)) {
        error(file.path, "仕様のまわりの文書（用語集、ドメインの説明、ADR など）も、spec/ のブランチの PR で変えてください。そこで仕様一式との突き合わせを受けます");
      }
      continue;
    }
    if (file.before === null) {
      error(file.path, "仕様の追加は spec/ のブランチの PR で行ってください");
      continue;
    }
    if (file.after === null) {
      error(file.path, "仕様の削除は spec/ のブランチの PR で行ってください");
      continue;
    }
    if (withoutState(file.before) !== withoutState(file.after)) {
      error(file.path, "実装の PR では仕様を書き換えられません（変えてよいのは状態を「実装済み」にすることだけ）。仕様が実装と合わない時は、実装を止めて spec/ のブランチで仕様を直してください");
      continue;
    }
    const from = meta(file.before, "状態");
    const to = meta(file.after, "状態");
    if (from !== to && !(from === "合意" && to === "実装済み")) {
      error(file.path, `実装の PR で変えてよい状態は「合意」から「実装済み」だけです（今は「${from}」から「${to}」）`);
    }
  }
  return findings;
}
