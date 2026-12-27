// odd-one-out — SARIF 2.1.0 output unit & CLI tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildSarif, SARIF_SCHEMA } from '../src/sarif.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const SQL_FIXTURE = path.join(HERE, 'fixtures', 'sql');

console.log('odd-one-out — SARIF 2.1.0 tests');

// 1. Unit test: empty findings
{
  const doc = buildSarif({ detector: 'sql', root: ROOT, findings: [] }, { version: '0.4.0', baseDir: ROOT });
  assert.equal(doc.$schema, SARIF_SCHEMA);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs[0].tool.driver.name, 'odd-one-out');
  assert.equal(doc.runs[0].tool.driver.version, '0.4.0');
  assert.ok(doc.runs[0].tool.driver.informationUri.startsWith('https://'));
  assert.deepEqual(doc.runs[0].tool.driver.rules, []);
  assert.deepEqual(doc.runs[0].results, []);
  console.log('  PASS  empty findings produce valid SARIF 2.1.0');
}

// 2. Unit test: rule IDs, severities, locations
{
  const doc = buildSarif({
    detector: 'sql',
    root: ROOT,
    findings: [
      { id: 'abc123', detector: 'sql', rule: 'rls-policy', file: 'migrations/001.sql', line: 10, anchor: 'users', label: 'missing RLS' },
    ],
  }, { version: '0.4.0', baseDir: ROOT });
  assert.equal(doc.runs[0].tool.driver.rules.length, 1);
  assert.equal(doc.runs[0].tool.driver.rules[0].id, 'odd-one-out/sql/rls-policy');
  assert.equal(doc.runs[0].results.length, 1);
  assert.equal(doc.runs[0].results[0].level, 'warning');
  assert.equal(doc.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'migrations/001.sql');
  assert.equal(doc.runs[0].results[0].locations[0].physicalLocation.region.startLine, 10);
  console.log('  PASS  unit builder maps rules, severities, and locations');
}

// 2b. Unit test: SARIF 2.1.0 rule metadata for code scanning
{
  const doc = buildSarif({
    detector: 'sql',
    root: ROOT,
    findings: [
      { id: 'abc123', detector: 'sql', rule: 'rls-policy', file: 'migrations/001.sql', line: 10, anchor: 'users', label: 'missing RLS' },
    ],
  }, { version: '0.4.0', baseDir: ROOT });
  const rule = doc.runs[0].tool.driver.rules[0];
  assert.equal(typeof rule.helpUri, 'string');
  assert.ok(rule.helpUri.startsWith('https://'), 'helpUri must be an https URL');
  assert.equal(typeof rule.help?.text, 'string');
  assert.ok(rule.help.text.length > 0, 'help.text must be non-empty');
  assert.equal(typeof rule.help?.markdown, 'string');
  assert.ok(rule.help.markdown.length > 0, 'help.markdown must be non-empty');
  assert.equal(typeof rule.properties?.['security-severity'], 'string');
  assert.match(rule.properties['security-severity'], /^\d+(\.\d+)?$/);
  assert.ok(Array.isArray(rule.properties.tags) && rule.properties.tags.length > 0, 'tags must be a non-empty array');
  assert.equal(rule.properties.precision, 'high');
  console.log('  PASS  SARIF rules carry helpUri, help, and security properties');
}

// 2c. helpUri fragments must land on documented anchors
{
  const samples = [
    { detector: 'js', rule: 'orphan', file: 'page.html', line: 1, label: 'orphan' },
    { detector: 'js', rule: 'sierota', file: 'page.html', line: 1, label: 'sierota' },
    { detector: 'java', rule: 'setOnReady->setOnError', file: 'Player.java', line: 2, label: 'pair' },
    { detector: 'sql', rule: 'revoke-bez-grant-execute', file: 'm.sql', line: 3, label: 'revoke' },
    { detector: 'deps', rule: 'Fs.read', file: 'Direct1.java', line: 4, label: 'deps' },
    { detector: 'pom', rule: 'martwy-wpis-dependencyManagement', file: 'pom.xml', line: 5, label: 'dead' },
    { detector: 'pom', rule: 'wpis-nieobecny-w-drzewie', file: 'pom.xml', line: 6, label: 'missing' },
  ];
  const reference = fs.readFileSync(path.join(ROOT, 'docs', 'reference.md'), 'utf8');
  for (const finding of samples) {
    const doc = buildSarif({
      detector: finding.detector,
      root: ROOT,
      findings: [finding],
    }, { version: '0.5.0', baseDir: ROOT });
    const rule = doc.runs[0].tool.driver.rules[0];
    assert.equal(typeof rule.helpUri, 'string');
    const hash = rule.helpUri.lastIndexOf('#');
    assert.ok(hash > 0, finding.detector + '/' + finding.rule + ' helpUri must end with #<anchor>: ' + rule.helpUri);
    const anchor = rule.helpUri.slice(hash + 1);
    assert.ok(anchor.length > 0, 'helpUri anchor must be non-empty');
    assert.ok(
      reference.includes('<a id="' + anchor + '"></a>'),
      'docs/reference.md is missing <a id="' + anchor + '"></a> for ' + rule.helpUri,
    );
  }
  console.log('  PASS  SARIF helpUri fragments match anchors in docs/reference.md');
}

// 3. CLI test: sql --format sarif
{
  const r = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.runs[0].tool.driver.name, 'odd-one-out');
  assert.ok(doc.runs[0].results.length >= 1, 'expected at least 1 finding on sql fixture');
  assert.ok(doc.runs[0].results[0].ruleId.startsWith('odd-one-out/sql/'));
  console.log('  PASS  CLI sql --format sarif outputs valid SARIF 2.1.0 (' + doc.runs[0].results.length + ' findings)');
}

{
  const badFmt = spawnSync(process.execPath, [CLI, 'js', path.join(ROOT, 'src'), '--format', 'bogus'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.equal(badFmt.status, 2);
  assert.ok(!badFmt.stderr.includes('[[unknownFormat]]'), 'must not print missing i18n key: ' + badFmt.stderr);
  assert.match(badFmt.stderr, /bogus/);
  console.log('  PASS  invalid --format prints localized error (no [[unknownFormat]])');

  const beforeDirs = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ooo-fmt-')));
  const eisdir = spawnSync(process.execPath, [CLI, 'js', path.join(ROOT, 'src'), '--format', 'sarif', '--json', os.tmpdir()], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  const afterDirs = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ooo-fmt-') && !beforeDirs.has(n));
  assert.equal(eisdir.status, 2, 'Expected exit code 2 on directory --json; got ' + eisdir.status);
  assert.ok(!eisdir.stderr.includes('EISDIR: illegal operation on a directory, read'), 'must not crash with unhandled EISDIR read');
  assert.equal(afterDirs.length, 0, 'temp dir leaked: ' + afterDirs.join(', '));
  console.log('  PASS  --format sarif --json <dir> exits 2 cleanly without temp-dir leak');

  const badSarif = spawnSync(process.execPath, [CLI, 'js', path.join(ROOT, 'src'), '--sarif', os.tmpdir()], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(badSarif.status, 2);
  console.log('  PASS  --sarif <dir> exits 2 cleanly');

  const helpOut = spawnSync(process.execPath, [CLI, '--help'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
  assert.equal(helpOut.status, 0);
  assert.match(helpOut.stdout, /--format/);
  assert.match(helpOut.stdout, /--sarif/);
  assert.match(helpOut.stdout, /--mcp/);
  console.log('  PASS  --help documents --format, --sarif, and --mcp');
}

// POM findings must point at the POM file, not root/file joined as a directory.
{
  const r = spawnSync(process.execPath, [CLI, 'pom', '--pom', 'test/fixtures/pom/pom.xml', '--tree', 'test/fixtures/pom/deptree.txt', '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--format', 'sarif'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected pom sarif exit ' + r.status + ': ' + r.stderr);
  const doc = JSON.parse(r.stdout);
  const uri = doc.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri;
  assert.equal(uri, 'test/fixtures/pom/pom.xml');
  console.log('  PASS  pom --format sarif uses the POM file path');
}

// Successful formatted runs must still surface detector stderr warnings.
{
  const badCfg = path.join(os.tmpdir(), 'ooo-bad-config-' + process.pid + '.json');
  fs.writeFileSync(badCfg, '{not json', 'utf8');
  try {
    const r = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', badCfg, '--lang', 'en', '--format', 'sarif'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30000,
    });
    assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status);
    assert.match(r.stderr, /Could not read/);
    JSON.parse(r.stdout);
    console.log('  PASS  --format sarif replays detector stderr warnings');
  } finally {
    fs.rmSync(badCfg, { force: true });
  }
}

// --sarif must not change the default text report.
{
  const plain = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const sarifPath = path.join(os.tmpdir(), 'ooo-text-sarif-' + process.pid + '.sarif');
  const withSarif = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--sarif', sarifPath], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  try {
    assert.equal(withSarif.stdout, plain.stdout);
    assert.ok(!/ooo-fmt-/.test(withSarif.stdout), 'text output leaked a temp snapshot path');
    const doc = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
    assert.equal(doc.version, '2.1.0');
    console.log('  PASS  --sarif keeps the plain text report unchanged');
  } finally {
    fs.rmSync(sarifPath, { force: true });
  }
}

// Incomplete scans must leave a SARIF execution warning.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-unread-'));
  try {
    for (const name of fs.readdirSync(SQL_FIXTURE)) {
      fs.copyFileSync(path.join(SQL_FIXTURE, name), path.join(dir, name));
    }
    const locked = path.join(dir, 'locked.sql');
    fs.writeFileSync(locked, 'select 1;\n', 'utf8');
    if (process.platform === 'win32') {
      const who = process.env.USERNAME || process.env.USER;
      if (who) {
        try { execFileSync('icacls', [locked, '/deny', who + ':(R)'], { stdio: 'ignore' }); } catch { /* skip below if still readable */ }
      }
    } else {
      fs.chmodSync(locked, 0);
    }
    let blocked = false;
    try { fs.readFileSync(locked); } catch { blocked = true; }
    if (!blocked) {
      console.log('  PASS  --format sarif records incomplete-scan warnings (skipped: file stayed readable)');
    } else {
      const r = spawnSync(process.execPath, [CLI, 'sql', dir, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--format', 'sarif'], {
        cwd: ROOT, encoding: 'utf8', timeout: 30000,
      });
      const doc = JSON.parse(r.stdout);
      const notes = (((doc.runs[0].invocations || [])[0] || {}).toolExecutionNotifications) || [];
      assert.ok(notes.some((n) => /could not be read/.test(n.message.text)), 'SARIF omitted the unreadable-file warning: ' + JSON.stringify(notes));
      console.log('  PASS  --format sarif records incomplete-scan warnings');
    }
  } finally {
    const locked = path.join(dir, 'locked.sql');
    try { fs.chmodSync(locked, 0o644); } catch { /* already gone */ }
    if (process.platform === 'win32') {
      const who = process.env.USERNAME || process.env.USER;
      if (who) {
        try { execFileSync('icacls', [locked, '/remove:d', who], { stdio: 'ignore' }); } catch { /* ignore */ }
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A crashed detector must not reuse a previous --json snapshot, and a parse
// failure must still delete the formatter temp directory.
{
  const detector = path.join(ROOT, 'src', 'sql.mjs');
  const original = fs.readFileSync(detector);
  const stalePath = path.join(os.tmpdir(), 'ooo-stale-' + process.pid + '.json');
  const badPath = path.join(os.tmpdir(), 'ooo-bad-snap-' + process.pid + '.json');
  fs.writeFileSync(stalePath, JSON.stringify({
    version: 1, tool: 'odd-one-out', detector: 'sql', root: 'x',
    findings: [{ id: 'stale', label: 'STALE FINDING' }],
  }) + '\n');
  fs.writeFileSync(badPath, 'not-json\n');
  const beforeDirs = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ooo-fmt-')));
  try {
    fs.writeFileSync(detector, 'process.exit(1);\n');
    const stale = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--format', 'json', '--json', stalePath], {
      cwd: ROOT, encoding: 'utf8', timeout: 15000,
    });
    assert.equal(stale.status, 2, 'stale snapshot must not be accepted, got ' + stale.status + ' stdout=' + stale.stdout);
    assert.ok(!stale.stdout.includes('STALE FINDING'), 'reused stale snapshot');

    const parsed = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--lang', 'en', '--format', 'sarif', '--json', badPath], {
      cwd: ROOT, encoding: 'utf8', timeout: 15000,
    });
    assert.equal(parsed.status, 2);
    const leaked = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ooo-fmt-') && !beforeDirs.has(n));
    assert.equal(leaked.length, 0, 'temp dir leaked: ' + leaked.join(', '));
    console.log('  PASS  crashed detector cannot reuse a stale snapshot or leak a temp dir');
  } finally {
    fs.writeFileSync(detector, original);
    fs.rmSync(stalePath, { force: true });
    fs.rmSync(badPath, { force: true });
  }
}

// A successful rewrite of an existing --json file must not be treated as stale
// just because size stayed the same.
{
  const snapPath = path.join(os.tmpdir(), 'ooo-fresh-' + process.pid + '.json');
  try {
    const first = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--json', snapPath], {
      cwd: ROOT, encoding: 'utf8', timeout: 30000,
    });
    assert.ok(first.status === 0 || first.status === 1, 'first snapshot write failed: ' + first.stderr);
    const before = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    const second = spawnSync(process.execPath, [CLI, 'sql', SQL_FIXTURE, '--config', path.join(HERE, 'fixtures', 'golden.config.json'), '--lang', 'en', '--format', 'json', '--json', snapPath], {
      cwd: ROOT, encoding: 'utf8', timeout: 30000,
    });
    assert.ok(second.status === 0 || second.status === 1, 'fresh rewrite rejected: status=' + second.status + ' stderr=' + second.stderr);
    const after = JSON.parse(second.stdout);
    assert.equal(after.detector, 'sql');
    assert.notEqual(after.createdAt, before.createdAt);
    console.log('  PASS  successful --json rewrite is not rejected as stale');
  } finally {
    fs.rmSync(snapPath, { force: true });
  }
}
