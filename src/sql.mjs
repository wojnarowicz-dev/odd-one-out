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

const argv = process.argv.slice(2);
const DIR = argv[0];
const flag = makeFlag(argv);
const MINCONV = +flag('minconv', 3);   // count migracji musi holdsć pattern, by to była konwencja

// --- podzial na instrukcje, swiadomy cytowania dolarowego ---
function statements(sql) {
  const out = [];
  let buf = '', i = 0, start = 0;
  const n = sql.length;
  const push = () => { if (buf.trim()) out.push({ text: buf.trim(), start }); buf = ''; };
  while (i < n) {
    if (!buf.trim()) start = i;
    const c = sql[i], c2 = sql.slice(i, i + 2);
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

const norm = s => s.replace(/\s+/g, ' ').trim();

// --- extracting GRANT / REVOKE ---
function acl(stmt) {
  const s = norm(stmt);
  const m = s.match(/^(grant|revoke)\s+(?:grant\s+option\s+for\s+)?(.+?)\s+on\s+(function|procedure|routine|table|sequence|schema)\s+([^\s(]+)\s*(\([^)]*\))?/i);
  if (!m) return null;
  const kind = m[1].toLowerCase();
  const privs = m[2].toLowerCase();
  const objType = m[3].toLowerCase();
  const name = m[4].toLowerCase();
  const args = m[5] ? norm(m[5]) : '';
  const rolesM = s.match(kind === 'grant' ? /\bto\s+(.+)$/i : /\bfrom\s+(.+)$/i);
  const roles = rolesM ? rolesM[1].split(',').map(r => r.trim().toLowerCase()).filter(Boolean) : [];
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
function declaration(stmt) {
  const m = norm(stmt).match(
    /^create\s+(?:or\s+replace\s+)?function\s+([^\s(]+)\s*\([^)]*\)\s*returns\s+(?:setof\s+)?([a-z_][a-z0-9_]*)/i);
  return m ? { name: m[1].toLowerCase(), returns: m[2].toLowerCase() } : null;
}

// --- reading the migrations ---
const { loadConfig } = await import('./config.mjs');
const cfg = loadConfig(argv, DIR);
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.sql') && !cfg.isExcluded(path.join(DIR, f))).sort();
{
  const { noSourcesIn } = await import('./population.mjs');
  const missing = noSourcesIn(files.length, '.sql', DIR);
  if (missing) {
    console.log(missing);
    // NOTHING READ IS NOT A CLEAN RESULT. This branch said exactly that and
    // then exited 0, so a build pointed at a directory holding nothing of
    // this detector's kind was told the project was fine. The sentence was
    // right and the number contradicted it, and the number is the half a
    // build reads.
    const summary = summaryOf({ nothingRead: true });
    console.log('');
    console.log(t('summaryLine', summary.actionable, summary.explained,
      summary.notApplicable, summary.unreachable));
    console.log(t('summaryUnread'));
    process.exit(2);
  }
}
const perFile = [];
const declaredType = new Map();   // nazwa funkcji -> co zwraca; pozniejsza deklaracja wygrywa
for (const f of files) {
  const sql = readSource(path.join(DIR, f));
  const acls = [];
  for (const st of statements(sql)) {
    const a = acl(st.text);
    if (a) acls.push({ ...a, file: f, line: sql.slice(0, st.start).split('\n').length });
    const d = declaration(st.text);
    if (d) declaredType.set(d.name, d.returns);
  }
  perFile.push({ file: f, acls });
}

// --- convention and deviations, counted per migration ---
const FN = new Set(['function', 'procedure', 'routine']);
const both = [], onlyRevoke = [];
for (const pf of perFile) {
  const revoked = new Map(), granted = new Set();
  for (const a of pf.acls) {
    if (!FN.has(a.objType)) continue;
    if (a.kind === 'revoke') { if (!revoked.has(a.name)) revoked.set(a.name, a); }
    else if (/execute|all/.test(a.privs)) granted.add(a.name);
  }
  for (const [name, a] of revoked)
    (granted.has(name) ? both : onlyRevoke).push({ file: pf.file, name, a });
}

// TYP NIEZNANY ZNACZY ZGLASZAMY. Deklaracji moze nie byc w tym katalogu — funkcja
// powstala gdzie indziej albo wczesniej niz zakres skanowania. Wyciszenie czegos,
// czego nie sprawdzilismy, jest gorsze niz jedno zgloszenie za duzo, wiec
// pomijamy WYLACZNIE te funkcje, o ktorych wiemy, ze zwracaja trigger.
//
// Populacja `both` zostaje nietknieta: projekt, ktory nadaje EXECUTE takze
// funkcjom wyzwalaczy, nadal swiadczy o konwencji.
const skippedByType = onlyRevoke.filter(o => NEVER_NEEDS_EXECUTE.has(declaredType.get(o.name)));
const candidates = onlyRevoke.filter(o => !NEVER_NEEDS_EXECUTE.has(declaredType.get(o.name)));

// --- czy pozniejsza migracja to naprawila ---
//
// WSZYSTKIE nadania, nie pierwsze. Funkcja zwykle dostaje EXECUTE przy tworzeniu,
// gdzies dalej traci je przez revoke bez pary, a jeszcze pozniej dostaje z powrotem.
// Mapa pamietajaca tylko PIERWSZE nadanie widziala wtedy to sprzed odebrania,
// uznawala, ze naprawy nie ma, i kazala dopisac grant stojacy juz w katalogu.
const grantsFor = new Map();
for (const pf of perFile)
  for (const a of pf.acls)
    if (a.kind === 'grant' && FN.has(a.objType) && /execute|all/.test(a.privs)) {
      if (!grantsFor.has(a.name)) grantsFor.set(a.name, []);
      grantsFor.get(a.name).push({ file: pf.file, roles: a.roles });
    }
// pierwsze nadanie PO pliku, w ktorym odebrano; pliki sa posortowane, a nazwa
// migracji zaczyna sie od znacznika czasu, wiec porownanie nazw to porownanie czasu
const fixedAfter = o => (grantsFor.get(o.name) || []).find(g => g.file > o.file) || null;

// NAPRAWIONE POZNIEJ NIE LICZY SIE DO KODU WYJSCIA. Czerwone budowanie na rzeczy,
// ktora w tym samym katalogu jest juz naprawiona, uczy wylaczac narzedzie.
// Zgloszenie zostaje widoczne, w osobnej sekcji, i NIE idzie do migawki — inaczej
// `diff` policzylby je jako nowe i kod wyjscia wrocilby tylna furtka.
const fixedLater = candidates.filter(o => fixedAfter(o));
const deviations = candidates.filter(o => !fixedAfter(o));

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

  // NAPRAWIONE POZNIEJ — wypisane, nieliczone. Osobna sekcja, zeby nie mieszalo sie
  // z tym, na co trzeba zareagowac, i zeby nie znikalo bez sladu.
  if (fixedLater.length) {
    console.log(t('sqlFixedSection', fixedLater.length));
    console.log('');
    for (const o of fixedLater) {
      const g = fixedAfter(o);
      console.log('  ' + o.name + '  —  ' + rel(o.file) + ':' + o.a.line);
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
