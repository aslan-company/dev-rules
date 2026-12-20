// Cloud sessions have no transcript file, so the hooks also keep their own record of poteto-mode loading.
// record.mjs writes a marker per session when it sees the load; guard.mjs reads it.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SKILL = /^(?:[\w-]+:)?poteto-mode$/;
const TYPED = /^\s*\/(?:[\w-]+:)?poteto-mode(?:\s|$)/;

// Whether a PostToolUse or UserPromptSubmit event from the main conversation loads poteto-mode.
export function loadsPoteto(event) {
  if (event.agent_id) return false;
  if (event.hook_event_name === "PostToolUse") return event.tool_name === "Skill" && SKILL.test(event.tool_input?.skill ?? "");
  if (event.hook_event_name === "UserPromptSubmit") return TYPED.test(event.prompt ?? "");
  return false;
}

function markerPath(sessionId, dataDir) {
  if (typeof sessionId !== "string" || !/^[\w-]{1,128}$/.test(sessionId)) return null;
  return join(dataDir ?? process.env.CLAUDE_PLUGIN_DATA ?? join(tmpdir(), "dev-rules"), "poteto", sessionId);
}

export function markPoteto(sessionId, dataDir) {
  const path = markerPath(sessionId, dataDir);
  if (!path) return;
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${new Date().toISOString()}\n`);
}

export function potetoMarked(sessionId, dataDir) {
  const path = markerPath(sessionId, dataDir);
  return path !== null && existsSync(path);
}
