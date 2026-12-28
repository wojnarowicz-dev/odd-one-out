// odd-one-out — regression tests for OSS stress-test crashes and contracts.
//
// Each case is written so it fails on the previous code:
//   * a 20,000-operand chain and deeply nested `for` loops overflowed
//     the recursive AST walk with RangeError and exit 1;
//   * a missing `web-tree-sitter` package printed a stack and exited 1;
//   * `js` scanned `fixtures/` and `*.test.js` by default;
//   * `sql <repo>` reported no files even when `supabase/migrations` existed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, JS_TEST_EXCLUDE } from '../src/config.mjs';
import {
  compareRel, isJsTestPath, normalizeMatch, normalizeRel, quotePath,
} from '../src/paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-stress-'));
const SQL_FIXTURE = path.join(HERE, 'fixtures', 'sql');

/**
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, cli?: string }} [opts]
 */
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [opts.cli ?? CLI, ...args], {
    cwd: opts.cwd ?? ROOT,
    encoding: 'utf8',
    env: opts.env ?? process.env,
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    status: r.status,
    out: (r.stdout || '') + (r.stderr || ''),
    stdout: r.stdout || '',
    stderr: r.stderr || '',
  };
}

/** @param {string} name */
function dir(name) {
  const d = path.join(TMP, name);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** @param {string} text */
function assertAscii(text) {
  assert.equal(/[^\x09\x0A\x0D\x20-\x7E]/.test(text), false, 'exit-2 stderr must be ASCII:\n' + text);
}

/** @param {string} text */
function assertNoRawStack(text) {
  assert.doesNotMatch(text, /\n\s+at\s+\S+/);
  assert.doesNotMatch(text, /RangeError|Maximum call stack/i);
}

/**
 * @param {string} stdout
 */
function assertJson(stdout) {
  assert.doesNotThrow(() => JSON.parse(stdout), 'stdout must be JSON:\n' + stdout);
}

const PAGE = `<!doctype html>
<html><body>
<script>
  function known() {}
  known();
</script>
</body></html>
`;

const ORPHAN_PAGE = `<!doctype html>
<html><body>
<script>
  persistDraft();
</script>
</body></html>
`;

console.log('odd-one-out — stress contracts');

try {
  // ---- Windows / PowerShell path normalisation ----
  {
    const winFile = 'C:\\Users\\Jan Kowalski\\repo\\Test\\a.js';
    const winSql = 'examples\\my app\\Supabase\\Migrations\\001_init.SQL';
    assert.equal(normalizeRel(winFile), 'C:/Users/Jan Kowalski/repo/Test/a.js');
    assert.equal(normalizeRel('./src\\app.js'), 'src/app.js');
    assert.equal(normalizeMatch(winFile), 'c:/users/jan kowalski/repo/test/a.js');
    assert.equal(isJsTestPath(winFile), true);
    assert.equal(isJsTestPath('latest.js'), false);
    assert.equal(isJsTestPath('contest.mjs'), false);
    assert.equal(isJsTestPath('attest.ts'), false);
    assert.equal(isJsTestPath('spec/app.js'), true);
    assert.equal(isJsTestPath('specs/helper.js'), true);
    assert.equal(isJsTestPath('specs/a.html'), true);
    assert.equal(isJsTestPath('testdata/app.js'), false);
    assert.equal(normalizeMatch(winSql), 'examples/my app/supabase/migrations/001_init.sql');
    assert.equal(quotePath('examples/my app/supabase/migrations'), "'examples/my app/supabase/migrations'");
    assert.equal(compareRel('b.js', 'a.js') > 0, true);

    const cfg = loadConfig([], TMP, { extraDefaults: JS_TEST_EXCLUDE });
    assert.equal(cfg.isExcluded(winFile), true);
    assert.equal(cfg.isExcluded('C:\\Users\\Jan Kowalski\\repo\\src\\latest.js'), false);
    assert.equal(cfg.isExcluded('specs/a.html'), true);
    assert.equal(cfg.isExcluded('specs/helper.js'), true);
    const javaCfg = loadConfig([], TMP);
    assert.equal(javaCfg.isExcluded('Latest.java'), false);
    assert.equal(javaCfg.isExcluded('Contests.java'), false);
    assert.equal(javaCfg.isExcluded('Submit.java'), false);
    assert.equal(javaCfg.isExcluded('FooTest.java'), true);
    assert.equal(javaCfg.isExcluded('FooTests.java'), true);
    assert.equal(javaCfg.isExcluded('FooIT.java'), true);
    console.log('  PASS  Windows paths normalise, match case-insensitively, and quote spaces');
  }

  // ---- relative and absolute spellings match the same excludes ----
  {
    const root = path.join(TMP, 'build', 'spell-root');
    fs.mkdirSync(root, { recursive: true });
    const cfg = loadConfig([], root);
    const absFile = path.join(root, 'App.java');
    const relFile = path.relative(process.cwd(), absFile);
    assert.equal(cfg.isExcluded(absFile), false);
    assert.equal(cfg.isExcluded(relFile), false);
    assert.equal(cfg.isExcluded(path.join(root, 'build', 'Hidden.java')), true);
    assert.equal(cfg.isExcluded(path.relative(process.cwd(), path.join(root, 'build', 'Hidden.java'))), true);
    assert.equal(cfg.isExcluded('src/App.java'), false);
    assert.equal(cfg.isExcluded('build/Hidden.java'), true);
    console.log('  PASS  exclusion matching is identical for absolute and relative paths');
  }

  // ---- root-relative excludes stay stable when cwd is inside the scan root ----
  {
    const root = path.join(TMP, 'cwd-root');
    const nested = path.join(root, 'build');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'page.html'), ORPHAN_PAGE);
    const prev = process.cwd();
    try {
      process.chdir(nested);
      const cfg = loadConfig([], root, { extraDefaults: JS_TEST_EXCLUDE });
      assert.equal(cfg.isExcluded('src/page.html'), false);
      assert.equal(cfg.isExcluded('build/Hidden.java'), true);
    } finally {
      process.chdir(prev);
    }
    const r = run(['js', root, '--lang', 'en'], { cwd: nested });
    assert.equal(r.status, 1, 'js must still read src/ when cwd is inside build/\n' + r.out);
    assert.match(r.out, /persistDraft/);
    console.log('  PASS  root-relative excludes ignore a cwd nested under the scan root');
  }

  // ---- P0: deep a+a chain (20,000 operands) ----
  {
    const d = dir('plus-chain');
    const n = 20000;
    fs.writeFileSync(path.join(d, 'chain.js'), 'const x = ' + Array.from({ length: n }, () => 'a').join(' + ') + ';\n');
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status === 0 || r.status === 1 || r.status === 2, true,
      'deep + chain must exit cleanly, got ' + r.status + '\n' + r.out);
    assertNoRawStack(r.out);
    console.log('  PASS  20000-operand + chain exits cleanly (exit ' + r.status + ')');
  }

  // ---- P0: 16,000-operand && chain ----
  {
    const d = dir('and-chain');
    const n = 16000;
    fs.writeFileSync(path.join(d, 'chain.js'), 'const x = ' + Array.from({ length: n }, () => 'a').join(' && ') + ';\n');
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status === 0 || r.status === 1 || r.status === 2, true,
      'deep && chain must exit cleanly, got ' + r.status + '\n' + r.out);
    assertNoRawStack(r.out);
    console.log('  PASS  16000-operand && chain exits cleanly (exit ' + r.status + ')');
  }

  // ---- P0: 2,000 nested for loops ----
  {
    const d = dir('nested-for');
    const depth = 2000;
    fs.writeFileSync(path.join(d, 'loops.js'), 'for(;;){'.repeat(depth) + 'x();' + '}'.repeat(depth));
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status === 0 || r.status === 1 || r.status === 2, true,
      'nested for loops must exit cleanly, got ' + r.status + '\n' + r.out);
    assertNoRawStack(r.out);
    console.log('  PASS  2000 nested for loops exit cleanly (exit ' + r.status + ')');
  }

  // ---- P0: file size cap (2 MB) ----
  {
    const d = dir('too-large');
    fs.writeFileSync(path.join(d, 'ok.js'), 'function known() {}\n');
    fs.writeFileSync(path.join(d, 'huge.js'), 'x'.repeat(2 * 1024 * 1024 + 10));
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status === 0 || r.status === 1 || r.status === 2, true);
    assertNoRawStack(r.out);
    assert.match(r.out, /huge\.js/);
    assert.match(r.out, /file too large|could not be read|unreachable=/);
    console.log('  PASS  oversized source is skipped and named, no crash');
  }

  // ---- P0: missing parser package exits 2, one line, no stack ----
  {
    const clone = dir('no-modules');
    fs.cpSync(path.join(ROOT, 'bin'), path.join(clone, 'bin'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'src'), path.join(clone, 'src'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(clone, 'package.json'));
    const project = dir('js-for-missing-dep');
    fs.writeFileSync(path.join(project, 'app.js'), 'function known() {}\n');
    const r = run(['js', project, '--lang', 'en'], { cli: path.join(clone, 'bin', 'odd-one-out.mjs'), cwd: clone });
    assert.equal(r.status, 2, 'missing web-tree-sitter must exit 2, got ' + r.status + '\n' + r.out);
    assert.match(r.stderr, /missing dependency \(web-tree-sitter\)\. Run: npm ci/);
    assertAscii(r.stderr);
    assertNoRawStack(r.stderr);
    assert.doesNotMatch(r.stderr, /ERR_MODULE_NOT_FOUND/);
    const debug = run(['js', project, '--lang', 'en', '--debug'], {
      cli: path.join(clone, 'bin', 'odd-one-out.mjs'),
      cwd: clone,
    });
    assert.equal(debug.status, 2);
    assert.match(debug.out, /npm ci/);
    assert.match(debug.out, /ERR_MODULE_NOT_FOUND|Cannot find package 'web-tree-sitter'/);
    const jsonMissing = run(['js', project, '--lang', 'en', '--format', 'json'], {
      cli: path.join(clone, 'bin', 'odd-one-out.mjs'),
      cwd: clone,
    });
    assert.equal(jsonMissing.status, 2);
    assert.equal(jsonMissing.stdout, '');
    console.log('  PASS  missing web-tree-sitter exits 2 with npm ci; --debug shows the stack');
  }

  // ---- P0: --quiet missing dep still exit 2 ----
  {
    const clone = path.join(TMP, 'no-modules');
    const project = path.join(TMP, 'js-for-missing-dep');
    const r = run(['js', project, '--lang', 'en', '--quiet'], {
      cli: path.join(clone, 'bin', 'odd-one-out.mjs'),
      cwd: clone,
    });
    assert.equal(r.status, 2, 'quiet missing dep must exit 2, got ' + r.status + '\n' + r.out);
    assert.match(r.out, /npm ci/);
    console.log('  PASS  --quiet missing parser package still exits 2');
  }

  // ---- P1: default JS test/fixture exclusions, paired FP + TP ----
  {
    const d = dir('js-excludes');
    fs.mkdirSync(path.join(d, 'src'), { recursive: true });
    fs.mkdirSync(path.join(d, 'fixtures'), { recursive: true });
    fs.mkdirSync(path.join(d, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(d, 'specs'), { recursive: true });
    fs.writeFileSync(path.join(d, 'src', 'page.html'), PAGE);
    fs.writeFileSync(path.join(d, 'src', 'latest.js'), 'function known() {}\n');
    fs.writeFileSync(path.join(d, 'src', 'contest.mjs'), 'function known() {}\n');
    fs.writeFileSync(path.join(d, 'src', 'attest.ts'), 'function known() {}\n');
    fs.writeFileSync(path.join(d, 'fixtures', 'html-with-js-script.html'), `<!doctype html>
<html><body>
<script>
  leftoverFromFixture();
</script>
</body></html>
`);
    fs.writeFileSync(path.join(d, 'tests', 'app.test.js'), 'missingFromTest();\n');
    fs.writeFileSync(path.join(d, 'specs', 'app.spec.js'), 'missingFromSpec();\n');
    fs.writeFileSync(path.join(d, 'src', 'util.spec.js'), 'missingFromColocatedSpec();\n');

    const skipped = run(['js', d, '--lang', 'en']);
    assert.equal(skipped.status, 0, skipped.out);
    assert.doesNotMatch(skipped.out, /leftoverFromFixture|missingFromTest|missingFromSpec|missingFromColocatedSpec/);
    assert.match(skipped.out, /ORPHANS=0/);

    const included = run(['js', d, '--lang', 'en', '--include-tests']);
    assert.equal(included.status, 1, included.out);
    assert.match(included.out, /leftoverFromFixture/);
    console.log('  PASS  js skips fixtures/tests/specs by default; --include-tests scans them');
  }

  // ---- P1: a real orphan next to excluded tests is still reported ----
  {
    const d = dir('js-excludes-real');
    fs.mkdirSync(path.join(d, 'src'), { recursive: true });
    fs.mkdirSync(path.join(d, 'fixtures'), { recursive: true });
    fs.mkdirSync(path.join(d, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(d, 'specs'), { recursive: true });
    fs.writeFileSync(path.join(d, 'src', 'page.html'), ORPHAN_PAGE);
    fs.writeFileSync(path.join(d, 'fixtures', 'noise.html'), `<!doctype html>
<html><body>
<script>
  fixtureOnly();
</script>
</body></html>
`);
    fs.writeFileSync(path.join(d, 'tests', 'broken.test.js'), 'alsoBroken();\n');
    fs.writeFileSync(path.join(d, 'specs', 'broken.spec.js'), 'specBroken();\n');
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /persistDraft/);
    assert.doesNotMatch(r.out, /fixtureOnly|alsoBroken|specBroken/);
    console.log('  PASS  a real orphan in src/ still exits 1 when fixtures are excluded');
  }

  // ---- BOM, CRLF, symlink skip ----
  {
    const d = dir('js-bom-crlf');
    fs.writeFileSync(path.join(d, 'page.html'), '\uFEFF' + ORPHAN_PAGE.replace(/\n/g, '\r\n'));
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /persistDraft/);

    const linkDir = dir('js-symlink');
    fs.writeFileSync(path.join(linkDir, 'page.html'), PAGE);
    try {
      fs.symlinkSync(path.join(d, 'page.html'), path.join(linkDir, 'linked.html'));
      const linked = run(['js', linkDir, '--lang', 'en']);
      assert.equal(linked.status, 0, linked.out);
      assert.doesNotMatch(linked.out, /persistDraft/);
      console.log('  PASS  BOM and CRLF still find the orphan; a symlink is skipped');
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      if (code === 'EPERM' || code === 'EACCES') {
        console.log('  PASS  BOM and CRLF still find the orphan (symlink skipped: no permission)');
      } else {
        throw err;
      }
    }
  }

  // ---- --json / --sarif stdout is JSON on exit 0 and 1; stderr has no stack ----
  {
    const clean = dir('js-json-clean');
    fs.writeFileSync(path.join(clean, 'page.html'), PAGE);
    const json0 = run(['js', clean, '--lang', 'en', '--format', 'json']);
    assert.equal(json0.status, 0, json0.out);
    assertJson(json0.stdout);
    assertNoRawStack(json0.stderr);

    const dirty = dir('js-json-dirty');
    fs.writeFileSync(path.join(dirty, 'page.html'), ORPHAN_PAGE);
    const json1 = run(['js', dirty, '--lang', 'en', '--format', 'json']);
    assert.equal(json1.status, 1, json1.out);
    assertJson(json1.stdout);
    assertNoRawStack(json1.stderr);

    const sarif1 = run(['js', dirty, '--lang', 'en', '--format', 'sarif']);
    assert.equal(sarif1.status, 1, sarif1.out);
    assertJson(sarif1.stdout);
    assertNoRawStack(sarif1.stderr);

    const empty = dir('js-json-empty');
    fs.writeFileSync(path.join(empty, 'readme.txt'), 'no sources\n');
    const json2 = run(['js', empty, '--lang', 'en', '--format', 'json']);
    assert.equal(json2.status, 2, json2.out);
    assert.equal(json2.stdout, '');
    assertNoRawStack(json2.stderr);
    console.log('  PASS  --json/--sarif stdout parses on exit 0/1 and is empty on exit 2');
  }

  // ---- P2: nested supabase/migrations discovery ----
  {
    const d = dir('sql-root');
    const mig = path.join(d, 'supabase', 'migrations');
    fs.mkdirSync(mig, { recursive: true });
    for (const name of fs.readdirSync(SQL_FIXTURE)) {
      if (name.toLowerCase().endsWith('.sql')) fs.copyFileSync(path.join(SQL_FIXTURE, name), path.join(mig, name));
    }
    fs.mkdirSync(path.join(d, 'node_modules', 'pkg', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(d, 'node_modules', 'pkg', 'migrations', '0000_noise.sql'), 'select 1;\n');

    const r = run(['sql', d, '--lang', 'en']);
    assert.notEqual(r.status, 2, 'nested migrations must be scanned, got exit 2\n' + r.out);
    assert.match(r.out, /migrations=/);
    assert.match(r.stderr, /using migrations folder: supabase\/migrations/);
    assert.doesNotMatch(r.out, /No \.sql files found/);
    assert.doesNotMatch(r.out, /0000_noise/);
    console.log('  PASS  sql <repo> scans nested supabase/migrations and skips node_modules');
  }

  // ---- P2: Windows-style nested names, spaces, uppercase .SQL ----
  {
    const d = dir('sql-windows-names');
    const mig = path.join(d, 'examples', 'my app', 'Supabase', 'Migrations');
    fs.mkdirSync(mig, { recursive: true });
    for (const name of fs.readdirSync(SQL_FIXTURE)) {
      if (name.toLowerCase().endsWith('.sql')) {
        const dest = name.replace(/\.sql$/i, '.SQL');
        fs.copyFileSync(path.join(SQL_FIXTURE, name), path.join(mig, dest));
      }
    }
    const r = run(['sql', d, '--lang', 'en']);
    assert.notEqual(r.status, 2, 'Supabase/Migrations/*.SQL must be scanned, got exit 2\n' + r.out);
    assert.match(r.stderr, /examples\/my app\/Supabase\/Migrations/);
    console.log('  PASS  sql finds examples/my app/Supabase/Migrations/*.SQL');
  }

  // ---- P2: never merge two independent migration folders ----
  {
    const d = dir('sql-two-apps');
    for (const app of ['app one', 'app-two']) {
      const mig = path.join(d, app, 'supabase', 'migrations');
      fs.mkdirSync(mig, { recursive: true });
      fs.writeFileSync(path.join(mig, '001_init.sql'), 'select 1;\n');
    }
    const r = run(['sql', d, '--lang', 'en']);
    assert.equal(r.status, 2, r.out);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /multiple migrations folders/);
    assert.match(r.stderr, /'app one\/supabase\/migrations'/);
    assert.match(r.stderr, /app-two\/supabase\/migrations/);
    assertAscii(r.stderr);
    const json = run(['sql', d, '--lang', 'en', '--format', 'json']);
    assert.equal(json.status, 2, json.out);
    assert.equal(json.stdout, '');
    console.log('  PASS  sql refuses to merge two migrations folders and quotes spaces');
  }

  // ---- P2: hint when nested SQL is not under migrations/ ----
  {
    const d = dir('sql-hint');
    fs.mkdirSync(path.join(d, 'db', 'migrate'), { recursive: true });
    fs.writeFileSync(path.join(d, 'db', 'migrate', '001.sql'), 'select 1;\n');
    const r = run(['sql', d, '--lang', 'en']);
    assert.equal(r.status, 2, r.out);
    assert.match(r.out, /No \.sql files found/);
    assert.match(r.out, /db\/migrate/);
    assertAscii(r.stderr);
    console.log('  PASS  sql hint names the nested directory that holds .sql files');
  }

  // ---- Java product suffixes stay case-sensitive ----
  {
    const d = dir('java-latest');
    fs.writeFileSync(path.join(d, 'Latest.java'), 'class Latest {}\n');
    fs.writeFileSync(path.join(d, 'Contests.java'), 'class Contests {}\n');
    fs.writeFileSync(path.join(d, 'Submit.java'), 'class Submit {}\n');
    const r = run(['java', d, '--lang', 'en']);
    assert.notEqual(r.status, 2, 'Latest/Contests/Submit must still be scanned\n' + r.out);
    assert.doesNotMatch(r.out, /No \.java files found/);
    console.log('  PASS  java scans Latest.java, Contests.java, and Submit.java');
  }

  // ---- relative scan root under build/ still reads sources ----
  {
    const root = path.join(TMP, 'build', 'java-rel');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'App.java'), 'class App {}\n');
    const relRoot = path.relative(process.cwd(), root);
    const abs = run(['java', root, '--lang', 'en']);
    const rel = run(['java', relRoot, '--lang', 'en']);
    assert.notEqual(abs.status, 2, abs.out);
    assert.notEqual(rel.status, 2, 'relative path under build/ must still scan sources\n' + rel.out);
    assert.doesNotMatch(rel.out, /No \.java files found/);
    console.log('  PASS  java relative and absolute roots under build/ both scan sources');
  }

  // ---- scan root under an ancestor named test ----
  {
    const root = path.join(TMP, 'ancestor', 'test', 'webapp');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'page.html'), ORPHAN_PAGE);
    const r = run(['js', root, '--lang', 'en']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /persistDraft/);
    console.log('  PASS  a scan root under .../test/... still reads project sources');
  }

  // ---- specs/ files without .spec. in the name are skipped ----
  {
    const d = dir('js-specs-dir');
    fs.mkdirSync(path.join(d, 'src'), { recursive: true });
    fs.mkdirSync(path.join(d, 'specs'), { recursive: true });
    fs.writeFileSync(path.join(d, 'src', 'page.html'), PAGE);
    fs.writeFileSync(path.join(d, 'specs', 'a.html'), ORPHAN_PAGE);
    fs.writeFileSync(path.join(d, 'specs', 'helper.js'), 'missingFromSpecsHelper();\n');
    const skipped = run(['js', d, '--lang', 'en']);
    assert.equal(skipped.status, 0, skipped.out);
    assert.doesNotMatch(skipped.out, /persistDraft|missingFromSpecsHelper/);
    const included = run(['js', d, '--lang', 'en', '--include-tests']);
    assert.equal(included.status, 1, included.out);
    assert.match(included.out, /persistDraft/);
    console.log('  PASS  js skips specs/a.html and specs/helper.js by default');
  }

  // ---- documented JS skips do not hide testdata/ ----
  {
    const d = dir('js-testdata-dir');
    fs.mkdirSync(path.join(d, 'testdata'), { recursive: true });
    fs.writeFileSync(path.join(d, 'testdata', 'page.html'), ORPHAN_PAGE);
    const r = run(['js', d, '--lang', 'en']);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /persistDraft/);
    console.log('  PASS  production files under testdata/ are still scanned');
  }

  // ---- --format text keeps missing-source text on stdout ----
  {
    const d = dir('js-format-text-empty');
    fs.writeFileSync(path.join(d, 'readme.txt'), 'no sources\n');
    const r = run(['js', d, '--lang', 'en', '--format', 'text']);
    assert.equal(r.status, 2, r.out);
    assert.match(r.stdout, /No \.html\/\.js\/\.ts files found/);
    console.log('  PASS  --format text keeps the missing-source explanation on stdout');
  }

  // ---- action-report halt is not labelled an internal error ----
  {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'action-report.mjs')], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 2, (r.stdout || '') + (r.stderr || ''));
    assert.match(r.stderr || '', /needs --sarif/);
    assert.doesNotMatch((r.stdout || '') + (r.stderr || ''), /internal error: halt/);
    console.log('  PASS  action-report halt keeps the usage line and omits internal error');
  }

  // ---- init sees uppercase Java and SQL names ----
  {
    const d = dir('init-upper');
    fs.mkdirSync(path.join(d, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(d, 'src', 'main', 'java', 'App.JAVA'), 'class App {}\n');
    fs.mkdirSync(path.join(d, 'supabase', 'migrations'), { recursive: true });
    fs.writeFileSync(path.join(d, 'supabase', 'migrations', '0001_init.SQL'), 'select 1;\n');
    const r = run(['init', '--dry-run', '--lang', 'en'], { cwd: d });
    assert.equal(r.status, 0, r.out);
    assert.match(r.stdout, /detector: java/);
    assert.match(r.stdout, /detector: sql/);
    console.log('  PASS  init detects App.JAVA and 0001_init.SQL');
  }

  // ---- skipped inline AST block must not invent orphans ----
  {
    const d = dir('js-ast-skip-inline');
    const huge = 'const x = ' + Array.from({ length: 260000 }, () => 'a').join(' + ')
      + ';\nfunction persistDraft() {}\n';
    fs.writeFileSync(path.join(d, 'page.html'), `<!doctype html>
<html><body>
<script>
${huge}
</script>
<script>
  persistDraft();
</script>
</body></html>
`);
    const r = run(['js', d, '--lang', 'en']);
    assert.notEqual(r.status, 1, 'skipped definition block must not invent an orphan\n' + r.out);
    assert.doesNotMatch(r.out, /ORPHANS=[1-9]/);
    console.log('  PASS  a skipped inline AST block does not invent orphans');
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
