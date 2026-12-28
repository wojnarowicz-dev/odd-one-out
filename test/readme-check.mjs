// odd-one-out — does the README tell the truth?
//
// WHY. The README carries numbers, commands and switches, all typed by hand and
// none of them wired to anything. Somebody clones the repository, pastes a
// command from the documentation, and gets whatever the code happens to do now.
// A promise without cover is exactly the class of defect this tool hunts for,
// and there is no reason its own documentation should be exempt.
//
// THE RULE: DO NOT COMPARE TEXT WITH TEXT. Every claim that can be executed is
// executed, and the README is compared against the RESULT. A gate that only
// reads the README checks itself.
//
// Claims that cannot be executed here — accuracy measured on the author's
// private repositories, mutation scores that cost two hours, PR-Miner's 18.1%
// from a 2005 paper — are listed separately as UNVERIFIABLE, with the reason and
// with what would make them verifiable. They are never silently skipped:
// "not checked" and "checked, fine" must not look alike.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const EN = path.join(ROOT, 'README.md');
const PL = path.join(ROOT, 'README.pl.md');
const REF_EN = path.join(ROOT, 'docs', 'reference.md');
const REF_PL = path.join(ROOT, 'docs', 'reference.pl.md');
const PAGES = [
  ['EN', EN],
  ['PL', PL],
  ['REF-EN', REF_EN],
  ['REF-PL', REF_PL],
];
const CONFIG = 'test/fixtures/golden.config.json';

const INDENT = String.fromCharCode(10) + '           ';
const results = [];
const ok = (group, what, detail = '') => results.push({ state: 'OK', group, what, detail });
const fail = (group, what, detail) => results.push({ state: 'FAIL', group, what, detail });
const unverifiable = (group, what, reason) => results.push({ state: 'N/A', group, what, detail: reason });

const read = p => fs.readFileSync(p, 'utf8');
const run = (args, opts = {}) => {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9, ...opts,
  });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
};

// ---------------------------------------------------------------- helpers
function codeBlocks(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let w = false, buf = null;
  for (const l of lines) {
    if (/^\s*```/.test(l)) {
      if (!w) { w = true; buf = []; } else { w = false; blocks.push(buf); }
      continue;
    }
    if (w) buf.push(l);
  }
  return blocks;
}

function tables(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let cur = null, inCode = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) { inCode = !inCode; continue; }
    if (inCode) continue;
    if (/^\s*\|/.test(l)) (cur = cur || []).push(l);
    else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

// Cells minus parenthesised asides: "(the list ends at seven)" and
// "(lista krotsza niz 10)" say the same thing with different numbers in them,
// and that is prose, not a claim.
const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|')
  .map(c => c.replace(/\([^)]*\)/g, '').trim());
const numbersIn = (s) => (s.match(/\d+(?:[.,]\d+)?/g) || []).map(x => x.replace(',', '.'));

// ---------------------------------------------------------------- 1. commands
// Which subcommands and switches actually exist, read out of the running tool
// rather than out of the source: the help screen is what a person is offered.
const helpText = run(['--help']).out;
// A COMMAND EXISTS IF RUNNING IT DOES NOT SAY "unknown command". Reading the
// help screen with a regular expression was the first version and it was wrong:
// the pattern wanted "<" after the name, `pom` has "--pom" there, and the gate
// reported a working command as missing. Asking the dispatcher is simpler and
// is what this gate is supposed to do in the first place.
const commandCache = new Map();
function commandExists(sub) {
  if (!commandCache.has(sub))
    commandCache.set(sub, !/Unknown command|Nieznane polecenie/i.test(run([sub]).out));
  return commandCache.get(sub);
}
const knownFlags = new Set([...helpText.matchAll(/--([a-z][a-z-]*)/g)].map(m => m[1]));
// switches documented in prose rather than in the options line
for (const f of ['json', 'all', 'lang', 'config', 'update', 'accessors', 'wrapper',
  'types', 'aliases', 'stability', 'age', 'subsets', 'filter', 'only', 'scope',
  'minsup', 'minconf', 'maxviol', 'minvia', 'maxodd', 'minconv', 'top', 'pom', 'tree', 'format', 'sarif', 'mcp',
  'version', 'quiet'])
  knownFlags.add(f);

const TOOL = /^(?:npx\s+odd-one-out|node\s+bin\/odd-one-out\.mjs|odd-one-out)\b/;
const commands = new Map();          // command -> [files]
for (const [file, page] of PAGES) {
  const text = read(page);
  for (const block of codeBlocks(text)) {
    for (const l of block) {
      const s = l.trim();
      if (!s || s.startsWith('#') || s.startsWith('//') || s.startsWith('+') || s.startsWith('-')) continue;
      if (!/^(npx|node|odd-one-out|npm|git|gh|mvn|winget|claude)\b/.test(s)) continue;
      if (!commands.has(s)) commands.set(s, []);
      commands.get(s).push(file);
    }
  }
}

// --------------------------------------------- 1a. does the reader even have this
//
// THIS GATE MEASURES IN THE CLONE. Every command above is run, or looked up,
// HERE — in a repository where `test/fixtures/` exists and `src/` is the source
// of this tool. The person who installs from npm has none of that: the package
// carries bin, src, skills and the two pages, and nothing else. An example
// pointing at a path that lives here and does not ship would pass this file for
// ever and fail for every reader, and there is no input at which the sections
// above would say otherwise.
//
// A READER'S PATH IS NOT THIS PACKAGE'S PATH. `./src/main/java` names a
// directory in SOMEBODY ELSE'S project and is absent here; `test/fixtures/java`
// is present here and does not travel. Only the second is a broken promise, and
// one question separates them: does this path exist in this repository?
//
// RUNTIME ARTEFACTS ARE EXCLUDED. `.odd-one-out/` is the directory the tool
// WRITES — `odd-one-out java ... --json .odd-one-out/java.json` creates the file
// the next line reads. It exists here because the tool has been run here, not
// because the package was supposed to bring it.
//
// Measured before the gate was written: of the paths named in both pages, the
// only ones that exist in the repository are under `.odd-one-out/`. So this
// layer goes in as a guard for the future, not as a fix — the red below had to
// be provoked deliberately, with an example pointing at `test/fixtures/java`.
{
  // One command string, no argument array: npm is a .cmd on Windows and needs
  // the shell, and node deprecates passing ARGUMENTS through one. Written this
  // way the warning does not print over the report of a gate that passed.
  const packed = JSON.parse(spawnSync('npm pack --dry-run --json',
    { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 1e9 }).stdout);
  const shipped = new Set(packed[0].files.map(f => f.path.replace(/\\/g, '/')));
  const shipsDir = (d) => [...shipped].some(f =>
    f === d || f.startsWith(d.replace(/\/+$/, '') + '/'));
  const RUNTIME = /^\.?\/?\.odd-one-out\//;
  const SEP = /[/\\]/;

  if (!shipped.size) fail('package', 'package file list', 'npm pack returned nothing');
  else ok('package', 'package file list', shipped.size + ' files');

  let good = 0;
  for (const [k, where] of commands) {
    const source = ' [' + [...new Set(where)].join('+') + ']';
    const command = k.split(/\s+#/)[0].trim();
    if (!TOOL.test(command)) continue;

    const paths = command.replace(TOOL, '').trim().split(/\s+/)
      .filter(a => a && !a.startsWith('-') && !a.startsWith('<') && a !== '.')
      .filter(a => SEP.test(a));
    const missingFromPackage = paths.filter(p => !RUNTIME.test(p) &&
      fs.existsSync(path.join(ROOT, p)) && !shipped.has(p) && !shipsDir(p));

    if (missingFromPackage.length)
      fail('package', command.slice(0, 46) + source,
        missingFromPackage.join(', ') + ' — present in the repository and NOT shipped in the package, the reader does not have it');
    else good++;
  }
  ok('package', 'examples point at what the reader has', good + ' commands');
}

for (const [k, where] of commands) {
  const source = ' [' + [...new Set(where)].join('+') + ']';
  const withoutComment = k.split(/\s+#/)[0].trim();

  if (TOOL.test(withoutComment)) {
    const parts = withoutComment.replace(TOOL, '').trim().split(/\s+/).filter(Boolean);
    const sub = parts.find(c => !c.startsWith('-') && !c.startsWith('<'));
    if (sub && !commandExists(sub)) {
      fail('commands', withoutComment + source, 'command "' + sub + '" does not exist — the dispatcher answers "unknown command"');
      continue;
    }
    const badFlags = parts.filter(c => c.startsWith('--'))
      .map(c => c.replace(/^--/, '').split('=')[0])
      .filter(f => f && !knownFlags.has(f));
    if (badFlags.length) {
      fail('commands', withoutComment + source, 'unknown switches: ' + badFlags.join(', '));
      continue;
    }
    ok('commands', withoutComment + source, sub ? 'command and switches exist' : 'switches exist');
    continue;
  }

  if (/^npm\s+run\s+/.test(withoutComment)) {
    const script = withoutComment.split(/\s+/)[2];
    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    if (!pkg.scripts || !pkg.scripts[script])
      fail('commands', withoutComment + source, 'no script "' + script + '" in package.json');
    else ok('commands', withoutComment + source, 'script exists');
    continue;
  }
  if (/^npm\s+(test|start|install|i)\b/.test(withoutComment)) {
    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    const s = withoutComment.split(/\s+/)[1];
    if ((s === 'test' || s === 'start') && !(pkg.scripts && pkg.scripts[s]))
      fail('commands', withoutComment + source, 'no script "' + s + '"');
    else ok('commands', withoutComment + source, 'npm command exists');
    continue;
  }
  unverifiable('commands', withoutComment + source, 'not a command of this tool (git/gh/mvn/winget/claude)');
}

// Proof that the CLI actually runs, not only that the names match.
{
  const r = run(['java', 'test/fixtures/java', '--config', CONFIG]);
  if (r.status === 0 || r.status === 1) ok('commands', 'run on the fixture', 'exit ' + r.status);
  else fail('commands', 'run on the fixture', 'exit ' + r.status);
}

// ---------------------------------------------------------------- 2. numbers
// Default thresholds printed in the help against what the tool actually does.
{
  const inTheHelp = helpText.match(/--minsup (\d+) --minconf ([\d.]+) --maxviol (\d+) --top (\d+)/);
  const theRun = run(['java', 'test/fixtures/java', '--config', CONFIG]).out;
  const inTheRun = theRun.match(/minsup=(\d+) minconf=([\d.]+) maxviol=(\d+)/);
  if (!inTheHelp) fail('numbers', 'default thresholds in the help', 'did not find them in the help');
  else if (!inTheRun) fail('numbers', 'default thresholds in the run', 'the run did not print them');
  else {
    const a = inTheHelp.slice(1, 4).join(','), b = inTheRun.slice(1, 4).join(',');
    if (a === b) ok('numbers', 'default thresholds', 'help = run: ' + a);
    else fail('numbers', 'default thresholds', 'help says ' + a + ', the run does ' + b);
  }
}

// Exit codes described in the README against what the process returns.
{
  const documented = /exit codes?|Kod wyjscia|Kod wyjścia|Kody wyjścia/i.test(read(EN) + '\n' + read(REF_EN));
  const noFindings = run(['java', 'test/fixtures/java', '--config', CONFIG, '--only', 'no-such-name']);
  const withFindings = run(['java', 'test/fixtures/java', '--config', CONFIG]);
  const badPath = run(['java', 'no-such-directory']);
  const agrees = noFindings.status === 0 && withFindings.status === 1 && badPath.status === 2;
  if (!documented) unverifiable('numbers', 'exit codes', 'the README does not describe them');
  else if (agrees) ok('numbers', 'exit codes 0/1/2', 'measured: 0, 1, 2');
  else fail('numbers', 'exit codes 0/1/2',
    'measured: ' + noFindings.status + ', ' + withFindings.status + ', ' + badPath.status);
}

// Number of detectors named in the help against the number of modules that exist.
{
  const detectors = ['java', 'deps', 'pom', 'sql', 'js'].filter(commandExists);
  const missing = detectors.filter(d => {
    const m = { java: 'oddone.mjs', deps: 'deps.mjs', pom: 'pom.mjs', sql: 'sql.mjs', js: 'js.mjs' }[d];
    return m ? !fs.existsSync(path.join(ROOT, 'src', m)) : false;
  });
  if (missing.length) fail('numbers', 'detectors from the help exist', 'missing modules: ' + missing.join(', '));
  else ok('numbers', 'detectors from the help exist', detectors.length + ': ' + detectors.join(', '));
}

// Numbers that cannot be checked in a bare clone — listed, not skipped.
const UNVERIFIABLE = [
  ['accuracy on the author\'s project (60%, 43%, 29%, 20%, 21%)',
    'needs a private repository; set OOO_VAA and run npm run known-answers'],
  ['netty / JSON-java / spring-petclinic tables (100->79, 31->17, 7->2)',
    'needs clones; set OOO_NETTY, OOO_JSONJAVA, OOO_PETCLINIC and run npm run foreign'],
  ['mutation result (316 mutants, 216 survived, 31.65%, 23.42%)',
    'one file takes 118 minutes; npm run mutation after npm install --no-save @stryker-mutator/core'],
  ['118 minutes of mutation run', 'this is a time measurement that cannot be checked more cheaply than by repeating it'],
  ['PR-Miner: 18.1%', 'a number from a 2005 paper, not from this repository'],
  ['timeout density (redash 43/1, prefect 38/1, certbot 5/1, sherlock 4/4)',
    'needs four clones that the repository does not carry'],
  ['260 Python violations, 213 survived three years',
    'the detector is on the python-postponed-unverified branch, not on master'],
  ['1% - 36.3% for commercial tools', 'vendor numbers and the Tolly 2024 report, not measurable here'],
];
for (const [what, reason] of UNVERIFIABLE) unverifiable('numbers', what, reason);

// ---------------------------------------------------------------- 3. links
for (const [name, file] of PAGES) {
  const text = read(file);
  const links = [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)]
    .map(m => m[2]).filter(u => !/^https?:|^#|^mailto:/.test(u));
  const missing = [...new Set(links)].filter(u =>
    !fs.existsSync(path.join(path.dirname(file), u.split('#')[0])));
  if (missing.length) fail('links', name, 'do not exist: ' + missing.join(', '));
  else ok('links', name, [...new Set(links)].length + ' relative, all exist');
}

// ---------------------------------------------------------------- 4. example
// The README shows a sample JS finding, now on the first screen as docs/demo.svg.
// Output format changes most often and most quietly of anything, so we check it
// BY RUNNING the tool.
{
  const output = run(['js', 'test/fixtures/js', '--config', CONFIG, '--lang', 'en']).out;
  const required = [
    [/^## \[\d+\] \S+\s+—\s+\S+:\d+/m, 'js finding header'],
    [/^ {3}WHAT IS INCONSISTENT$/m, 'WHAT IS INCONSISTENT section'],
    [/^ {3}READY-MADE FIX \(not applied\)$/m, 'READY-MADE FIX section'],
    [/Called like a function/m, 'WHAT IS INCONSISTENT body for js'],
    [/^rule=orphan\b/m, 'English orphan rule label'],
  ];
  for (const [re, label] of required) {
    if (re.test(output)) ok('example', label, 'printed by the tool');
    else fail('example', label, 'the README shows this, the tool does not print it');
  }
  const order = ['WHAT IS INCONSISTENT', 'READY-MADE FIX']
    .map(s => output.indexOf(s));
  if (order.every(i => i >= 0) && order[0] < order[1])
    ok('example', 'js section order', 'as in the README');
  else fail('example', 'js section order', 'different from the README');

  // The first screen now carries the sample finding in the embedded demo SVG
  // rather than as a duplicated CLI dump in the README. The tool is still run
  // above; these checks only ask that the documented sample — README prose or
  // the SVG the README embeds — still matches that run.
  const svgPath = path.join(ROOT, 'docs', 'demo.svg');
  const svg = fs.existsSync(svgPath) ? fs.readFileSync(svgPath, 'utf8') : '';
  const documented = read(EN) + '\n' + svg;

  const inReadme = documented.match(/## \[\d+\] \S+\s+—\s+\S+:\d+/);
  if (inReadme) ok('example', 'README shows this header shape', inReadme[0].slice(0, 52) + '...');
  else fail('example', 'README shows this header shape', 'did not find it in the README or demo.svg');

  if (/persistDraft/.test(read(EN)) && /index\.html:21/.test(documented))
    ok('example', 'README shows the persistDraft finding', 'index.html:21');
  else fail('example', 'README shows the persistDraft finding', 'missing persistDraft / index.html:21');

  if (/rule=orphan\b/.test(documented))
    ok('example', 'README shows rule=orphan', 'matches the English run');
  else fail('example', 'README shows rule=orphan', 'the README still has the old label');

  if (fs.existsSync(svgPath))
    ok('example', 'docs/demo.svg exists', 'embedded in the README');
  else fail('example', 'docs/demo.svg exists', 'the README embeds the demo, the file is missing');

  if (/rule=orphan\b/.test(svg) && !/rule=sierota\b/.test(svg))
    ok('example', 'demo.svg shows rule=orphan', 'matches the README');
  else fail('example', 'demo.svg shows rule=orphan', 'the SVG does not match the English output');

  const plOut = run(['js', 'test/fixtures/js', '--config', CONFIG, '--lang', 'pl']).out;
  if (/^regula=sierota\b/m.test(plOut))
    ok('example', 'Polish run prints regula=sierota', 'default PL label');
  else fail('example', 'Polish run prints regula=sierota', 'missing default PL label');

  const alias = run(['js', 'test/fixtures/js', '--config', CONFIG, '--lang', 'en', '--rule', 'sierota']);
  if ((alias.status === 0 || alias.status === 1) && /^rule=sierota\b/m.test(alias.out))
    ok('example', '--rule sierota still works in English', 'alias accepted');
  else fail('example', '--rule sierota still works in English', 'exit ' + alias.status);

  const customJson = path.join(ROOT, '.odd-one-out', 'readme-check-js-rule.json');
  fs.mkdirSync(path.dirname(customJson), { recursive: true });
  const custom = run(['js', 'test/fixtures/js', '--config', CONFIG, '--lang', 'en',
    '--rule', 'custom-label', '--json', customJson]);
  let customRule = '';
  try { customRule = JSON.parse(fs.readFileSync(customJson, 'utf8')).findings[0].rule; } catch { /* missing snapshot */ }
  try { fs.unlinkSync(customJson); } catch { /* best effort */ }
  if ((custom.status === 0 || custom.status === 1) && /^rule=custom-label\b/m.test(custom.out) && customRule === 'orphan')
    ok('example', '--rule changes only the label', 'snapshot still orphan');
  else fail('example', '--rule changes only the label', 'rule=' + customRule + ' exit ' + custom.status);
}

// Java still prints the shape described in reference.md.
{
  const output = run(['java', 'test/fixtures/java', '--config', CONFIG, '--lang', 'en']).out;
  const required = [
    [/^## \[\d+\] .+ -> .+\s+sup=\d+\/\d+ conf=\d+% odd=\d+/m, 'java rule header sup/conf/odd'],
    [/^ {3}HOW IT IS DONE ELSEWHERE$/m, 'HOW IT IS DONE ELSEWHERE section'],
    [/^\s+\+ \w+\.\w+\(/m, 'fix line starting with +'],
  ];
  for (const [re, label] of required) {
    if (re.test(output)) ok('example', label, 'printed by the tool');
    else fail('example', label, 'the reference shows this, the tool does not print it');
  }
  const inRef = read(REF_EN).match(/^## \[\d+\] .+ sup=\d+\/\d+ conf=\d+% odd=\d+/m);
  if (inRef) ok('example', 'reference shows the java header shape', inRef[0].slice(0, 52) + '...');
  else fail('example', 'reference shows the java header shape', 'did not find it in docs/reference.md');
}

// ---------------------------------------------------------------- 5. languages
function compareTables(label, enText, plText) {
  const te = tables(enText), tp = tables(plText);
  if (te.length !== tp.length) {
    fail('languages', label + ' table count', 'EN ' + te.length + ', PL ' + tp.length);
    return;
  }
  let matching = 0;
  for (let i = 0; i < te.length; i++) {
    const ke = te[i].map(cells), kp = tp[i].map(cells);
    if (ke[0].length !== kp[0].length) {
      fail('languages', label + ' table ' + (i + 1), 'different column count: EN ' + ke[0].length + ', PL ' + kp[0].length);
      continue;
    }
    if (ke.length !== kp.length) {
      fail('languages', label + ' table ' + (i + 1), 'different row count: EN ' + ke.length + ', PL ' + kp.length);
      continue;
    }
    const diffs = [];
    for (let w = 0; w < ke.length; w++)
      for (let c = 0; c < ke[w].length; c++) {
        const a = numbersIn(ke[w][c]).join(','), b = numbersIn(kp[w][c]).join(',');
        if (a !== b) diffs.push('r' + (w + 1) + 'c' + (c + 1) + ': EN[' + a + '] PL[' + b + ']');
      }
    if (diffs.length) fail('languages', label + ' table ' + (i + 1), diffs.slice(0, 3).join('  '));
    else matching++;
  }
  if (matching) ok('languages', label + ' tables with matching numbers', matching + ' of ' + te.length);
}

{
  compareTables('README', read(EN), read(PL));
  compareTables('reference', read(REF_EN), read(REF_PL));
}

// ---------------------------------------------------------------- 5b. prose
// TABLES ARE NOT EVERYTHING. Breaking a number in prose ("316 mutants" -> "999")
// passed the first version of this gate without a trace, because it compared
// only tables. Numbers in sentences are compared per section: both documents
// have the same list of headings, so section i corresponds to section i.
//
// Notation differs on the two sides — "11,581" and "18.1%" against "11 581" and
// "18,1%" — so both are reduced to one form before anything is compared.
// Parentheses are stripped: "(the list ends at seven)" and "(lista krotsza niz
// 10)" say the same thing with different numbers, and that is prose, not a claim.
function sections(text) {
  const out = [];
  let cur = { title: '(before the first heading)', body: [] };
  let inCode = false;
  for (const l of text.split(/\r?\n/)) {
    if (/^\s*```/.test(l)) { inCode = !inCode; continue; }
    if (inCode) continue;
    if (/^#{2,3} /.test(l)) { out.push(cur); cur = { title: l, body: [] }; continue; }
    cur.body.push(l);
  }
  out.push(cur);
  return out;
}

function numbersOfSection(body) {
  let t = body.join(' ').replace(/\([^)]*\)/g, ' ');
  t = t.replace(/(\d)[\u0020\u00a0,](\d{3})(?!\d)/g, '$1$2');   // thousands: space or comma
  t = t.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');               // decimal comma
  return (t.match(/\d+(?:\.\d+)?/g) || []).sort();
}

function compareSections(label, enText, plText) {
  const re = sections(enText), rp = sections(plText);
  if (re.length !== rp.length) {
    fail('languages', label + ' section count', 'EN ' + re.length + ', PL ' + rp.length);
    return;
  }
  let matching = 0;
  for (let k = 0; k < re.length; k++) {
    const a = numbersOfSection(re[k].body), b = numbersOfSection(rp[k].body);
    if (a.join(',') === b.join(',')) { matching++; continue; }
    const remaining = b.slice();
    const onlyEN = a.filter(x => {
      const m = remaining.indexOf(x);
      if (m < 0) return true;
      remaining.splice(m, 1);
      return false;
    });
    fail('languages', label + ' section ' + (k + 1) + ': ' + re[k].title.replace(/^#+ /, '').slice(0, 42),
      (onlyEN.length ? 'EN only: ' + onlyEN.join(', ') + '   ' : '') +
      (remaining.length ? 'PL only: ' + remaining.join(', ') : ''));
  }
  if (matching) ok('languages', label + ' sections with matching numbers', matching + ' of ' + re.length);
}

{
  compareSections('README', read(EN), read(PL));
  compareSections('reference', read(REF_EN), read(REF_PL));
}

// ---------------------------------------------------------------- report
console.log('odd-one-out — does the README tell the truth?\n');
const groups = [...new Set(results.map(w => w.group))];
for (const g of groups) {
  const w = results.filter(x => x.group === g);
  console.log('  == ' + g + '  (' + w.filter(x => x.state === 'OK').length + ' ok, ' +
    w.filter(x => x.state === 'FAIL').length + ' failed, ' + w.filter(x => x.state === 'N/A').length + ' unverifiable)');
  for (const x of w.filter(x => x.state === 'FAIL'))
    console.log('     FAIL  ' + x.what + INDENT + x.detail);
  for (const x of w.filter(x => x.state === 'N/A'))
    console.log('     N/A   ' + x.what + INDENT + x.detail);
}

const failed = results.filter(w => w.state === 'FAIL').length;
const skipped = results.filter(w => w.state === 'N/A').length;
const passed = results.filter(w => w.state === 'OK').length;
console.log('');
console.log('  checked: ' + results.length +
  '   matching: ' + passed + '   not matching: ' + failed +
  '   not mechanically verifiable: ' + skipped);
if (failed) {
  console.log('');
  console.log('  The README promises something the tool does not do. That is the same defect');
  console.log('  this tool looks for, except in its own documentation.');
  process.exit(1);
}
