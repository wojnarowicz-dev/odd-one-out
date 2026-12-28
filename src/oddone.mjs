// odd-one-out — PR-Miner-style deviation finder for Java.
// Unit of analysis: (innermost function-like node, receiver expression).
// Itemset: set of method names invoked on that receiver inside that unit.
// Rule A->B mined over units; a violation is a unit that has A but not B.
import { javaParser, childrenOf } from './parser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';
import { makeFlag } from './args.mjs';
import { readSource, reportReadIssues, unreadCount } from './input.mjs';
import { summaryOf, exitCodeFor } from './summary.mjs';
import { halt, installFatalHandler, wantsMachineStdout } from './fatal.mjs';

installFatalHandler();

const argv = process.argv.slice(2);
const rootArg = argv[0];
if (!rootArg) halt(2);
const ROOT = rootArg;
const flag = makeFlag(argv);
const MINSUP = Number(flag('minsup', 3) ?? 3);
const MINCONF = Number(flag('minconf', 0.6) ?? 0.6);
const MAXVIOL = Number(flag('maxviol', 4) ?? 4);
const TOP = Number(flag('top', 10) ?? 10);
const ONLY = flag('only', null) ? String(flag('only', '')).split(',') : null;

const { loadConfig } = await import('./config.mjs');
const cfg = loadConfig(argv, ROOT);

/**
 * @param {string} dir
 * @param {string[]} [acc]
 * @returns {string[]}
 */
function javaFiles(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (cfg.isExcluded(p)) continue;
    if (e.isDirectory()) javaFiles(p, acc);
    else if (e.name.toLowerCase().endsWith('.java')) acc.push(p);
  }
  return acc;
}

const parser = await javaParser();

// PAIR SCOPE — how close two calls must stand to count as a pair. Three
// levels, widest first:
//
//   file    — anywhere in the file on the same receiver. Handling that sits in
//             another method of the same file WILL be seen, so the place is not
//             reported. Fewest false positives of that class, but also the
//             weakest notion of a "pair" — two calls a thousand lines apart are
//             not a pair in any useful sense.
//   method  — within a method or constructor; lambdas count towards the method
//             they sit in.
//   lambda  — within the innermost function, lambdas included (the default).
//             The sharpest notion of a pair; at the same time any handling
//             moved one level up looks like an omission.
/** @type {Record<string, Set<string>>} */
const SCOPES = {
  lambda: new Set(['method_declaration', 'constructor_declaration',
    'compact_constructor_declaration', 'lambda_expression', 'static_initializer']),
  method: new Set(['method_declaration', 'constructor_declaration',
    'compact_constructor_declaration', 'static_initializer']),
  file: new Set(),
};
const SCOPE = String(flag('scope', 'lambda') ?? 'lambda');
const FUNC_LIKE = SCOPES[SCOPE];
if (!FUNC_LIKE) {
  console.error(t('javaUnknownScope', SCOPE));
  halt(2);
}

const files = javaFiles(ROOT);
files.sort((a, b) => a.replace(/\\/g, '/').localeCompare(b.replace(/\\/g, '/')));
{
  const { noSourcesIn } = await import('./population.mjs');
  const missing = noSourcesIn(files.length, '.java', ROOT);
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
/**
 * @typedef {object} JavaUnit
 * @property {string} file
 * @property {number} unitLine
 * @property {string} unitKind
 * @property {string} recv
 * @property {string | null} typeName
 * @property {Map<string, number[]>} items
 * @property {boolean} freshlyCreated
 * @property {number} [subset]
 *
 * @typedef {object} JavaRule
 * @property {string} A
 * @property {string} B
 * @property {number} sup
 * @property {number} supA
 * @property {number} conf
 * @property {number} viol
 * @property {number} score
 * @property {number | null} [stab]
 * @property {string} [stabDesc]
 *
 * @typedef {object} UnitRef
 * @property {number} line
 * @property {string} kind
 */

/** @type {Map<string, JavaUnit>} */
const units = new Map();
/** @type {string[]} */
const parseErrors = [];
let parsed = 0;

// RECEIVER TYPE. Without it `mediaControl.setOnEndOfMedia()` (MediaControl, a
// no-argument method of a project class) and `mediaPlayer.setOnEndOfMedia(...)`
// (javafx.MediaPlayer) count as the same item — because the rule looks at the
// method name, not at what it is called on.
//
// Type resolution is deliberately shallow and has two sources:
//   1. declarations of variables, fields and parameters in the file (name -> type),
//   2. an EXPRESSION -> TYPE map collected across the whole project from
//      declarations with an initialiser: `MediaPlayer player =
//      mediaView.getMediaPlayer();` teaches that `mediaView.getMediaPlayer()`
//      has type MediaPlayer.
// The second source is essential here: without it, receivers that are method
// calls stay unresolved and drop out of the population together with the real
// deviations.
//
// The scope is per file, not per block — shadowing is rare and deliberately
// ignored; a wrong type guess yields the same outcome as no type at all, the
// "?" item.
const TYPES = String(flag('types', 'on')) !== 'off';
/** @type {Map<string, string>} */
const exprTypes = new Map();   // normalised expression -> type (whole project)

/** @param {unknown} t */
const bareType = t => String(t).replace(/<.*/s, '').replace(/\[\]/g, '').trim();
/** @param {string} s */
const norm = s => s.replace(/\s+/g, '');

// first pass: expression -> type map for the whole project
if (TYPES) {
  for (const file of files) {
    const src = readSource(file);
    const tree = parser.parse(src);
    if (!tree) continue;
    /**
     * @param {import('web-tree-sitter').Node} node
     */
    const collect = (node) => {
      if (node.type === 'local_variable_declaration' || node.type === 'field_declaration') {
        const t = node.childForFieldName('type');
        if (t && t.text !== 'var') {
          for (const d of childrenOf(node)) {
            if (d.type !== 'variable_declarator') continue;
            const val = d.childForFieldName('value');
            if (val && (val.type === 'method_invocation' || val.type === 'field_access'))
              exprTypes.set(norm(val.text), bareType(t.text));
          }
        }
      }
      for (const child of childrenOf(node)) collect(child);
    };
    collect(tree.rootNode);
  }
}

for (const file of files) {
  const src = readSource(file);
  const tree = parser.parse(src);
  parsed++;
  if (!tree) {
    parseErrors.push(file);
    continue;
  }
  if (tree.rootNode.hasError) parseErrors.push(file);

  // declarations in this file: name -> type
  /** @type {Map<string, string>} */
  const varTypes = new Map();
  if (TYPES) {
    /**
     * @param {import('web-tree-sitter').Node} node
     */
    const collectDeclarations = (node) => {
      if (node.type === 'local_variable_declaration' || node.type === 'field_declaration') {
        const t = node.childForFieldName('type');
        if (t && t.text !== 'var')
          for (const d of childrenOf(node)) {
            if (d.type === 'variable_declarator') {
              const n = d.childForFieldName('name');
              if (n) varTypes.set(n.text, bareType(t.text));
            }
          }
      } else if (node.type === 'formal_parameter' || node.type === 'catch_formal_parameter') {
        const t = node.childForFieldName('type');
        const n = node.childForFieldName('name');
        if (t && n && t.text !== 'var') varTypes.set(n.text, bareType(t.text));
      }
      for (const child of childrenOf(node)) collectDeclarations(child);
    };
    collectDeclarations(tree.rootNode);
  }

  // ALIASES. `final MediaPlayer toDispose = player;` and one line later
  // `toDispose.dispose()` inside a lambda — the same object, but to the detector
  // these were two different receivers in two different units, so `dispose`
  // looked orphaned. The finding came purely from renaming a variable.
  //
  // Two steps, both required:
  //   1. canonicalise the name: x = y  =>  calls on x count as calls on y;
  //   2. attribute the call to the unit in which the variable was DECLARED,
  //      not the one the call stands in. Without that, an alias inside a lambda
  //      still sits in a unit separate from the rest of the object's life.
  // OFF BY DEFAULT — measured, it makes results worse. It removes exactly the
  // false positive it was written for (Loading.java:974, the toDispose alias),
  // but attributing calls to the declaring unit also merges unrelated calls and
  // creates new rules on query methods (setOnError -> getStatus). Balance on the
  // author's project: -1 false positive, +2 new ones; accuracy 29% -> 21%.
  // It stays as an option: in code that passes handles between variables more
  // often, the balance may go the other way.
  const ALIASES = String(flag('aliases', 'off')) === 'on';
  /** @type {Map<string, string>} */
  const alias = new Map();       // name -> canonical name
  /** @type {Map<string, Array<{ unit: UnitRef, start: number, end: number }>>} */
  const declarations = new Map();  // name -> [{unit, start, end}]

  // SCOPES, NOT THE BARE NAME. A file-wide "name -> unit" map is wrong:
  // `player` may be declared in three methods, and then every call would be
  // attributed to the last of them. So we record the span of the function the
  // declaration sits in, and at the call site pick the span that contains it.
  if (ALIASES) {
    /**
     * @param {import('web-tree-sitter').Node} node
     * @param {UnitRef | null} unit
     * @param {{ start: number, end: number } | null} span
     */
    const collectAliases = (node, unit, span) => {
      if (FUNC_LIKE.has(node.type)) {
        const nn = node.childForFieldName ? node.childForFieldName('name') : null;
        unit = {
          line: node.startPosition.row + 1,
          kind: node.type === 'lambda_expression' ? 'lambda' : (nn ? nn.text : node.type),
        };
        span = { start: node.startIndex, end: node.endIndex };
      }
      if (node.type === 'local_variable_declaration') {
        for (const d of childrenOf(node)) {
          if (d.type !== 'variable_declarator') continue;
          const n = d.childForFieldName('name');
          const v = d.childForFieldName('value');
          if (!n) continue;
          if (v && v.type === 'identifier') alias.set(n.text, v.text);
          if (unit && span) {
            const list = declarations.get(n.text) ?? [];
            list.push({ unit, start: span.start, end: span.end });
            declarations.set(n.text, list);
          }
        }
      } else if (node.type === 'assignment_expression') {
        const l = node.childForFieldName('left');
        const r = node.childForFieldName('right');
        if (l && r && l.type === 'identifier' && r.type === 'identifier') alias.set(l.text, r.text);
      }
      for (const child of childrenOf(node)) collectAliases(child, unit, span);
    };
    collectAliases(tree.rootNode, null, null);
  }

  // the declaration that encloses this call; with several, take the narrowest
  /**
   * @param {string} name
   * @param {number} pos
   * @returns {UnitRef | null}
   */
  const declaringUnitFor = (name, pos) => {
    const list = declarations.get(name);
    if (!list) return null;
    let best = null;
    for (const d of list) {
      if (pos < d.start || pos > d.end) continue;
      if (!best || (d.end - d.start) < (best.end - best.start)) best = d;
    }
    return best ? best.unit : null;
  };

  /**
   * @param {string} n
   * @returns {string}
   */
  const canonical = (n) => {
    let x = n, i = 0;
    while (alias.has(x) && i++ < 8) {
      const next = alias.get(x);
      if (next === undefined) break;
      x = next;
    }   // the counter guards against a cycle x=y, y=x
    return x;
  };

  // RECEIVER CREATED IN THIS VERY UNIT (signal 2). Collected before the main
  // pass, because `new X()` may stand after the calls as well as before them.
  /** @type {Map<string, Set<string>>} */
  const createdInUnit = new Map();   // "line:kind" -> Set(names)
  {
    /**
     * @param {import('web-tree-sitter').Node} node
     * @param {string | null} unit
     */
    const collectCreated = (node, unit) => {
      if (FUNC_LIKE.has(node.type)) {
        const nn = node.childForFieldName ? node.childForFieldName('name') : null;
        unit = (node.startPosition.row + 1) + ':' +
          (node.type === 'lambda_expression' ? 'lambda' : (nn ? nn.text : node.type));
      }
      /** @param {string} name */
      const remember = (name) => {
        const k = unit || 'top';
        const set = createdInUnit.get(k) ?? new Set();
        set.add(name);
        createdInUnit.set(k, set);
      };
      if (node.type === 'variable_declarator') {
        const n = node.childForFieldName('name');
        const v = node.childForFieldName('value');
        if (n && v && v.type === 'object_creation_expression') remember(n.text);
      } else if (node.type === 'assignment_expression') {
        const l = node.childForFieldName('left');
        const r = node.childForFieldName('right');
        if (l && r && l.type === 'identifier' && r.type === 'object_creation_expression')
          remember(l.text);
      }
      for (const child of childrenOf(node)) collectCreated(child, unit);
    };
    collectCreated(tree.rootNode, null);
  }

  /**
   * @param {import('web-tree-sitter').Node | null} obj
   * @param {string} recvText
   * @returns {string | null}
   */
  const receiverType = (obj, recvText) => {
    if (!TYPES) return null;
    if (!obj) return null;
    if (obj.type === 'identifier') {
      const known = varTypes.get(obj.text);
      if (known) return known;
      if (/^[A-Z]/.test(obj.text)) return obj.text;      // static call
      return null;
    }
    return exprTypes.get(recvText) || null;
  };

  /**
   * @param {import('web-tree-sitter').Node} node
   * @param {UnitRef | null} unit
   */
  const walk = (node, unit) => {
    if (FUNC_LIKE.has(node.type)) {
      const nameNode = node.childForFieldName ? node.childForFieldName('name') : null;
      unit = {
        line: node.startPosition.row + 1,
        kind: node.type === 'lambda_expression' ? 'lambda' : (nameNode ? nameNode.text : node.type),
      };
    }
    if (node.type === 'method_invocation') {
      const obj = node.childForFieldName('object');
      const nm = node.childForFieldName('name');
      if (nm) {
        let recv = obj ? obj.text.replace(/\s+/g, '') : 'this';
        // a receiver that is a plain name is reduced to its canonical name, and
        // the call is attributed to the unit in which that name was created
        let unitForCall = unit;
        if (ALIASES && obj && obj.type === 'identifier') {
          recv = canonical(obj.text);
          const d = declaringUnitFor(recv, node.startIndex);
          if (d) unitForCall = d;
        }
        const key = file + ' ' + (unitForCall ? unitForCall.line + ':' + unitForCall.kind : 'top') + ' ' + recv;
        let u = units.get(key);
        if (!u) {
          u = {
            file,
            unitLine: unitForCall ? unitForCall.line : 0,
            unitKind: unitForCall ? unitForCall.kind : 'top',
            recv, typeName: receiverType(obj, recv), items: new Map(),
            freshlyCreated: (createdInUnit.get(
              (unitForCall ? unitForCall.line + ':' + unitForCall.kind : 'top')) || new Set()).has(recv),
          };
          units.set(key, u);
        }
        // The item carries the receiver type: MediaPlayer#setOnError is not the
        // same as MediaControl#setOnEndOfMedia. An unresolved type gives "?".
        const item = TYPES ? (u.typeName || '?') + '#' + nm.text : nm.text;
        const lines = u.items.get(item) ?? [];
        lines.push(nm.startPosition.row + 1);
        u.items.set(item, lines);
      }
    }
    for (const child of childrenOf(node)) walk(child, unit);
  };
  walk(tree.rootNode, null);
}

// ---- mine ----
const all = [...units.values()];
/** @type {Map<string, number>} */
const supA = new Map();
for (const u of all) for (const it of u.items.keys()) supA.set(it, (supA.get(it) || 0) + 1);
const frequent = new Set([...supA].filter(e => e[1] >= MINSUP).map(e => e[0]));

/** @type {Map<string, number>} */
const supAB = new Map();
for (const u of all) {
  const its = [...u.items.keys()].filter(i => frequent.has(i)).sort();
  for (let i = 0; i < its.length; i++)
    for (let j = i + 1; j < its.length; j++) {
      const left = its[i];
      const right = its[j];
      if (left === undefined || right === undefined) continue;
      const k = left + ' ' + right;
      supAB.set(k, (supAB.get(k) || 0) + 1);
    }
}

// A PAIR OF PURE READS IS NOT A CONVENTION.
//
// The mining does not care what a method does, so `getName` followed by
// `getBirthDate` looked exactly like `stop` followed by `dispose`. Reading one
// field and not the other is not a defect; failing to release a player is. On
// the author's own code this barely showed — 15% of findings — because that
// code is full of calls that change state. On spring-petclinic, where most
// calls are reads, it was 71% and sat at the top of the list.
//
// ONLY WHEN BOTH SIDES ARE READS. `hasNext -> next` and `getInputStream ->
// close` stay: a read paired with something that acts is exactly the shape
// worth reporting.
//
// The prefixes require the next character to be a capital (or the end), so
// `toggleX` is not mistaken for a `to...` conversion and `issueX` not for an
// `is...` test. `--accessors keep` restores the old behaviour for comparison.
const ACCESSOR_PREFIX = /^(get|is|has|to|as)([A-Z]|$)/;
const ACCESSOR_EXACT = new Set([
  'size', 'length', 'count', 'charAt', 'codePointAt', 'indexOf', 'lastIndexOf',
  'contains', 'containsKey', 'containsValue', 'startsWith', 'endsWith',
  'equals', 'hashCode', 'compareTo', 'name', 'ordinal', 'value', 'values',
  'keySet', 'entrySet', 'iterator', 'stream', 'substring', 'trim', 'split',
  'elementAt', 'peek', 'first', 'last',
]);
const ACCESSORS = String(flag('accessors', 'drop'));
/** @param {string} s */
const itemName = s => (s.includes('#') ? s.slice(s.indexOf('#') + 1) : s);
// TWO SIBLING PREDICATES ARE THE EXCEPTION. Forgetting to read one of two
// fields is not a defect; forgetting one of two sibling STATE CHECKS is a
// whole class of them. Measured on the author's project, the first version of
// this filter removed `Duration#isUnknown -> Duration#isIndefinite` at
// Screen.java:877, where the code guards isUnknown() and the same
// file guards both twenty lines further down. For media of indefinite length
// toMillis() is infinite, the `<= 0` guard does not catch it, and the (int)
// cast yields 2147483647 seconds instead of -1. That is a real defect and the
// filter was eating it.
//
// So a pair is dropped when both sides are reads, UNLESS both sides are
// boolean predicates. `getName -> isNew` is still dropped: a value read next
// to a predicate carries no obligation either way.
const PREDICATE_PREFIX = /^(is|has)([A-Z]|$)/;
/** @param {string} s */
const isPredicate = s => PREDICATE_PREFIX.test(itemName(s));
/** @param {string} s */
const isAccessor = s => {
  const m = itemName(s);
  return ACCESSOR_PREFIX.test(m) || ACCESSOR_EXACT.has(m);
};
/**
 * @param {string} A
 * @param {string} B
 */
const bothPureReads = (A, B) =>
  isAccessor(A) && isAccessor(B) && !(isPredicate(A) && isPredicate(B));

/** @type {JavaRule[]} */
const rules = [];
let droppedAccessorRules = 0;
for (const [k, ab] of supAB) {
  if (ab < MINSUP) continue;
  const [x, y] = k.split(' ');
  if (x === undefined || y === undefined) continue;
  for (const [A, B] of [[x, y], [y, x]]) {
    if (A === undefined || B === undefined) continue;
    // --only takes METHOD NAMES; items may carry a type prefix (Type#name)
    /** @param {string} s */
    const name = s => s.includes('#') ? s.slice(s.indexOf('#') + 1) : s;
    if (ONLY && ONLY.indexOf(name(A)) < 0 && ONLY.indexOf(name(B)) < 0) continue;
    if (ACCESSORS !== 'keep' && bothPureReads(A, B)) { droppedAccessorRules++; continue; }
    const supportA = supA.get(A) || 0;
    const conf = ab / supportA;
    const viol = supportA - ab;
    if (conf < MINCONF || viol < 1 || viol > MAXVIOL) continue;
    rules.push({ A, B, sup: ab, supA: supportA, conf, viol, score: ab * conf * conf });
  }
}
rules.sort((a, b) => b.score - a.score);

// ---- pattern stability ----
//
// A pattern present in EVERY subset of the population is more trustworthy than
// one that only emerges from the whole. The latter often means the rule was
// glued together from several independent habits living in different parts of
// the project.
//
// NOTE — this is a CHECK, not a change of population. The rules are mined from
// the whole set (above) and nothing here touches that; the subsets serve only
// to count how evenly the pattern is spread. Splitting the population the
// detector WORKS ON makes results worse — measured with scope `method` (7%).
//
// The split is BY FILE, not by unit: a class must not be spread across subsets,
// because then each subset would see a truncated fragment of its habits.
const SUBSETS = Math.max(2, Number(flag('subsets', 4) ?? 4));
/** @param {string} s */
const fileHash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % SUBSETS;
};
// THE KEY IS THE PATH INSIDE THE TREE, NOT THE PATH ON THIS MACHINE.
// Hashing the absolute path made the subset split — and therefore stabDesc —
// depend on where the repository happened to be cloned. The same fixture then
// produced different golden fields on two checkouts of the same commit.
/** @param {string} f */
const subsetKey = (f) => path.relative(ROOT, f).split(path.sep).join('/');
for (const u of all) u.subset = fileHash(subsetKey(u.file));

for (const r of rules) {
  const supAi = new Array(SUBSETS).fill(0);
  const supABi = new Array(SUBSETS).fill(0);
  for (const u of all) {
    if (!u.items.has(r.A) || u.subset === undefined) continue;
    supAi[u.subset] = (supAi[u.subset] ?? 0) + 1;
    if (u.items.has(r.B)) supABi[u.subset] = (supABi[u.subset] ?? 0) + 1;
  }

  // a "decisive" subset is one in which the antecedent occurs at all
  let decisive = 0, holds = 0;
  for (let i = 0; i < SUBSETS; i++) {
    const aCount = supAi[i] ?? 0;
    if (aCount === 0) continue;
    decisive++;
    if ((supABi[i] ?? 0) / aCount >= MINCONF) holds++;
  }

  // cumulative: does the rule hold on every prefix of the subsets
  let kumA = 0, kumAB = 0, prefixes = 0, prefixesHold = 0;
  for (let i = 0; i < SUBSETS; i++) {
    kumA += supAi[i] ?? 0; kumAB += supABi[i] ?? 0;
    if (kumA === 0) continue;
    prefixes++;
    if (kumAB / kumA >= MINCONF) prefixesHold++;
  }

  r.stab = decisive === 0 ? null
    : +(((holds / decisive) + (prefixes ? prefixesHold / prefixes : 1)) / 2).toFixed(2);
  r.stabDesc = decisive === 0 ? t('ageNoData')
    : t('javaStabDesc', holds, decisive, prefixesHold, prefixes);
}

// ---- the "setter next to setter" sieve ----
//
// Mechanical co-occurrences of configuration calls occupied the first twelve
// positions of the ranking in discovery mode: setMinHeight -> setMinWidth,
// initModality -> initOwner, setCycleCount -> play. Their order and
// completeness are accidental, and a missing one of them is not a bug.
//
// Three signals, each switchable on its own (--filter 1 / 2 / 3 / 1,3) so that
// it is possible to measure what each removes. The sieve acts on RULES and
// FINDINGS — the population the rules were mined from is left untouched.
//
// MIND THE BOUNDARY: `setOnError` starts with "set" but ATTACHES AN EVENT
// HANDLER rather than setting a value. It has to survive every signal, or we
// lose the known answer MediaPlayer#dispose -> MediaPlayer#setOnError.
// ALL THREE ARE ON BY DEFAULT — measured; they take away no known answer and
// improve both modes:
//   discovery mode: verified hits move from position 88 to 47 of 99
//   --only setOnError: 14 -> 12 findings; the two removed are Menu.java:2690
//   and Preview.java:498, both judged false beforehand
// `--filter none` turns the sieve off.
const FILTER_RAW = String(flag('filter', '1,2,3'));
const FILTER = new Set(
  /^(none|off|missing)$/i.test(FILTER_RAW) ? []
    : FILTER_RAW.split(',').map(s => s.trim()).filter(Boolean));

/** @param {string} s */
const methodName = s => (s.includes('#') ? s.slice(s.indexOf('#') + 1) : s);
// setter = sets a value; setOnX is NOT a setter, it attaches an event handler
/** @param {string} s */
const isSetter = s => /^set[A-Z]/.test(methodName(s)) && !/^setOn[A-Z]/.test(methodName(s));
// signal 1: both sides are plain setters
/** @param {JavaRule} r */
const s1 = r => isSetter(r.A) && isSetter(r.B);

// signal 3: both sides SET STATE — recognised by the shape of the name, not by
// exclusion.
//
// THE FIRST VERSION WAS WRONG and it is worth knowing why. It defined "sets
// state" as "is neither an event nor a lifecycle action" — that is, by negating
// two short lists. On the author's own project it barely fired, because almost
// everything there was `setOn*` (event-shaped). On somebody else's code the
// same definition covered EVERYTHING ELSE: `charAt`/`length`, `get`/`size`,
// every pair of getters. On netty/common it removed nearly the whole report.
//
// Now the signal says exactly what its name promises: both sides have the shape
// of a configuration method name. `setMinHeight`, `initModality`,
// `putHeader`, `withTimeout` — yes. `charAt`, `size`, `error` — no.
// `setOnError` is still NOT a setter: it attaches an event handler.
//
// Signal 3 subsumes signal 1 (every setter is a configuration call). Signal 1
// is kept separately because it lets us measure its own contribution.
/** @param {string} s */
const isConfigCall = s => /^(set|init|put|with)[A-Z]/.test(methodName(s)) &&
  !/^setOn[A-Z]/.test(methodName(s));
/** @param {JavaRule} r */
const s3 = r => isConfigCall(r.A) && isConfigCall(r.B);
// signal 2 works on the FINDING: the receiver was created in this very unit
/** @param {JavaUnit} u */
const s2 = u => u.freshlyCreated === true;

/**
 * @param {JavaRule} r
 * @param {JavaUnit | undefined} u
 */
function sieved(r, u) {
  if (FILTER.has('1') && s1(r)) return 'setter next to setter';
  if (FILTER.has('3') && s3(r)) return 'both set state';
  if (FILTER.has('2') && u && s2(u)) return 'receiver created in this unit';
  return null;
}

let sievedCount = 0;

/** @param {string} f */
const rel = f => path.relative(ROOT, f).replace(/\\/g, '/');

// ---- run snapshot ----
const { prepare, diffHeader, resultExit } = await import('./snapshot.mjs');
/** @type {import('./types.mjs').Finding[]} */
const snapFindings = [];
// THE SNAPSHOT HOLDS EVERYTHING; --top limits THE PRINTOUT ONLY.
// The snapshot used to be truncated by the same threshold as the report, so the
// contents of the file — and therefore the diff between runs and the ranking —
// depended on a display flag. Two runs with a different --top reported
// different "new deviations" over untouched code.
for (const r of rules) {
  // Sites that CONFORM to the pattern — needed to compare the age of the
  // deviation against the age of the rest. Without them the age signal has no
  // reference point.
  /** @type {Array<{ file: string, line: number | undefined }>} */
  const pattern = [];
  for (const u of all) {
    if (!u.items.has(r.A) || !u.items.has(r.B)) continue;
    pattern.push({ file: rel(u.file), line: (u.items.get(r.B) || [])[0] });
    if (pattern.length >= 5) break;
  }
  for (const u of all) {
    if (!u.items.has(r.A) || u.items.has(r.B)) continue;
    if (sieved(r, u)) continue;
    snapFindings.push({
      rule: r.A + '->' + r.B,
      file: rel(u.file),
      anchor: u.unitKind + '|' + u.recv,
      line: (u.items.get(r.A) || [])[0],
      label: r.A + ' -> ' + r.B + '   (recv=' + u.recv + ', ' + u.unitKind + ')',
      meta: {
        sup: r.sup, supA: r.supA, conf: +r.conf.toFixed(2), viol: r.viol,
        unit: u.unitKind + '@' + u.unitLine,
        stab: r.stab, stabDesc: r.stabDesc,
        pattern,
      },
    });
  }
}
const w = prepare(argv, {
  detector: 'java', root: ROOT, args: argv.slice(1), cfg,
  counts: { sources: parsed, scope: SCOPE, parseErrors: parseErrors.length, units: all.length, rules: rules.length },
  findings: snapFindings,
});
const visible = new Set(w.toShow.map(f => f.rule + '|' + f.file + '|' + f.line));

// FOUR STATES, ONE LINE, BECAUSE A BUILD READS ONE NUMBER.
const summary = summaryOf({
  actionable: snapFindings.length,
  parseErrors: parseErrors.length,
  unreadable: unreadCount(),
  // explained and notApplicable are zero because this detector has no
  // such category: a rule block is either reported or was never a candidate.
});
console.log('');
console.log(t('summaryLine', summary.actionable, summary.explained,
  summary.notApplicable, summary.unreachable));
if (summary.unreachable > 0 && summary.actionable === 0) console.log(t('summaryUnread'));
resultExit(exitCodeFor(summary, {
  newActionable: w.newCount,
  failOnState: argv.includes('--fail-on-state'),
}));

// ---- report ----
console.log(t('javaTitle'));
console.log(t('root') + ROOT);
console.log(t('javaStats', parsed, parseErrors.length, all.length, supA.size, frequent.size));
if (parseErrors.length) console.log(t('javaParseErrors', parseErrors.slice(0, 5).map(rel).join(', ')));
if (FILTER.size) console.log(t('javaSieve', [...FILTER].join(',')));
const { notEnoughData } = await import('./population.mjs');
diffHeader(w);
if ([...supA.keys()].some(k => k.startsWith('?#'))) console.log(t('legendUnknownType'));
console.log(t('javaRules', SCOPE, MINSUP, MINCONF, MAXVIOL, rules.length));
if (droppedAccessorRules > 0) console.log(t('javaAccessorsDropped', droppedAccessorRules));
console.log('');

// No population: one judgement shared by all detectors (src/population.mjs).
const missing = notEnoughData(frequent.size, MINSUP);
if (missing) { console.log(missing); }

// PRINT THE HEADER ONLY ONCE WE KNOW SOMETHING WILL FOLLOW IT.
// The rule header used to go out immediately, with the sites printed under it —
// so when every site had been sieved away or dropped by the diff, a bare header
// was left on screen. On a stranger's repository that produced ten empty
// sections in a row, which reads as a broken tool rather than as "no results".
// A rule with no sites also no longer consumes a TOP slot; otherwise an empty
// rule pushed a rule that does have content off the list.
let shown = 0;
for (const r of rules) {
  if (shown >= TOP) break;

  /** @type {JavaUnit[]} */
  const violations = [];
  for (const u of all) {
    if (!u.items.has(r.A) || u.items.has(r.B)) continue;
    if (sieved(r, u)) { sievedCount++; continue; }
    if (!visible.has((r.A + '->' + r.B) + '|' + rel(u.file) + '|' + (u.items.get(r.A) || [])[0])) continue;
    violations.push(u);
  }
  if (violations.length === 0) continue;

  // THE PLACES THAT HOLD THE PATTERN. Until this was added, a java finding was a
  // rule header and a list of sites, and the reader had to take "45 of 49" on
  // faith — the evidence the rule rests on was never shown. Every other detector
  // has said WHAT IS INCONSISTENT, HOW IT IS DONE ELSEWHERE and offered a
  // ready-made fix from the start; java, which produces almost every finding on
  // a real project, had none of the three. It stayed invisible because these
  // findings were only ever read through `rank` and the known-answer suite.
  /** @type {JavaUnit[]} */
  const conforming = [];
  for (const u of all) {
    if (!u.items.has(r.A) || !u.items.has(r.B)) continue;
    conforming.push(u);
    if (conforming.length >= 2) break;
  }

  shown++;
  console.log(t('javaRuleHead', shown, r.A, r.B, r.sup, r.supA, (r.conf * 100).toFixed(0), r.viol) +
    (r.stab === null ? '' : t('javaStab', r.stab, r.stabDesc)));
  console.log('');

  console.log(t('secInconsistent'));
  console.log(t('javaWhatBody', methodName(r.B), r.sup, r.supA, methodName(r.A), r.viol));
  for (const u of violations) {
    console.log('     ' + rel(u.file) + ':' + (u.items.get(r.A) || [])[0] + '  recv=' + u.recv +
      '  in ' + u.unitKind + '@' + u.unitLine);
    console.log(t('javaCallsHere', [...u.items.keys()].join(', ')));
  }

  if (conforming.length) {
    console.log('');
    console.log(t('secElsewhere'));
    for (const u of conforming) {
      console.log('     ' + rel(u.file) + ':' + (u.items.get(r.B) || [])[0] + '  recv=' + u.recv +
        '  in ' + u.unitKind + '@' + u.unitLine);
      console.log(t('javaCallsBoth', methodName(r.A), methodName(r.B)));
    }
  }

  // The fix is a call, not a patch. The rule knows WHICH call is missing and on
  // what; it does not know the arguments, and says so. Same reason nothing here
  // is ever written to a file.
  console.log('');
  console.log(t('secFix'));
  const first = violations[0];
  if (!first) continue;
  console.log(t('javaFixWhere', rel(first.file), (first.items.get(r.A) || [])[0],
    first.unitKind + '@' + first.unitLine));
  console.log('     + ' + first.recv + '.' + methodName(r.B) + '(...);');
  console.log(t('javaFixNote', r.sup));
  console.log('');
}

// WHAT IS ON SCREEN IS NOT THE WHOLE LIST. Ten rule blocks used to be printed
// next to a line saying 518 rules had been mined, with nothing connecting the
// two and no hint that `rank` is where the full, ordered list lives.
// ONLY WHEN THE CAP IS WHAT CUT THE LIST. `shown < rules.length` is also true on
// a second run where the diff hid everything unchanged — saying "shown 0 of 518"
// there would blame the cap for something the diff did, and the diff line above
// has already explained it.
if (shown >= TOP && rules.length > shown) {
  console.log(t('javaMoreRules', shown, rules.length, flag('json', null) || '<snapshot.json>'));
  console.log('');
}

// One sentence if any source was not valid UTF-8. Printed last, so it is the
// line left on screen rather than something scrolled past.
reportReadIssues(rel);
