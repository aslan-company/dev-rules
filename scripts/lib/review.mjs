// The AI review of a spec pull request: what Claude is asked, what it answers, and how a person dismisses a finding.
export const REVIEW_MARKER = "<!-- dev-rules:spec-review -->";
const FINDINGS_OPEN = "<!-- dev-rules:findings ";
const FINDINGS_CLOSE = " -->";
const DISMISS = /^[ \t]*\/spec-dismiss[ \t]+(F\d+)[ \t]+(\S[^\n]*)$/gm;

export const KINDS = { 矛盾: "書いてあることどうしが食い違う", 相反: "目的や業務ルールがぶつかる", 連動: "この変更に合わせて直すべき仕様が直っていない" };

export const FINDINGS_SCHEMA = {
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: Object.keys(KINDS) },
          specs: { type: "array", items: { type: "string" } },
          summary: { type: "string" },
          detail: { type: "string" },
          suggestion: { type: "string" },
        },
        required: ["kind", "specs", "summary", "detail", "suggestion"],
        additionalProperties: false,
      },
    },
  },
  required: ["findings"],
  additionalProperties: false,
};

export const SYSTEM_PROMPT = `あなたは仕様書のレビュアーです。プロダクトの仕様一式と、その一部を変える PR を受け取ります。PR をマージしても仕様一式が筋の通ったものになるかを確かめ、問題を指摘として返します。

指摘するのは次の3種類だけです。
${Object.entries(KINDS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n")}

変えた仕様の中だけでなく、変えた仕様とほかの全部の仕様、用語集、ドメインの説明、ADR との間を見てください。PR の本文で「影響なし」とされた仕様も、本当に影響がないかを確かめてください。

指摘しないもの: 誤字、言い回し、書式（書式は別の機械の確認が見ます）、好みの問題、PR が変えていない部分だけで閉じた既存の問題。確信の持てない推測も指摘しないでください。問題がなければ findings は空の配列にします。

各指摘の specs には関わる仕様のファイル名、summary には一文の要約、detail には食い違う箇所をそれぞれ短く引用して理由を、suggestion にはどう直せばよいかを書きます。すべて日本語で書きます。`;

export function buildUserPrompt({ documents, diff, body, dismissed }) {
  const parts = [
    "# 仕様一式（PR をマージした後の状態）",
    ...documents.map((d) => `<document path="${d.path}">\n${d.text}\n</document>`),
    "# この PR の差分",
    `<diff>\n${diff}\n</diff>`,
    "# PR の本文",
    `<body>\n${body || "（なし）"}\n</body>`,
  ];
  if (dismissed.length > 0) {
    parts.push(
      "# 人が「指摘にあたらない」と判断したもの",
      "次と同じ問題は、もう指摘しないでください。",
      ...dismissed.map((d) => `- [${d.kind}] ${d.summary}（理由: ${d.reason}）`),
    );
  }
  return parts.join("\n\n");
}

export function numbered(findings) {
  return findings.map((f, i) => ({ id: `F${i + 1}`, ...f }));
}

export function renderComment({ findings, dismissed, sha }) {
  const lines = [REVIEW_MARKER, `### 仕様の整合チェック（${sha.slice(0, 7)}）`, ""];
  if (findings.length === 0) {
    lines.push("指摘はありません。");
  } else {
    lines.push(`指摘が ${findings.length} 件あります。直すか、指摘にあたらない時は人が \`/spec-dismiss 番号 理由\` とコメントしてください。`, "");
    for (const f of findings) {
      lines.push(`**${f.id}（${f.kind}）${f.summary}**`, `関わる仕様: ${f.specs.join("、")}`, "", f.detail, "", `直し方: ${f.suggestion}`, "");
    }
  }
  if (dismissed.length > 0) {
    lines.push("", "<details><summary>人が外した指摘</summary>", "");
    for (const d of dismissed) lines.push(`- [${d.kind}] ${d.summary}（${d.by}: ${d.reason}）`);
    lines.push("", "</details>");
  }
  lines.push("", `${FINDINGS_OPEN}${JSON.stringify(findings)}${FINDINGS_CLOSE}`);
  return lines.join("\n");
}

function findingsOf(comment) {
  const start = comment.body.indexOf(FINDINGS_OPEN);
  if (start === -1) return [];
  const end = comment.body.indexOf(FINDINGS_CLOSE, start + FINDINGS_OPEN.length);
  try {
    return JSON.parse(comment.body.slice(start + FINDINGS_OPEN.length, end));
  } catch {
    return [];
  }
}

// comments: the pull request's comments in time order, each { author, body, fromReviewer }.
// A dismissal names a finding of the latest review comment before it; only people canDismiss allows count.
export function collectDismissals(comments, canDismiss) {
  const dismissed = [];
  let latest = [];
  for (const comment of comments) {
    if (comment.fromReviewer && comment.body.startsWith(REVIEW_MARKER)) {
      latest = findingsOf(comment);
      continue;
    }
    if (!canDismiss(comment.author)) continue;
    for (const m of comment.body.matchAll(DISMISS)) {
      const finding = latest.find((f) => f.id === m[1]);
      if (finding) dismissed.push({ kind: finding.kind, summary: finding.summary, reason: m[2].trim(), by: comment.author });
    }
  }
  return dismissed;
}

export function mentionsDismiss(text) {
  return /^[ \t]*\/spec-dismiss\b/m.test(text ?? "");
}
