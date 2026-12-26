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
import { readSource, reportReadIssues, unreadCount } from './input.mjs';
import { summaryOf, exitCodeFor } from './summary.mjs';
import { Parser, Language } from 'web-tree-sitter';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const argv = process.argv.slice(2);
const ROOT = argv[0];
const flag = makeFlag(argv);
const TOP = +flag('top', 20);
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
const cfg = loadConfig(argv, ROOT);

await Parser.init();
const TS = await Language.load(require.resolve('tree-sitter-typescript/tree-sitter-typescript.wasm'));
const parser = new Parser();
parser.setLanguage(TS);

// ---- wbudowane: przeglądarka, język, Deno (funkcje brzegowe) ----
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
function collect(dir, acc = { html: [], script: [] }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (cfg.isExcluded(p)) continue;
    if (e.isDirectory()) { collect(p, acc); continue; }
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
function blankOutHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '));
}

// Attribute lookup starts at the beginning of the tag, whitespace, a closing
// quote, or `/`, so `data-type` is not read as `type` and a following
// attribute is still found when the separator is omitted. Quoted and
// unquoted values both count.
function htmlAttr(attrs, name) {
  const re = new RegExp(
    '(?:^|[\\s"\'/])' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))',
    'i',
  );
  const m = attrs.match(re);
  if (!m) return null;
  return m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
}

// Browsers still execute the legacy JavaScript MIME types, including
// application/x-javascript and text/javascript1.5. JSON, import maps and
// templates are not in that set.
function isJavaScriptType(type) {
  if (!type || type === 'module') return true;
  return /^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:1\.[0-5])?$/.test(type)
    || type === 'text/jscript'
    || type === 'text/livescript';
}

function scriptsFromHtml(raw) {
  const src = blankOutHtmlComments(raw);
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const attrs = m[1] || '';
    const typeAttr = htmlAttr(attrs, 'type');
    const type = typeAttr ? typeAttr.toLowerCase().split(';')[0].trim() : '';
    const isJs = isJavaScriptType(type);
    const srcAttr = htmlAttr(attrs, 'src');
    if (srcAttr) {
      if (isJs) out.push({ external: srcAttr });
      continue;
    }
    if (!isJs) continue;
    const content = m[2];
    const przed = src.slice(0, m.index + m[0].indexOf(content));
    out.push({ content, lineOffset: przed.split('\n').length - 1 });
  }
  return out;
}

// ---- definitions i wywołania z drzewa ----
function analyse(tree, src) {
  const definitions = new Set();
  const calls = [];   // {name, line}
  const globals = new Set();   // window.X = ...

  const walk = (n) => {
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
        if (n.child(0)?.type === 'identifier') definitions.add(n.child(0).text);
        break;
      case 'shorthand_property_identifier_pattern':
        definitions.add(n.text);
        break;
      case 'pair_pattern': {
        const v = n.childForFieldName('value');
        if (v && v.type === 'identifier') definitions.add(v.text);
        if (v?.type === 'assignment_pattern' && v.childForFieldName('left')?.type === 'identifier')
          definitions.add(v.childForFieldName('left').text);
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
    for (let i = 0; i < n.childCount; i++) walk(n.child(i));
  };
  walk(tree.rootNode);
  return { definitions, calls, globals };
}

// ---- przebieg ----
const sources = collect(ROOT);
{
  const { noSourcesIn } = await import('./population.mjs');
  const missing = noSourcesIn(sources.html.length + sources.script.length, '.html/.js/.ts', ROOT);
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
const rel = f => path.relative(ROOT, f).replace(/\\/g, '/');

// A local src is resolved against the page first, so `../app.js` still finds
// the file the scan already read. Suffix matching stays as the fallback for
// the paths that already worked that way. A remote URL matches nothing here.
function namesForExternal(htmlFile, src) {
  const clean = src.split('?')[0].split('#')[0];
  if (clean && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) && !clean.startsWith('//')) {
    const resolved = path.resolve(path.dirname(htmlFile), clean);
    const key = rel(resolved);
    if (globalsFromFile.has(key)) return globalsFromFile.get(key);
    for (const [pathArg, names] of globalsFromFile)
      if (path.resolve(ROOT, pathArg) === resolved) return names;
  }
  const cel = clean.replace(/^\.?\//, '');
  const merged = new Set();
  let matched = false;
  for (const [pathArg, names] of globalsFromFile) {
    if (pathArg !== cel && !pathArg.endsWith('/' + cel)) continue;
    matched = true;
    for (const n of names) merged.add(n);
  }
  return matched ? merged : null;
}

// globals exposed by script files (window.X = ..., top-level functions)
const globalsFromFile = new Map();   // pathArg relPath -> Set(nazw)
for (const f of sources.script) {
  const src = readSource(f);
  const a = analyse(parser.parse(src), src);
  globalsFromFile.set(rel(f), new Set([...a.definitions]));
}

const findings = [];
const notJudged = [];
let pagesScanned = 0, inlineBlocks = 0;

for (const f of sources.html) {
  const src = readSource(f);
  const blocks = scriptsFromHtml(src);
  const inline = blocks.filter(b => b.content !== undefined);
  if (inline.length === 0) continue;
  pagesScanned++;
  inlineBlocks += inline.length;

  // names this page knows from the outside
  const known = new Set(BUILTINS);
  const unread = [];
  for (const b of blocks) {
    if (!b.external) continue;
    const names = namesForExternal(f, b.external);
    if (names) for (const n of names) known.add(n);
    else unread.push(b.external);
  }

  // own definitions from ALL inline scripts on this page
  const own = new Set();
  const allCalls = [];
  for (const b of inline) {
    const a = analyse(parser.parse(b.content), b.content);
    for (const d of a.definitions) own.add(d);
    for (const w of a.calls)
      allCalls.push({ ...w, line: w.line + b.lineOffset });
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

// ---- raport ----
// the ones called ONCE first — a single call to an orphaned name is the typical
// trace of an unfinished removal
// slad po niedokonczonym usunieciu funkcji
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
    label: z.name + ' — wolane ' + z.callCount + 'x, nigdzie niezdefiniowane',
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
  console.log('## [' + (i + 1) + '] ' + f.anchor + '  —  ' + f.file + ':' + f.line);
  console.log('');
  console.log(t('secInconsistent'));
  console.log(t('jsBody1', f.meta.callCount));
  console.log(t('jsBody2'));
  console.log(t('jsBody3'));
  console.log(t('jsBody4', f.meta.sup));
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
