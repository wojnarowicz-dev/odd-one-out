// odd-one-out — GitHub workflow-command output, escaping, and --quiet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  escapeGithubData,
  escapeGithubProperty,
  formatGithubAnnotations,
} from '../src/github.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const JS_FIXTURE = path.join(HERE, 'fixtures', 'js');
const CONFIG = path.join(HERE, 'fixtures', 'golden.config.json');

console.log('odd-one-out — GitHub format, escaping, and quiet mode');

{
  assert.equal(escapeGithubData('100% done'), '100%25 done');
  assert.equal(escapeGithubData('a\rb'), 'a%0Db');
  assert.equal(escapeGithubData('a\nb'), 'a%0Ab');
  assert.equal(escapeGithubData('a\r\nb'), 'a%0D%0Ab');
  console.log('  PASS  workflow-command data escapes %, CR, and LF');
}

{
  assert.equal(escapeGithubProperty('src/foo:bar.mjs'), 'src/foo%3Abar.mjs');
  assert.equal(escapeGithubProperty('a,b'), 'a%2Cb');
  assert.equal(escapeGithubProperty('100%\nfile:x,y'), '100%25%0Afile%3Ax%2Cy');
  console.log('  PASS  workflow-command properties escape %, CR, LF, colon, and comma');
}

{
  const doc = {
    runs: [{
      results: [{
        ruleId: 'odd-one-out/js/orphan',
        level: 'warning',
        message: { text: '100% unused\nnext' },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'src/foo:bar,baz.mjs' },
            region: { startLine: 12 },
          },
        }],
      }, {
        ruleId: 'odd-one-out/sql/grant',
        level: 'error',
        message: { text: 'missing grant' },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'migrations/001.sql' },
            region: { startLine: 4 },
          },
        }],
      }],
    }],
  };
  const out = formatGithubAnnotations(doc);
  const lines = out.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    '::warning file=src/foo%3Abar%2Cbaz.mjs,line=12::[odd-one-out/js/orphan] 100%25 unused%0Anext',
  );
  assert.equal(
    lines[1],
    '::error file=migrations/001.sql,line=4::[odd-one-out/sql/grant] missing grant',
  );
  console.log('  PASS  SARIF results become escaped ::warning / ::error commands');
}

{
  const r = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--format', 'github'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.ok(r.status === 0 || r.status === 1, 'unexpected exit ' + r.status + ': ' + r.stderr);
  assert.match(r.stdout, /^::(warning|error) file=.+,line=\d+::\[odd-one-out\/js\/[^\]]+\] /m);
  assert.doesNotMatch(r.stdout, /"\$schema"/);
  assert.doesNotMatch(r.stdout, /WHAT IS INCONSISTENT/);
  console.log('  PASS  CLI --format github prints workflow commands, not SARIF or text');
}

{
  const helpOut = spawnSync(process.execPath, [CLI, '--help'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
  assert.equal(helpOut.status, 0);
  assert.match(helpOut.stdout, /--format <text\|json\|sarif\|github>/);
  assert.match(helpOut.stdout, /--quiet/);
  assert.match(helpOut.stdout, /-q/);
  console.log('  PASS  --help documents --format github and --quiet / -q');
}

{
  const plain = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const quiet = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--quiet'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const short = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '-q'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(quiet.status, plain.status);
  assert.equal(short.status, plain.status);
  assert.ok(plain.stdout.includes('WHAT IS INCONSISTENT'), 'plain text run must still print the finding body');
  assert.ok(!quiet.stdout.includes('WHAT IS INCONSISTENT'), '--quiet must suppress the text report body');
  assert.ok(!short.stdout.includes('WHAT IS INCONSISTENT'), '-q must suppress the text report body');
  assert.ok(!/^Note:/m.test(quiet.stdout), '--quiet must suppress Note: chatter');
  console.log('  PASS  --quiet and -q suppress text chatter and keep the exit code');
}

{
  const sarif = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--format', 'sarif', '--quiet'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const json = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--format', 'json', '-q'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  const github = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--format', 'github', '--quiet'], {
    cwd: ROOT, encoding: 'utf8', timeout: 30000,
  });
  assert.ok(sarif.status === 0 || sarif.status === 1);
  assert.ok(json.status === 0 || json.status === 1);
  assert.ok(github.status === 0 || github.status === 1);
  const sarifDoc = JSON.parse(sarif.stdout);
  const jsonDoc = JSON.parse(json.stdout);
  assert.equal(sarifDoc.version, '2.1.0');
  assert.ok(Array.isArray(jsonDoc.findings));
  assert.match(github.stdout, /^::(warning|error) /m);
  console.log('  PASS  --quiet keeps machine-readable sarif, json, and github output');
}

{
  const snapPath = path.join(os.tmpdir(), 'ooo-quiet-snap-' + process.pid + '.json');
  try {
    const first = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--json', snapPath], {
      cwd: ROOT, encoding: 'utf8', timeout: 30000,
    });
    assert.ok(first.status === 0 || first.status === 1, 'baseline snapshot failed: ' + first.stderr);
    const quiet = spawnSync(process.execPath, [CLI, 'js', JS_FIXTURE, '--config', CONFIG, '--lang', 'en', '--json', snapPath, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', timeout: 30000,
    });
    assert.equal(quiet.status, 0, '--quiet second run should keep differential exit 0, got ' + quiet.status);
    assert.ok(!/run snapshot saved/.test(quiet.stdout), '--quiet must suppress snapshot-saved chatter');
    console.log('  PASS  --quiet still writes --json snapshots and keeps differential exit codes');
  } finally {
    fs.rmSync(snapPath, { force: true });
  }
}
