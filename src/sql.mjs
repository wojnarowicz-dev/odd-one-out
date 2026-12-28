// odd-one-out / SQL pair — revoke without grant execute in the same migration.
//
// PARSING: not tree-sitter. GRANT/REVOKE is regular DDL, and the only real
// syntactic trap in Postgres migrations is dollar quoting ($$ ... $$), which
// holds plpgsql bodies full of semicolons. A naive split on ';' falls apart on
// the first function. The tokenizer below handles $tag$, '...' (with ''), and
// -- and /* */ comments. A deliberate choice, not a missing parser.
//
// RULE: a migration that revokes privileges on a function but grants EXECUTE to
// nobody in THE SAME file. Postgres grants EXECUTE to role `public` when a
// function is created, so `revoke ... from public` takes it away from everyone
// who held it only that way — service_role included.
import fs from 'node:fs';
import path from 'node:path';
import { makeFlag } from './args.mjs';
import { t } from './lang.mjs';
import { readSource, reportReadIssues, unreadCount } from './input.mjs';
import { summaryOf, exitCodeFor } from './summary.mjs';
import { compareRel, normalizeMatch, normalizeRel, quotePath } from './paths.mjs';
import { halt, installFatalHandler, wantsMachineStdout } from './fatal.mjs';

installFatalHandler();

const argv = process.argv.slice(2);
const dirArg = argv[0];
if (!dirArg) halt(2);
const DIR = dirArg;
const flag = makeFlag(argv);
const MINCONV = Number(flag('minconv', 3) ?? 3);   // how many migrations must hold the pattern for it to be a convention

/**
 * @typedef {object} SqlStatement
 * @property {string} text
 * @property {number} start
 *
 * @typedef {object} SqlAcl
 * @property {string} kind
 * @property {string} privs
 * @property {string} objType
 * @property {string} name
 * @property {string} args
 * @property {string[]} roles
 * @property {string} text
 * @property {string} [file]
 * @property {number} [line]
 */

// --- split into statements, aware of dollar quoting ---
/**
 * @param {string} sql
 * @returns {SqlStatement[]}
 */
function statements(sql) {
  /** @type {SqlStatement[]} */
  const out = [];
  let buf = '', i = 0, start = 0;
  const n = sql.length;
  const push = () => { if (buf.trim()) out.push({ text: buf.trim(), start }); buf = ''; };
  while (i < n) {
    if (!buf.trim()) start = i;
    const c = sql[i], c2 = sql.slice(i, i + 2);
    if (c === undefined) break;
    if (c2 === '--') { const j = sql.indexOf('\n', i); const e = j < 0 ? n : j; buf += ' '; i = e; continue; }
    if (c2 === '/*') { const j = sql.indexOf('*/', i + 2); const e = j < 0 ? n : j + 2; buf += ' '; i = e; continue; }
    if (c === "'") {
      let j = i + 1;
      while (j < n) { if (sql[j] === "'") { if (sql[j + 1] === "'") j += 2; else { j++; break; } } else j++; }
      buf += sql.slice(i, j); i = j; continue;
    }
    const dq = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
    if (dq) {
      const tag = dq[0];
      const j = sql.indexOf(tag, i + tag.length);
      const e = j < 0 ? n : j + tag.length;
      buf += sql.slice(i, e); i = e; continue;
    }
    if (c === ';') { push(); i++; continue; }
    buf += c; i++;
  }
  push();
  return out;
}

/** @param {string} s */
const norm = s => s.replace(/\s+/g, ' ').trim();

// --- extracting GRANT / REVOKE ---
/**
 * @param {string} stmt
 * @returns {SqlAcl | null}
 */
function acl(stmt) {
  const s = norm(stmt);
  const m = s.match(/^(grant|revoke)\s+(?:grant\s+option\s+for\s+)?(.+?)\s+on\s+(function|procedure|routine|table|sequence|schema)\s+([^\s(]+)\s*(\([^)]*\))?/i);
  if (!m) return null;
  if (m[1] === undefined || m[2] === undefined || m[3] === undefined || m[4] === undefined) return null;
  const kind = m[1].toLowerCase();
  const privs = m[2].toLowerCase();
  const objType = m[3].toLowerCase();
  const name = m[4].toLowerCase();
  const args = m[5] ? norm(m[5]) : '';
  const rolesM = s.match(kind === 'grant' ? /\bto\s+(.+)$/i : /\bfrom\s+(.+)$/i);
  const roleText = rolesM ? rolesM[1] : undefined;
  const roles = roleText ? roleText.split(',').map(r => r.trim().toLowerCase()).filter(Boolean) : [];
  return { kind, privs, objType, name, args, roles, text: s };
}

// --- extracting CREATE FUNCTION: name -> what it RETURNS ---
//
// The rule below must not touch trigger functions. PostgreSQL checks EXECUTE on
// a trigger function at CREATE TRIGGER, not when the trigger fires, and calling
// one directly fails with 0A000 "trigger functions can only be called as
// triggers". For them `revoke` with no matching `grant` is the correct end
// state, not half a pair — and suggesting the grant undoes a hardening migration.
//
// The declaration may sit in a DIFFERENT file from the revoke, so the map spans
// the whole directory and a later `create or replace` wins, the way the
// database would see it.
const NEVER_NEEDS_EXECUTE = new Set(['trigger', 'event_trigger']);
/**
 * @param {string} stmt
 * @returns {{ name: string, returns: string } | null}
 */
function declaration(stmt) {
  const m = norm(stmt).match(
    /^create\s+(?:or\s+replace\s+)?function\s+([^\s(]+)\s*\([^)]*\)\s*returns\s+(?:setof\s+)?([a-z_][a-z0-9_]*)/i);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  return { name: m[1].toLowerCase(), returns: m[2].toLowerCase() };
}

// --- reading the migrations ---
const { loadConfig } = await import('./config.mjs');
const cfg = loadConfig(argv, DIR);

const SKIP_SQL_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'fixtures', 'fixture', 'test', 'tests', '__tests__']);
const MAX_SQL_DEPTH = 5;

/**
 * @param {string} name
 * @returns {boolean}
 */
function isSqlName(name) {
  return name.toLowerCase().endsWith('.sql');
}

/**
 * Direct `*.sql` files in `dir`, the historical contract.
 * @param {string} dir
 * @returns {string[]}
 */
function sqlFilesIn(dir) {
  /** @type {string[]} */
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink() || !e.isFile() || !isSqlName(e.name)) continue;
    if (cfg.isExcluded(path.join(dir, e.name))) continue;
    out.push(e.name);
  }
  out.sort(compareRel);
  return out;
}

/**
 * Find migration folders under `root`, max depth 5. Never merges them.
 * @param {string} root
 * @returns {{ folders: string[], hintDir: string | null }}
 */
function discoverMigrationFolders(root) {
  /** @type {string[]} */
  const folders = [];
  /** @type {string | null} */
  let hintDir = null;
  /**
   * @param {string} dir
   * @param {number} depth
   */
  const walk = (dir, depth) => {
    if (depth > MAX_SQL_DEPTH) return;
    /** @type {fs.Dirent[]} */
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    let hasSql = false;
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const p = path.join(dir, e.name);
      if (e.isFile() && isSqlName(e.name) && !cfg.isExcluded(p)) hasSql = true;
    }
    const rel = normalizeRel(path.relative(root, dir) || '.');
    const match = normalizeMatch(rel);
    if (hasSql && rel !== '.') {
      if (hintDir === null) hintDir = rel;
      if (match === 'migrations' || match.endsWith('/migrations')
        || match === 'supabase/migrations' || match.endsWith('/supabase/migrations')) {
        folders.push(rel);
      }
    }
    if (depth === MAX_SQL_DEPTH) return;
    for (const e of entries) {
      if (e.isSymbolicLink() || !e.isDirectory()) continue;
      if (SKIP_SQL_DIRS.has(e.name.toLowerCase())) continue;
      const p = path.join(dir, e.name);
      if (cfg.isExcluded(p)) continue;
      walk(p, depth + 1);
    }
  };
  walk(root, 0);
  folders.sort(compareRel);
  return { folders, hintDir };
}

let scanDir = DIR;
let sqlHalt = false;
const topLevel = sqlFilesIn(DIR);
/** @type {string[]} */
let files = topLevel;
if (topLevel.length === 0) {
  const found = discoverMigrationFolders(DIR);
  if (found.folders.length === 1 && found.folders[0] !== undefined) {
    scanDir = path.join(DIR, found.folders[0]);
    process.stderr.write(t('sqlUsingNested', found.folders[0]) + '\n');
    files = sqlFilesIn(scanDir);
  } else if (found.folders.length > 1) {
    process.stderr.write(t('sqlMultipleFolders') + '\n');
    for (const folder of found.folders) {
      process.stderr.write('  ' + quotePath(folder) + '\n');
    }
    process.exitCode = 2;
    sqlHalt = true;
  } else if (found.hintDir) {
    process.stderr.write(t('sqlNestedHint', quotePath(found.hintDir)) + '\n');
  }
}
if (!sqlHalt) {
{
  const { noSourcesIn } = await import('./population.mjs');
  const missing = noSourcesIn(files.length, '.sql', DIR);
  if (missing) {
    const say = wantsMachineStdout(argv) ? console.error : console.log;
    say(missing);
    // NOTHING READ IS NOT A CLEAN RESULT. This branch said exactly that and
    // then exited 0, so a build pointed at a directory holding nothing of
    // this detector's kind was told the project was fine. The sentence was
    // right and the number contradicted it, and the number is the half a
    // build reads.
    const summary = summaryOf({ nothingRead: true });
    say('');
    say(t('summaryLine', summary.actionable, summary.explained,
      summary.notApplicable, summary.unreachable));
    say(t('summaryUnread'));
    halt(2);
  }
}
/** @type {Array<{ file: string, acls: SqlAcl[] }>} */
const perFile = [];
/** @type {Map<string, string>} */
const declaredType = new Map();   // function name -> what it returns; a later declaration wins
for (const f of files) {
  const sql = readSource(path.join(scanDir, f));
  /** @type {SqlAcl[]} */
  const acls = [];
  for (const st of statements(sql)) {
    const a = acl(st.text);
    if (a) acls.push({ ...a, file: f, line: sql.slice(0, st.start).split(/\r?\n/).length });
    const d = declaration(st.text);
    if (d) declaredType.set(d.name, d.returns);
  }
  perFile.push({ file: f, acls });
}

// --- convention and deviations, counted per migration ---
const FN = new Set(['function', 'procedure', 'routine']);
/** @type {Array<{ file: string, name: string, a: SqlAcl }>} */
const both = [];
/** @type {Array<{ file: string, name: string, a: SqlAcl }>} */
const onlyRevoke = [];
for (const pf of perFile) {
  /** @type {Map<string, SqlAcl>} */
  const revoked = new Map();
  /** @type {Set<string>} */
  const granted = new Set();
  for (const a of pf.acls) {
    if (!FN.has(a.objType)) continue;
    if (a.kind === 'revoke') { if (!revoked.has(a.name)) revoked.set(a.name, a); }
    else if (/execute|all/.test(a.privs)) granted.add(a.name);
  }
  for (const [name, a] of revoked)
    (granted.has(name) ? both : onlyRevoke).push({ file: pf.file, name, a });
}

// UNKNOWN TYPE MEANS WE REPORT. The declaration may not be in this directory —
// the function was created elsewhere, or earlier than the scan range. Muting
// something we did not check is worse than one extra finding, so we skip ONLY
// those functions we know return trigger.
//
// The `both` population stays untouched: a project that also grants EXECUTE to
// trigger functions still testifies to the convention.
const skippedByType = onlyRevoke.filter(o => NEVER_NEEDS_EXECUTE.has(declaredType.get(o.name) ?? ''));
const candidates = onlyRevoke.filter(o => !NEVER_NEEDS_EXECUTE.has(declaredType.get(o.name) ?? ''));

// --- did a later migration repair this ---
//
// ALL grants, not the first. A function usually receives EXECUTE at creation,
// loses it later through an unpaired revoke, and later still gets it back.
// A map that remembered only the FIRST grant then saw the grant from before
// the revoke, decided there was no repair, and asked to add a grant already
// present in the directory.
/** @type {Map<string, Array<{ file: string, roles: string[] }>>} */
const grantsFor = new Map();
for (const pf of perFile)
  for (const a of pf.acls)
    if (a.kind === 'grant' && FN.has(a.objType) && /execute|all/.test(a.privs)) {
      const list = grantsFor.get(a.name) ?? [];
      list.push({ file: pf.file, roles: a.roles });
      grantsFor.set(a.name, list);
    }
// the first grant AFTER the file in which it was revoked; files are sorted, and
// a migration name starts with a timestamp, so comparing names is comparing time
/**
 * @param {{ file: string, name: string, a: SqlAcl }} o
 * @returns {{ file: string, roles: string[] } | null}
 */
const fixedAfter = o => (grantsFor.get(o.name) || []).find(g => g.file > o.file) || null;

// FIXED LATER DOES NOT COUNT TOWARDS THE EXIT CODE. A red build over something
// already repaired in the same directory teaches people to switch the tool off.
// The finding stays visible, in its own section, and does NOT go into the
// snapshot — otherwise `diff` would count it as new and the exit code would
// come back through the back door.
const fixedLater = candidates.filter(o => fixedAfter(o));
const deviations = candidates.filter(o => !fixedAfter(o));

/** @param {string} f */
const rel = f => f;
console.log(t('sqlTitle'));
console.log(t('sqlDir', DIR));
console.log(t('sqlStats', files.length, perFile.reduce((s, p) => s + p.acls.length, 0)));
const distinct = new Set(both.map(b => b.name)).size;
console.log(t('sqlPairs', both.length, distinct, onlyRevoke.length));
if (skippedByType.length) console.log(t('sqlSkippedTriggers', skippedByType.length));
console.log('');

// BELOW THE THRESHOLD NOTHING IS REPORTED — INCLUDING IN THE SNAPSHOT.
//
// This used to be enforced only where the report is printed, so the run said
// "Too few revoke+grant pairs (1, threshold=3) to call it a convention.
// Reporting nothing." and wrote the finding to the snapshot anyway. `rank` then
// listed it as an ordinary result, and `rank` is what the help calls the
// readable output — so the tool declined to report something and showed it in
// the same breath. The java detector never had this split; found by
// test/amplify.mjs, thinning the fixture's convention below its threshold.
//
// The COUNTS below still describe the whole population. "Too little data" is a
// statement about the evidence, not a reason to hide how much of it there was.
const reported = both.length < MINCONV ? [] : deviations;

// ---- run snapshot and diff ----
const { prepare, diffHeader, resultExit } = await import('./snapshot.mjs');
const w = prepare(argv, {
  detector: 'sql',
  root: DIR,
  cfg,
  args: argv.slice(1),
  counts: {
    migrations: files.length,
    revokeGrantPairs: both.length,
    functionsWithPattern: distinct,
    withoutGrant: onlyRevoke.length,
    skippedTriggerFunctions: skippedByType.length,
    fixedInALaterMigration: fixedLater.length,
    deviations: deviations.length,
  },
  findings: reported.map(o => ({
    rule: 'revoke-bez-grant-execute',
    file: o.file,
    anchor: o.name,
    line: o.a.line,
    label: o.name + ' — revoke without grant execute in the same migration',
    meta: { via: distinct, odd: onlyRevoke.length },
  })),
});
const visible = new Set(w.toShow.map(f => f.file + ':' + f.line));
diffHeader(w);
console.log('');

// FOUR STATES, ONE LINE, BECAUSE A BUILD READS ONE NUMBER.
const summary = summaryOf({
  actionable: deviations.length,
  // A function fixed by a later migration WAS looked at and a reason exists.
  explained: fixedLater.length,
  // A trigger function never needs EXECUTE: out of scope by construction.
  notApplicable: skippedByType.length,
  unreadable: unreadCount(),
});
console.log('');
console.log(t('summaryLine', summary.actionable, summary.explained,
  summary.notApplicable, summary.unreachable));
if (summary.unreachable > 0 && summary.actionable === 0) console.log(t('summaryUnread'));
resultExit(exitCodeFor(summary, {
  newActionable: w.newCount,
  failOnState: argv.includes('--fail-on-state'),
}));

if (both.length < MINCONV) {
  console.log(t('sqlTooFew', both.length, MINCONV));
} else if (deviations.length === 0 && fixedLater.length === 0) {
  console.log(t('sqlNoDeviations'));
} else {
  deviations.filter(o => visible.has(o.file + ':' + o.a.line)).forEach((o, i) => {
    console.log('## [' + (i + 1) + '] ' + o.name + '  —  ' + rel(o.file));
    console.log('');
    console.log(t('secInconsistent'));
    console.log(t('sqlBody1', rel(o.file), o.a.line));
    console.log('       ' + o.a.text);
    console.log(t('sqlBody2'));
    console.log(t('sqlBody3'));
    console.log(t('sqlBody4'));
    console.log(t('sqlBody5', distinct));
    console.log('');
    console.log(t('secElsewhere'));
    for (const b of both.slice(0, 2)) {
      console.log('     ' + rel(b.file) + ':' + b.a.line);
      console.log('       ' + b.a.text);
    }
    console.log('');
    console.log(t('secFix'));
    console.log(t('sqlFixNew', rel(o.file)));
    console.log(t('sqlFixNew2'));
    console.log('     grant execute on function ' + o.name + ' ' + (o.a.args || '(...)') +
      ' to service_role;');
    console.log('');
  });

  // FIXED LATER — printed, not counted. A separate section, so it does not mix
  // with what needs a reaction, and so it does not vanish without a trace.
  if (fixedLater.length) {
    console.log(t('sqlFixedSection', fixedLater.length));
    console.log('');
    for (const o of fixedLater) {
      const g = fixedAfter(o);
      console.log('  ' + o.name + '  —  ' + rel(o.file) + ':' + o.a.line);
      if (!g) continue;
      console.log(t('sqlFixedLater', rel(g.file)));
      console.log('       grant execute ... to ' + g.roles.join(', '));
    }
    console.log('');
    console.log(t('sqlFixedLater2'));
    console.log('');
  }
}

// One sentence if any source was not valid UTF-8. Printed last, so it is the
// line left on screen rather than something scrolled past.
reportReadIssues(rel);
}
