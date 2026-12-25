// PostToolUse (Skill) and UserPromptSubmit hook: records that this session loaded poteto-mode.
// It never stops anything; a failure only means the guard falls back to the transcript.
import { readFileSync } from "node:fs";
import { loadsPoteto, markPoteto } from "./lib/poteto.mjs";

try {
  const event = JSON.parse(readFileSync(0, "utf8"));
  if (loadsPoteto(event)) markPoteto(event.session_id);
} catch {
  // Nothing to report: the guard explains what to do if poteto-mode still looks unloaded.
}
