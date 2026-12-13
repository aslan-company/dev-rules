// Splits a Bash command line into simple commands: { env, words, cwd, stdin }.
// Good enough to read what git and gh are asked to do; not a full shell parser.

import { homedir } from "node:os";

const SEPARATORS = new Set([";", "&&", "||", "|", "&", "\n"]);
const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "time"]);

// Index just past the `)` that closes a `$(` whose body starts at `i`.
function substitutionEnd(line, i) {
  let depth = 1;
  while (i < line.length && depth > 0) {
    const c = line[i];
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      i = end === -1 ? line.length : end + 1;
    } else if (c === '"') {
      i = doubleQuoted(line, i + 1).end;
    } else if (line.startsWith("<<", i)) {
      i = heredoc(line, i).end;
    } else if (c === "\\") {
      i += 2;
    } else {
      if (c === "(") depth++;
      if (c === ")") depth--;
      i++;
    }
  }
  return i;
}

function doubleQuoted(line, i) {
  let text = "";
  while (i < line.length && line[i] !== '"') {
    if (line[i] === "\\" && i + 1 < line.length) {
      text += line[i + 1];
      i += 2;
    } else if (line.startsWith("$(", i)) {
      const end = substitutionEnd(line, i + 2);
      text += line.slice(i, end);
      i = end;
    } else {
      text += line[i];
      i++;
    }
  }
  return { text, end: i + 1 };
}

// `<<X`, `<<'X'`, `<<"X"`, `<<-X`: the body runs from the next line to the line that is the delimiter.
function heredoc(line, i) {
  const head = /^<<(-?)\s*(['"]?)([A-Za-z0-9_]+)\2/.exec(line.slice(i));
  if (!head) return { body: null, end: i + 2, afterHead: i + 2 };
  const afterHead = i + head[0].length;
  const lineEnd = line.indexOf("\n", afterHead);
  if (lineEnd === -1) return { body: "", end: line.length, afterHead };
  const lines = line.slice(lineEnd + 1).split("\n");
  const body = [];
  let consumed = lineEnd + 1;
  for (const l of lines) {
    consumed += l.length + 1;
    if ((head[1] ? l.trim() : l) === head[3]) break;
    body.push(l);
  }
  return { body: body.join("\n"), end: Math.min(consumed, line.length), afterHead };
}

const REDIRECTION = /^(&>>|&>|>>|>&|<&|>|<)/;

export function tokenize(line) {
  const tokens = [];
  const pendingHeredocs = [];
  let word = null;
  let i = 0;
  const push = () => {
    if (word !== null) tokens.push(word);
    word = null;
  };
  while (i < line.length) {
    const c = line[i];
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      word = (word ?? "") + line.slice(i + 1, end === -1 ? line.length : end);
      i = end === -1 ? line.length : end + 1;
    } else if (c === '"') {
      const q = doubleQuoted(line, i + 1);
      word = (word ?? "") + q.text;
      i = q.end;
    } else if (line.startsWith("$(", i)) {
      const end = substitutionEnd(line, i + 2);
      word = (word ?? "") + line.slice(i, end);
      i = end;
    } else if (c === "\\" && i + 1 < line.length) {
      if (line[i + 1] !== "\n") word = (word ?? "") + line[i + 1];
      i += 2;
    } else if (line.startsWith("<<", i) && !line.startsWith("<<<", i)) {
      push();
      const doc = heredoc(line, i);
      tokens.push({ redir: "<<", target: null, heredoc: doc.body ?? "" });
      pendingHeredocs.push(doc);
      i = doc.afterHead;
    } else if (REDIRECTION.test(line.slice(i)) && !(c === "&" && !/^&>/.test(line.slice(i)))) {
      if (word !== null && /^\d+$/.test(word)) word = null;
      push();
      let op = REDIRECTION.exec(line.slice(i))[0];
      i += op.length;
      const dup = /^(\d+|-)/.exec(line.slice(i));
      if (op.endsWith("&") && dup) {
        op += dup[0];
        i += dup[0].length;
        tokens.push({ redir: op, target: "" });
      } else {
        tokens.push({ redir: op, target: undefined });
      }
    } else if (c === "\n" || c === ";") {
      push();
      tokens.push({ sep: c });
      i++;
      if (c === "\n" && pendingHeredocs.length > 0) {
        i = Math.max(i, pendingHeredocs.at(-1).end);
        pendingHeredocs.length = 0;
      }
    } else if (c === "&" || c === "|") {
      push();
      const two = line.slice(i, i + 2);
      if (two === "&&" || two === "||") {
        tokens.push({ sep: two });
        i += 2;
      } else {
        tokens.push({ sep: c });
        i++;
      }
    } else if (c === "(" || c === ")") {
      push();
      tokens.push({ sep: ";" });
      i++;
    } else if (c === " " || c === "\t") {
      push();
      i++;
    } else if (c === "#" && word === null) {
      const end = line.indexOf("\n", i);
      i = end === -1 ? line.length : end;
    } else {
      word = (word ?? "") + c;
      i++;
    }
  }
  push();
  return tokens;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

function resolveDir(dir, to) {
  if (to === "~" || to.startsWith("~/")) return homedir() + to.slice(1);
  return to.startsWith("/") ? to : `${dir}/${to}`;
}

export function commands(line, cwd) {
  const out = [];
  let current = [];
  let stdin;
  let dir = cwd;
  const flush = () => {
    while (KEYWORDS.has(current[0])) current.shift();
    if (current.length === 0) {
      stdin = undefined;
      return;
    }
    const env = {};
    let k = 0;
    while (k < current.length && ASSIGNMENT.test(current[k])) {
      const at = current[k].indexOf("=");
      env[current[k].slice(0, at)] = current[k].slice(at + 1);
      k++;
    }
    let words = current.slice(k);
    if (words[0] === "export" || words[0] === "env") {
      for (const w of words.slice(1)) {
        if (ASSIGNMENT.test(w)) {
          const at = w.indexOf("=");
          env[w.slice(0, at)] = w.slice(at + 1);
        }
      }
      words = words[0] === "env" ? words.slice(1).filter((w) => !ASSIGNMENT.test(w)) : [];
    }
    if (words[0] === "cd" && words[1]) dir = resolveDir(dir, words[1]);
    out.push({ env, words, cwd: dir, stdin });
    current = [];
    stdin = undefined;
  };
  let awaitingTarget = false;
  for (const t of tokenize(line)) {
    if (typeof t === "object" && t.sep !== undefined) {
      if (SEPARATORS.has(t.sep)) flush();
      awaitingTarget = false;
    } else if (typeof t === "object") {
      if (t.heredoc !== undefined) stdin = t.heredoc;
      awaitingTarget = t.target === undefined;
    } else if (awaitingTarget) {
      awaitingTarget = false;
    } else {
      current.push(t);
    }
  }
  flush();
  return out;
}

const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);

// For `git [global options] <subcommand> <args>`, returns { sub, args, cwd, config }.
export function gitInvocation(cmd) {
  if (cmd.words[0] !== "git") return null;
  let cwd = cmd.cwd;
  const config = [];
  let i = 1;
  while (i < cmd.words.length && cmd.words[i].startsWith("-")) {
    const w = cmd.words[i];
    if (GIT_OPTIONS_WITH_VALUE.has(w)) {
      const value = cmd.words[i + 1] ?? "";
      if (w === "-C") cwd = resolveDir(cwd, value);
      if (w === "-c") config.push(value);
      i += 2;
    } else {
      i++;
    }
  }
  return { sub: cmd.words[i], args: cmd.words.slice(i + 1), cwd, config };
}

export function ghInvocation(cmd) {
  if (cmd.words[0] !== "gh") return null;
  return { group: cmd.words[1], action: cmd.words[2], args: cmd.words.slice(3) };
}

export function flagValue(args, names) {
  for (let i = 0; i < args.length; i++) {
    for (const name of names) {
      if (args[i] === name) return args[i + 1] ?? "";
      if (name.startsWith("--") && args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
    }
  }
  return undefined;
}

export function hasFlag(args, names) {
  return args.some((a) => names.includes(a) || names.some((n) => n.startsWith("--") && a.startsWith(`${n}=`)));
}

// True when a short option letter appears alone (`-n`) or inside a cluster (`-anm`).
export function hasShortFlag(args, letter) {
  return args.some((a) => /^-[A-Za-z]+$/.test(a) && a.slice(1).includes(letter));
}

export function positionals(args, valueFlags) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      out.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("-")) {
      if (valueFlags.includes(a)) i++;
      continue;
    }
    out.push(a);
  }
  return out;
}
