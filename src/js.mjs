// odd-one-out / js detector — JavaScript and TypeScript with one grammar.
//
// GRAMMAR. We use `tree-sitter-typescript` for BOTH languages. TypeScript is a
// superset of JavaScript, so one grammar is enough — verified on this material:
// 40 .js files and 10 .ts files, zero parse errors. A separate JS grammar would
// be a second thing to maintain for no gain.
//
// INLINE SCRIPTS. Pages keep JavaScript in <script> inside HTML. We cut them
// out with a regular expression (the one place where a regex is appropriate —
// <script> boundaries are simple), remembering the line offset so the numbers
// in the report point at the line in the HTML, not in the excerpt.
//
// THE "ORPHAN" RULE: a name called like a function that the page does not know.
// A page knows three kinds of names: its own definitions in its inline scripts,
// globals from the <script src="..."> files it loads, and browser/language
// built-ins. This is NOT a rule off a best-practice list — the result depends on
// which files a given page loads, so it cannot be stated without knowing the
// project.
import fs from 'node:fs';
import path from 'node:path';
import { t, language } from './lang.mjs';
import { makeFlag } from './args.mjs';
import { readSource, reportReadIssues, unreadCount, markUnread } from './input.mjs';
import { JS_TEST_EXCLUDE } from './config.mjs';
import { compareRel, isJsTestPath, normalizeRel } from './paths.mjs';
import { summaryOf, exitCodeFor } from './summary.mjs';
import { Parser, Language } from 'web-tree-sitter';
import { createRequire } from 'node:module';
import { halt, installFatalHandler, wantsMachineStdout } from './fatal.mjs';

installFatalHandler();

const require = createRequire(import.meta.url);
const argv = process.argv.slice(2);
const rootArg = argv[0];
if (!rootArg) halt(2);
const ROOT = rootArg;
const flag = makeFlag(argv);
const TOP = Number(flag('top', 20) ?? 20);
// Printed label follows the message language. `sierota` remains accepted so
// older command lines and the Polish default keep working. The snapshot stores
// the canonical id `orphan`, independent of --lang, so a fingerprint does not
// change when only the labels change.
const RULE_DEFAULT = language === 'pl' ? 'sierota' : 'orphan';
const RULE = String(flag('rule', RULE_DEFAULT));
// --rule only reprints the header. Finding identity stays `orphan`, the same
// way it stayed `sierota` before the English label existed.
const RULE_ID = 'orphan';

const { loadConfig } = await import('./config.mjs');
const cfg = loadConfig(argv, ROOT, { extraDefaults: JS_TEST_EXCLUDE });

// Pathological sources used to overflow the call stack while walking the AST.
// Files past either cap are skipped and counted as unread — never a crash.
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_AST_NODES = 500000;
const includeTests = argv.includes('--include-tests');

await Parser.init();
const TS = await Language.load(require.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'));
const parser = new Parser();
parser.setLanguage(TS);

// ---- built-ins: browser, language, Deno (edge functions) ----
const BUILTINS = new Set(`
alert atob btoa clearInterval clearTimeout confirm decodeURI decodeURIComponent
encodeURI encodeURIComponent escape eval fetch isFinite isNaN parseFloat parseInt
prompt queueMicrotask requestAnimationFrame cancelAnimationFrame setInterval
setTimeout structuredClone unescape reportError
Array ArrayBuffer Blob Boolean Date Error EvalError File FileReader Float32Array
Function Headers Image Infinity Int32Array Intl JSON Map Math NaN Number Object
Promise Proxy Range RangeError Reflect RegExp Request Response Set String Symbol
SyntaxError TextDecoder TextEncoder TypeError URL URLSearchParams Uint8Array
WeakMap WeakSet WebSocket Worker XMLHttpRequest AbortController FormData
console document window navigator location history screen localStorage
sessionStorage performance crypto globalThis undefined null true false
Deno Object.keys require module exports process Buffer
`.trim().split(/\s+/));

// ---- collecting files ----
/**
 * @param {string} dir
 * @param {{ html: string[], script: string[] }} [acc]
 * @returns {{ html: string[], script: string[] }}
 */
function collect(dir, acc = { html: [], script: [] }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isSymbolicLink()) continue;
    const p = path.join(dir, e.name);
    const relPath = normalizeRel(path.relative(ROOT, p) || e.name);
    if (cfg.isExcluded(relPath)) continue;
    if (!includeTests && cfg.excludeDefaults !== false && isJsTestPath(relPath)) continue;
    if (e.isDirectory()) { collect(p, acc); continue; }
    if (!e.isFile()) continue;
    if (/\.html?$/i.test(e.name)) acc.html.push(p);
    else if (/\.(js|mjs|cjs|ts|mts)$/i.test(e.name)) acc.script.push(p);
  }
  return acc;
}

// ---- extracting <script> from HTML ----
// HTML COMMENTS must be blanked out BEFORE looking for <script>. Without that,
// the word "<script>" written inside a comment — which is how pages get
// documented — is taken as an opening tag and paired with a closing tag a
// hundred lines later, so CSS and prose reach the parser as JavaScript.
// Measured: that produced 4 of 5 findings (`rgba`, `wspolnego`) on one page.
//
// We blank the comment body with spaces, KEEPING the newlines — otherwise the
// line numbers in the report drift.
/** @param {string} src */
function blankOutHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
}

// Attribute lookup starts at the beginning of the tag, whitespace, a closing
// quote, or `/`, so `data-type` is not read as `type` and a following
// attribute is still found when the separator is omitted. Quoted and
// unquoted values both count.
/**
 * @param {string} attrs
 * @param {string} name
 * @returns {string | null}
 */
function htmlAttr(attrs, name) {
  const re = new RegExp(
    '(?:^|[\\s"\'/])' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))',
    'i',
  );
  const m = attrs.match(re);
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : (m[3] ?? null);
}

// Browsers still execute the legacy JavaScript MIME types, including
// application/x-javascript and text/javascript1.5. JSON, import maps and
// templates are not in that set.
/** @param {string | null} type */
function isJavaScriptType(type) {
  if (!type || type === 'module') return true;
  return /^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:1\.[0-5])?$/.test(type)
    || type === 'text/jscript'
    || type === 'text/livescript';
}

/**
 * @typedef {object} HtmlScript
 * @property {string} [external]
 * @property {string} [content]
 * @property {number} [lineOffset]
 */

/**
 * @param {string} raw
 * @returns {HtmlScript[]}
 */
function scriptsFromHtml(raw) {
  const src = blankOutHtmlComments(raw);
  /** @type {HtmlScript[]} */
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const attrs = m[1] || '';
    const typeAttr = htmlAttr(attrs, 'type');
    const type = typeAttr ? (typeAttr.toLowerCase().split(';')[0] ?? '').trim() : '';
    const isJs = isJavaScriptType(type);
    const srcAttr = htmlAttr(attrs, 'src');
    if (srcAttr) {
      if (isJs) out.push({ external: srcAttr });
      continue;
    }
    if (!isJs) continue;
    const content = m[2] ?? '';
    const before = src.slice(0, m.index + m[0].indexOf(content));
    out.push({ content, lineOffset: before.split(/\r?\n/).length - 1 });
  }
  return out;
}

/**
 * @param {string} file
 * @returns {string | null}
 */
function readCapped(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE_BYTES) {
      markUnread(file, 'file too large');
      return null;
    }
  } catch {
    // Fall through to readSource, which records permission errors.
  }
  return readSource(file);
}

/**
 * Iterative node count. Recursion here would reintroduce the overflow the
 * walk below is written to avoid.
 * @param {import('web-tree-sitter').Node} root
 * @param {number} maxNodes
 * @returns {boolean}
 */
function astOverNodeLimit(root, maxNodes) {
  /** @type {import('web-tree-sitter').Node[]} */
  const stack = [root];
  let seen = 0;
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) break;
    seen++;
    if (seen > maxNodes) return true;
    for (let i = node.childCount - 1; i >= 0; i--) {
      const child = node.child(i);
      if (child) stack.push(child);
    }
  }
  return false;
}

// ---- definitions and calls from the tree ----
/**
 * @param {import('web-tree-sitter').Tree | null} tree
 * @param {string} src
 */
function analyse(tree, src) {
  /** @type {Set<string>} */
  const definitions = new Set();
  /** @type {Array<{ name: string, line: number }>} */
  const calls = [];   // {name, line}
  /** @type {Set<string>} */
  const globals = new Set();   // window.X = ...

  /**
   * @param {import('web-tree-sitter').Node} n
   */
  const visit = (n) => {
    switch (n.type) {
      case 'function_declaration':
      case 'generator_function_declaration':
      case 'class_declaration': {
        const nm = n.childForFieldName('name');
        if (nm) definitions.add(nm.text);
        break;
      }
      case 'variable_declarator': {
        const nm = n.childForFieldName('name');
        if (nm && nm.type === 'identifier') definitions.add(nm.text);
        break;
      }
      case 'required_parameter':
      case 'optional_parameter': {
        const nm = n.childForFieldName('pattern');
        if (nm && nm.type === 'identifier') definitions.add(nm.text);
        break;
      }
      case 'identifier':
        if (n.parent && n.parent.type === 'formal_parameters') definitions.add(n.text);
        break;
      case 'import_specifier':
      case 'namespace_import': {
        const nm = n.childForFieldName('name') || n.child(n.childCount - 1);
        if (nm) definitions.add(nm.text);
        break;
      }
      case 'import_clause':
        {
          const first = n.child(0);
          if (first?.type === 'identifier') definitions.add(first.text);
        }
        break;
      case 'shorthand_property_identifier_pattern':
        definitions.add(n.text);
        break;
      case 'pair_pattern': {
        const v = n.childForFieldName('value');
        if (v && v.type === 'identifier') definitions.add(v.text);
        if (v?.type === 'assignment_pattern' && v.childForFieldName('left')?.type === 'identifier') {
          const left = v.childForFieldName('left');
          if (left) definitions.add(left.text);
        }
        break;
      }
      case 'assignment_expression': {
        const l = n.childForFieldName('left');
        if (l && l.type === 'member_expression') {
          const o = l.childForFieldName('object');
          const pr = l.childForFieldName('property');
          if (o && pr && (o.text === 'window' || o.text === 'globalThis')) {
            definitions.add(pr.text); globals.add(pr.text);
          }
        } else if (l && l.type === 'identifier') {
          definitions.add(l.text);
        }
        break;
      }
      case 'call_expression': {
        const f = n.childForFieldName('function');
        if (f && f.type === 'identifier')
          calls.push({ name: f.text, line: f.startPosition.row + 1 });
        break;
      }
      default: break;
    }
  };

  // Explicit stack, not recursion: a 16,000-operand `&&` chain and tens of
  // thousands of nested `for` loops both overflowed the call stack here.
  if (tree) {
    /** @type {import('web-tree-sitter').Node[]} */
    const stack = [tree.rootNode];
    while (stack.length > 0) {
      const n = stack.pop();
      if (!n) break;
      visit(n);
      for (let i = n.childCount - 1; i >= 0; i--) {
        const child = n.child(i);
        if (child) stack.push(child);
      }
    }
  }
  return { definitions, calls, globals };
}

/**
 * @param {string} src
 * @param {string} file
 * @returns {{ definitions: Set<string>, calls: Array<{ name: string, line: number }>, globals: Set<string> } | null}
 */
function analyseSource(src, file) {
  const tree = parser.parse(src);
  if (tree && astOverNodeLimit(tree.rootNode, MAX_AST_NODES)) {
    markUnread(file, 'AST limit');
    return null;
  }
  return analyse(tree, src);
}

// ---- run ----
const sources = collect(ROOT);
sources.html.sort(compareRel);
sources.script.sort(compareRel);
{
  const { noSourcesIn } = await import('./population.mjs');
  const missing = noSourcesIn(sources.html.length + sources.script.length, '.html/.js/.ts', ROOT);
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
/** @param {string} f */
const rel = f => normalizeRel(path.relative(ROOT, f));

// A local src is resolved against the page first, so `../app.js` still finds
// the file the scan already read. Suffix matching stays as the fallback for
// the paths that already worked that way. A remote URL matches nothing here.
/**
 * @param {string} htmlFile
 * @param {string} src
 * @returns {Set<string> | null}
 */
function namesForExternal(htmlFile, src) {
  const rootDir = ROOT;
  if (!rootDir) return null;
  const clean = (src.split('?')[0] ?? '').split('#')[0] ?? '';
  if (clean && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) && !clean.startsWith('//')) {
    const resolved = path.resolve(path.dirname(htmlFile), clean);
    const key = rel(resolved);
    const cached = globalsFromFile.get(key);
    if (cached) return cached;
    for (const [pathArg, names] of globalsFromFile)
      if (path.resolve(rootDir, pathArg) === resolved) return names;
  }
  const suffix = clean.replace(/^\.?\//, '');
  const merged = new Set();
  let matched = false;
  for (const [pathArg, names] of globalsFromFile) {
    if (pathArg !== suffix && !pathArg.endsWith('/' + suffix)) continue;
    matched = true;
    for (const n of names) merged.add(n);
  }
  return matched ? merged : null;
}

// globals exposed by script files (window.X = ..., top-level functions)
/** @type {Map<string, Set<string>>} */
const globalsFromFile = new Map();   // pathArg relPath -> Set(names)
for (const f of sources.script) {
  const src = readCapped(f);
  if (src === null) continue;
  const a = analyseSource(src, f);
  if (!a) continue;
  globalsFromFile.set(rel(f), new Set([...a.definitions]));
}

/** @type {Array<{ file: string, line: number, name: string, callCount: number, definitionsOnPage: number }>} */
const findings = [];
/** @type {Array<{ file: string, line: number, name: string, unread: string[] }>} */
const notJudged = [];
let pagesScanned = 0, inlineBlocks = 0;

for (const f of sources.html) {
  const src = readCapped(f);
  if (src === null) continue;
  const blocks = scriptsFromHtml(src);
  const inline = blocks.filter(b => b.content !== undefined);
  if (inline.length === 0) continue;
  pagesScanned++;
  inlineBlocks += inline.length;

  // names this page knows from the outside
  const known = new Set(BUILTINS);
  /** @type {string[]} */
  const unread = [];
  for (const b of blocks) {
    if (!b.external) continue;
    const names = namesForExternal(f, b.external);
    if (names) for (const n of names) known.add(n);
    else unread.push(b.external);
  }

  // own definitions from ALL inline scripts on this page
  const own = new Set();
  /** @type {Array<{ name: string, line: number }>} */
  const allCalls = [];
  for (const b of inline) {
    const a = analyseSource(b.content ?? '', f);
    if (!a) {
      // A skipped block may hold the only definition of a name. Judging the
      // remaining calls would invent orphans, so the page stays unread.
      unread.push('(inline script)');
      continue;
    }
    for (const d of a.definitions) own.add(d);
    for (const w of a.calls)
      allCalls.push({ ...w, line: w.line + (b.lineOffset ?? 0) });
  }

  const seen = new Set();
  for (const w of allCalls) {
    if (own.has(w.name) || known.has(w.name)) continue;
    const key = w.name + '@' + w.line;
    if (seen.has(key)) continue;
    seen.add(key);
    if (unread.length > 0) {
      notJudged.push({ file: rel(f), line: w.line, name: w.name, unread });
      continue;
    }
    const count = allCalls.filter(x => x.name === w.name).length;
    findings.push({
      file: rel(f), line: w.line, name: w.name, callCount: count,
      definitionsOnPage: own.size,
    });
  }
}

// ---- report ----
// the ones called ONCE first — a single call to an orphaned name is the typical
// trace of an unfinished removal
findings.sort((a, b) => a.callCount - b.callCount || a.file.localeCompare(b.file));

const { prepare, diffHeader, resultExit } = await import('./snapshot.mjs');
const w = prepare(argv, {
  detector: 'js', root: ROOT, args: argv.slice(1), cfg,
  counts: { pages: pagesScanned, inlineBlocks, scriptFiles: sources.script.length, orphans: findings.length },
  findings: findings.map(z => ({
    rule: RULE_ID,
    file: z.file,
    anchor: z.name,
    line: z.line,
    label: z.name + ' — called ' + z.callCount + 'x, defined nowhere',
    meta: { sup: z.definitionsOnPage, odd: z.callCount, conf: 1, callCount: z.callCount },
  })),
});

console.log(t('jsTitle'));
console.log(t('root') + ROOT);
console.log(t('jsStats', pagesScanned, inlineBlocks, sources.script.length));
console.log(t('jsRule', RULE, cfg.describe()));
console.log(t('jsOrphans', w.snap.findings.length, w.diff && !w.showAll ? t('onlyNewShown') : ''));
diffHeader(w);
console.log('');

w.toShow.slice(0, TOP).forEach((f, i) => {
  const meta = f.meta || {};
  console.log('## [' + (i + 1) + '] ' + f.anchor + '  —  ' + f.file + ':' + f.line);
  console.log('');
  console.log(t('secInconsistent'));
  console.log(t('jsBody1', meta.callCount));
  console.log(t('jsBody2'));
  console.log(t('jsBody3'));
  console.log(t('jsBody4', meta.sup));
  console.log('');
  console.log(t('secFix'));
  console.log(t('jsFix'));
  console.log(t('jsFix2', f.file, f.line));
  console.log(t('muteHint'));
  console.log('');
});

if (notJudged.length > 0 && (!w.diff || w.showAll)) {
  console.log(t('jsNotJudged', notJudged.length));
  notJudged.slice(0, TOP).forEach(z => {
    console.log('  ' + z.name + '  —  ' + z.file + ':' + z.line);
  });
  if (notJudged.length > TOP) console.log(t('jsNotJudgedMore', notJudged.length - TOP));
  console.log('');
}

// FOUR STATES, ONE LINE, BECAUSE A BUILD READS ONE NUMBER.
const summary = summaryOf({
  actionable: findings.length,
  notApplicable: notJudged.length,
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

// One sentence if any source was not valid UTF-8. Printed last, so it is the
// line left on screen rather than something scrolled past.
reportReadIssues(rel);
