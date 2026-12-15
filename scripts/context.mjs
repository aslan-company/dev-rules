// SessionStart and SubagentStart hook: puts the rules in front of Claude before any work.
import { readFileSync } from "node:fs";
import { DEFAULTS, readRepo } from "./lib/repo.mjs";

const hookEventName = process.argv[2] === "subagent" ? "SubagentStart" : "SessionStart";
const event = JSON.parse(readFileSync(0, "utf8"));
let repo;
let configError;
try {
  repo = readRepo(event.cwd ?? process.cwd());
} catch (error) {
  repo = { state: "broken" };
  configError = error.message;
}
const config = repo.config ?? DEFAULTS;
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const rules = (read("rules.md") + (config.spec ? read("rules-spec.md") : ""))
  .replaceAll("{trunk}", config.trunk)
  .replaceAll("{release}", config.release)
  .replaceAll("{specPaths}", config.spec?.paths.join(", ") ?? "");

const notes = [];
if (hookEventName === "SubagentStart") {
  notes.push("あなたはサブエージェントです。作業の前に poteto-mode スキルの SKILL.md を読み、その手順に沿ってください。");
} else if (repo.state === "broken") {
  notes.push(`${configError}。最初にこれを直してください。直すまで commit、push、PR の作成とマージは止まります。`);
} else if (repo.state === "unmanaged") {
  notes.push(
    "このリポジトリには、まだ規約の準備（.dev-rules.json）がありません。作業を始める前に、/dev-rules:init で準備することを人に提案してください。",
  );
} else if (repo.state === "not-git") {
  notes.push("新しいプロジェクトを始める時は、git リポジトリを作ったあとに /dev-rules:init で規約の準備をしてください。");
}

process.stdout.write(
  JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: [rules, ...notes].join("\n") } }),
);
