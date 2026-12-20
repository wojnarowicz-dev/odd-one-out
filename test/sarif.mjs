// odd-one-out — SARIF 2.1.0 output unit & CLI tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
