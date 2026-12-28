// odd-one-out / pom.xml pair — a dead entry in dependencyManagement.
//
// dependencyManagement only PINS VERSIONS for dependencies declared elsewhere.
// An entry nobody declares does nothing — but reading pom.xml alone will not
// show that, because the declaration may be transitive or live in a profile.
//
// So we compare two things:
//   - the entries in dependencyManagement (from pom.xml, attributed to profiles)
//   - the actual tree from `mvn dependency:tree`
// An entry present in the first and absent from the second is dead.
//
// MIND THE PROFILES: `mvn -P X` DISABLES profiles marked activeByDefault. The
// tree has to be taken with the same profile set the entry lives in — otherwise
// the tool reports everything from the default profiles as dead. That is why
// --tree accepts several files: we take the union of artefacts from all runs.
import fs from 'node:fs';
import { flagAll as allValues } from './args.mjs';
import { t } from './lang.mjs';
import { readSource, reportReadIssues, unreadCount, wasUnreadable } from './input.mjs';
import { summaryOf, exitCodeFor } from './summary.mjs';
import { halt, installFatalHandler } from './fatal.mjs';

installFatalHandler();

const argv = process.argv.slice(2);
/** @param {string} n */
const flagAll = (n) => allValues(argv, n);
const POM = flagAll('pom')[0];
const TREES = flagAll('tree');
if (!POM || TREES.length === 0) {
  console.error(t('pomUsage'));
  halt(2);
}
const pomPath = POM;

const { loadConfig } = await import('./config.mjs');
const cfg = loadConfig(argv, pomPath.replace(/[^\/]+$/, ''));

const xml = readSource(pomPath);
// AN UNREAD TREE IS NOT AN EMPTY TREE. Empty text here used to mean "no
// artefacts", so every managed entry looked dead and the build went red over
// a file nobody opened. The dispatcher already refuses an unreadable --tree;
// this is the same refusal when the detector is started on its own.
if (wasUnreadable(pomPath)) {
  reportReadIssues();
  halt(2);
}

// --- properties, so ${...} in versions can be expanded ---
/** @type {Map<string, string>} */
const props = new Map();
const propBlock = xml.match(/<properties>([\s\S]*?)<\/properties>/);
if (propBlock && propBlock[1] !== undefined)
  for (const m of propBlock[1].matchAll(/<([A-Za-z0-9_.\-]+)>([^<]*)<\/\1>/g)) {
    if (m[1] !== undefined && m[2] !== undefined) props.set(m[1], m[2].trim());
  }
/**
 * @param {string | undefined} v
 * @returns {string}
 */
const expand = v => (v || '').replace(/\$\{([^}]+)\}/g, (_, k) => props.get(k) ?? '${' + k + '}');

/**
 * @typedef {object} PomProfile
 * @property {string} id
 * @property {boolean} active
 * @property {number} start
 * @property {number} end
 *
 * @typedef {object} PomDep
 * @property {string} g
 * @property {string} a
 * @property {string} v
 * @property {number} at
 * @property {number} [line]
 * @property {string | null} [profile]
 * @property {boolean} [profileActive]
 * @property {string} [key]
 * @property {boolean} [declaredInPom]
 */

// --- which profile a given offset in the file falls into ---
/** @type {PomProfile[]} */
const profiles = [];
for (const m of xml.matchAll(/<profile>([\s\S]*?)<\/profile>/g)) {
  const body = m[1];
  if (body === undefined || m.index === undefined) continue;
  const idMatch = body.match(/<id>([^<]+)<\/id>/);
  const id = idMatch && idMatch[1] !== undefined ? idMatch[1] : '?';
  const active = /<activeByDefault>\s*true\s*<\/activeByDefault>/.test(body);
  profiles.push({ id, active, start: m.index, end: m.index + m[0].length });
}
/**
 * @param {number} i
 * @returns {PomProfile | null}
 */
const profileAt = i => profiles.find(p => i >= p.start && i < p.end) || null;

/**
 * @param {string} block
 * @returns {PomDep[]}
 */
const parseDeps = (block) => {
  /** @type {PomDep[]} */
  const out = [];
  for (const d of block.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const body = d[1];
    if (body === undefined || d.index === undefined) continue;
    const g = (body.match(/<groupId>([^<]+)<\/groupId>/) || [])[1];
    const a = (body.match(/<artifactId>([^<]+)<\/artifactId>/) || [])[1];
    const v = (body.match(/<version>([^<]+)<\/version>/) || [])[1];
    if (g && a) out.push({ g: g.trim(), a: a.trim(), v: expand(v), at: d.index });
  }
  return out;
};

// --- dependencyManagement entries, attributed to a profile ---
/** @type {PomDep[]} */
const managed = [];
for (const m of xml.matchAll(/<dependencyManagement>([\s\S]*?)<\/dependencyManagement>/g)) {
  if (m[1] === undefined || m.index === undefined) continue;
  const prof = profileAt(m.index);
  for (const d of parseDeps(m[1])) {
    const line = xml.slice(0, m.index + d.at).split('\n').length;
    managed.push({ ...d, line, profile: prof ? prof.id : null, profileActive: prof ? prof.active : true });
  }
}

// --- declarations: <dependencies> outside dependencyManagement ---
const dmRanges = [...xml.matchAll(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g)]
  .flatMap(m => m.index === undefined ? [] : [[m.index, m.index + m[0].length]]);
/**
 * @param {number} i
 * @returns {boolean}
 */
const inDm = i => dmRanges.some(([s, e]) => s !== undefined && e !== undefined && i >= s && i < e);
/** @type {Set<string>} */
const declared = new Set();
for (const m of xml.matchAll(/<dependencies>([\s\S]*?)<\/dependencies>/g)) {
  if (m.index === undefined || m[1] === undefined) continue;
  if (inDm(m.index)) continue;
  for (const d of parseDeps(m[1])) declared.add(d.g + ':' + d.a);
}

// --- artifacts from the tree ---
/** @type {Set<string>} */
const inTree = new Set();
for (const f of TREES) {
  const txt = readSource(f);
  if (wasUnreadable(f)) {
    reportReadIssues();
    halt(2);
  }
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/([A-Za-z0-9_.\-]+):([A-Za-z0-9_.\-]+):[a-z-]+:([^:\s]+)(:[a-z]+)?\s*$/);
    if (m && m[1] !== undefined && m[2] !== undefined) inTree.add(m[1] + ':' + m[2]);
  }
}

// --- decision ---
// Two levels of evidence that must not be confused:
//   DEAD      — absent from the tree AND declared nowhere in <dependencies>.
//               Two independent witnesses; the verdict does not depend on how
//               fresh the tree is.
//   TO_CHECK  — absent from the tree, but DECLARED in <dependencies>. The usual
//               cause is a tree taken from a different pom.xml revision than the
//               one examined (or an inactive profile during that run), not a
//               dead entry. Reported separately and more weakly.
/** @type {PomDep[]} */
const dead = [];
/** @type {PomDep[]} */
const suspect = [];
/** @type {PomDep[]} */
const live = [];
for (const e of managed) {
  const key = e.g + ':' + e.a;
  const rec = { ...e, key, declaredInPom: declared.has(key) };
  if (inTree.has(key)) live.push(rec);
  else if (rec.declaredInPom) suspect.push(rec);
  else dead.push(rec);
}

console.log(t('pomTitle'));
console.log('pom=' + pomPath);
console.log(t('pomTrees', TREES.length, inTree.size));
console.log(t('pomProfiles', profiles.length ? profiles.map(p => p.id + (p.active ? '*' : '')).join(', ') + t('pomActiveByDefault') : t('pomProfilesNone')));
console.log(t('pomCounts', managed.length, live.length, dead.length, suspect.length));
console.log('');

// ---- run snapshot and diff ----
const { prepare, diffHeader, resultExit } = await import('./snapshot.mjs');
const w = prepare(argv, {
  detector: 'pom',
  root: pomPath,
  cfg,
  args: argv.slice(argv.indexOf('--pom') + 2),
  counts: { managed: managed.length, live: live.length, dead: dead.length, toCheck: suspect.length },
  findings: [
    ...dead.map(e => ({
      rule: 'martwy-wpis-dependencyManagement',
      file: pomPath, anchor: e.key ?? (e.g + ':' + e.a), line: e.line,
      label: (e.key ?? (e.g + ':' + e.a)) + ' — pins a version nothing declares',
      meta: { kind: 'DEAD', profil: e.profile || '(glowny)', via: live.length, odd: dead.length },
    })),
    ...suspect.map(e => ({
      rule: 'wpis-nieobecny-w-drzewie',
      file: pomPath, anchor: e.key ?? (e.g + ':' + e.a), line: e.line,
      label: (e.key ?? (e.g + ':' + e.a)) + ' — declared, but absent from the resolved tree',
      meta: { kind: 'TO_CHECK', profil: e.profile || '(glowny)', via: live.length, odd: suspect.length },
    })),
  ],
});
const visible = new Set(w.toShow.map(f => f.anchor));
diffHeader(w);
console.log('');

// FOUR STATES, ONE LINE, BECAUSE A BUILD READS ONE NUMBER.
const summary = summaryOf({
  actionable: dead.length,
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

for (const s of suspect.filter(x => visible.has(x.key ?? ''))) {
  console.log(t('pomSuspect1', s.key ?? ''));
  console.log(t('pomSuspect2', pomPath, s.line));
  console.log(t('pomSuspect3'));
  console.log(t('pomSuspect4'));
  console.log('');
}

if (dead.length === 0) {
  console.log(t('pomNoDead'));
} else {
  dead.filter(e => visible.has(e.key ?? '')).forEach((e, i) => {
    console.log('## [' + (i + 1) + '] ' + (e.key ?? '') + (e.v ? ':' + e.v : ''));
    console.log('');
    console.log(t('secInconsistent'));
    console.log(t('pomBody1', pomPath, e.line));
    console.log(t('pomBody2', e.profile ? t('pomScopeProfile', e.profile, e.profileActive ? t('pomActiveSuffix') : t('pomInactiveSuffix')) : t('pomScopeMain')));
    console.log(t('pomBody3', e.declaredInPom ? t('pomYes') : t('pomNo')));
    console.log('');
    console.log(t('secElsewhere'));
    const sameScope = live.filter(l => l.profile === e.profile).slice(0, 2);
    if (sameScope.length) {
      for (const l of sameScope)
        console.log(t('pomLive', pomPath, l.line, l.key, l.declaredInPom ? t('pomAlsoDeclared') : ''));
    } else {
      console.log(t('pomNoComparable'));
    }
    console.log('');
    console.log(t('secFix'));
    console.log(t('pomFix1', pomPath, e.line));
    console.log('     -     <dependency>');
    console.log('     -         <groupId>' + e.g + '</groupId>');
    console.log('     -         <artifactId>' + e.a + '</artifactId>');
    if (e.v) console.log('     -         <version>' + e.v + '</version>');
    console.log('     -     </dependency>');
    console.log(t('pomFix2'));
    console.log(t('pomFix3'));
    console.log('');
  });
}

// One sentence if any source was not valid UTF-8. Printed last, so it is the
// line left on screen rather than something scrolled past.
reportReadIssues();
