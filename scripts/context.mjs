// SessionStart and SubagentStart hook: puts the rules in front of Claude before any work.
import { readFileSync } from "node:fs";
import { say } from "./lib/messages.mjs";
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
const lang = config.lang;
const m = say(lang);
// English is rules.md; another language is rules.<lang>.md beside it.
const file = (name) => (lang === "en" ? `${name}.md` : `${name}.${lang}.md`);
const rules = (read(file("rules")) + (config.spec ? read(file("rules-spec")) : ""))
  .replaceAll("{trunk}", config.trunk)
  .replaceAll("{release}", config.release)
  .replaceAll("{specPaths}", config.spec?.paths.join(lang === "ja" ? "、" : ", ") ?? "");

const notes = [];
if (hookEventName === "SubagentStart") {
  // A subagent works on what it was handed; repository setup is for the main conversation.
} else if (repo.state === "broken") {
  notes.push(m.brokenNote(configError));
} else if (repo.state === "unmanaged") {
  notes.push(m.unmanaged());
} else if (repo.state === "not-git") {
  notes.push(m.notGit());
}

process.stdout.write(
  JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: [rules, ...notes].join("\n") } }),
);
