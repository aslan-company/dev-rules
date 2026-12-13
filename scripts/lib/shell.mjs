// Splits a Bash command line into simple commands: { env, words, cwd }.
// Good enough to read what git and gh are asked to do; not a full shell parser.

const SEPARATORS = new Set([";", "&&", "||", "|", "&", "\n"]);

export function tokenize(line) {
  const tokens = [];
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
      let j = i + 1;
      let s = "";
      while (j < line.length && line[j] !== '"') {
        if (line[j] === "\\" && j + 1 < line.length) j++;
        s += line[j];
        j++;
      }
      word = (word ?? "") + s;
      i = j + 1;
    } else if (c === "\\" && i + 1 < line.length) {
      if (line[i + 1] !== "\n") word = (word ?? "") + line[i + 1];
      i += 2;
    } else if (c === "\n" || c === ";") {
      push();
      tokens.push({ sep: c });
      i++;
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

export function commands(line, cwd) {
  const out = [];
  let current = [];
  let dir = cwd;
  const flush = () => {
    if (current.length === 0) return;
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
    if (words[0] === "cd" && words[1]) {
      dir = words[1].startsWith("/") ? words[1] : `${dir}/${words[1]}`;
    }
    out.push({ env, words, cwd: dir });
    current = [];
  };
  for (const t of tokenize(line)) {
    if (typeof t === "object" && SEPARATORS.has(t.sep)) flush();
    else current.push(t);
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
      if (w === "-C") cwd = value.startsWith("/") ? value : `${cwd}/${value}`;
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

// Reads `--flag value`, `--flag=value` and `-f value` forms.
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
