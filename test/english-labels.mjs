// odd-one-out — an English run prints and stores English.
//
// The headings go through src/lang.mjs, but the labels saved in snapshots, and
// copied from there into SARIF and code scanning, are plain strings in the
// detectors. This runs each one on its fixture and looks for Polish in both.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'odd-one-out.mjs');
const CONFIG = path.join(HERE, 'fixtures', 'golden.config.json');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-labels-'));
const POLISH = /\b(klas przez|bezposrednio|wprost|zamiast|wolane|nigdzie|przypina|wersje|zadeklarowany|w drzewie|migracji|bez grant)\b/i;

const RUNS = [
  ['js', [path.join(HERE, 'fixtures', 'js')]],
  ['deps', [path.join(HERE, 'fixtures', 'deps')]],
  ['sql', [path.join(HERE, 'fixtures', 'sql')]],
  ['pom', ['--pom', path.join(HERE, 'fixtures', 'pom', 'pom.xml'),
    '--tree', path.join(HERE, 'fixtures', 'pom', 'deptree.txt')]],
];

console.log('odd-one-out — English labels');
try {
  for (const [detector, args] of RUNS) {
    const json = path.join(TMP, detector + '.json');
    const r = spawnSync(process.execPath, [CLI, detector, ...args, '--lang', 'en', '--config', CONFIG, '--json', json],
      { encoding: 'utf8' });
    const labels = JSON.parse(fs.readFileSync(json, 'utf8')).findings.map(f => f.label);
    assert.ok(labels.length > 0, detector + ': the fixture must report something');
    for (const line of [...labels, ...r.stdout.split('\n').filter(l => l.startsWith('## '))])
      assert.doesNotMatch(line, POLISH, detector + ': ' + line);
    console.log('  PASS  ' + detector + ' — ' + labels.length + ' label(s)');
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
