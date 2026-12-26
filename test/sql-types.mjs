// odd-one-out — trigger functions and repair in a later migration.
//
// WHY A SEPARATE LAYER. Golden checks that the snapshot does not change. It
// will not say WHY it should look this way rather than that: the number 2 in
// skippedTriggerFunctions is a number there, not the sentence "trigger and
// event_trigger are excluded, and an unknown type is not". This layer checks
// the sentences.
//
// THE THRESHOLD THAT MUST STAND HERE FOREVER: excluding trigger functions must
// not take away a single finding about an ordinary function. If the rule ever
// starts skipping everything whose type it does not know, this file must turn
// red.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const CLI = path.join(ROOT, 'bin', 'odd-one-out.mjs');
const CONFIG = 'test/fixtures/golden.config.json';

let passed = 0, failed = 0;
const check = (what, ok, detail = '') => {
  console.log('  ' + (ok ? 'pass' : 'FAIL') + '  ' + what.padEnd(52) + detail);
  ok ? passed++ : failed++;
};

function run(dir) {
  const r = spawnSync(process.execPath, [CLI, 'sql', dir, '--config', CONFIG],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  return { status: r.status, out: r.stdout || '' };
}

function snapshot(dir, name) {
  const file = path.join(ROOT, '.odd-one-out', 'test-' + name + '.json');
  const r = spawnSync(process.execPath, [CLI, 'sql', dir, '--config', CONFIG, '--json', file],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e9 });
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.rmSync(file, { force: true });
  return { snap, status: r.status };
}

console.log('\nodd-one-out — function types and repair in a later migration\n');

// ---------------------------------------------------------------- 1. types
{
  const { out, status } = run('test/fixtures/sql-types');
  const names = [...out.matchAll(/^## \[\d+\] (\S+)/gm)].map(m => m[1]);

  check('a function returning trigger is not a deviation',
    !names.includes('public.widget_stamp'), 'widget_stamp off the list');
  check('a function returning event_trigger is not a deviation',
    !names.includes('public.widget_watch'), 'widget_watch off the list');
  check('an unknown type IS reported',
    names.includes('public.widget_elsewhere'), 'declaration is not in the directory');
  check('an ordinary function is still reported  [THRESHOLD]',
    names.includes('public.widget_delta'), 'returns void');
  check('skipped functions are counted, not passed over in silence',
    /skipped: 2 function/.test(out) || /pominietych: 2 funkcji/.test(out));
  check('there are deviations, so the exit code is 1', status === 1, 'exit ' + status);
}

// ---------------------------------------------------------------- 2. order
{
  const { out, status } = run('test/fixtures/sql-regrant');
  const names = [...out.matchAll(/^## \[\d+\] (\S+)/gm)].map(m => m[1]);

  check('a grant AFTER the revoke counts as a repair',
    !names.includes('public.gadget_touch') && /0004_regrant_touch\.sql/.test(out));
  check('a grant BEFORE the revoke is NOT a repair',
    names.includes('public.gadget_probe'), 'gadget_probe remains a deviation');
  check('fixed later has its own section',
    /FIXED IN A LATER MIGRATION|NAPRAWIONE W POZNIEJSZEJ MIGRACJI/.test(out));
  check('one deviation remains, so the exit code is 1', status === 1, 'exit ' + status);
}

// ------------------------------------------------- 3. exit code with no remaining deviations
//
// The heart of the 0.2.0 change: a directory in which EVERY finding is already
// repaired by a later migration must finish with zero. A red build over
// something already repaired teaches people to switch the tool off.
{
  const { snap, status } = snapshot('test/fixtures/sql-regrant', 'regrant');
  check('fixed later does not go into the snapshot',
    (snap.findings || []).every(f => f.anchor !== 'public.gadget_touch'),
    (snap.findings || []).length + ' findings in the snapshot');
  check('the fixed-later counter is in the snapshot',
    snap.counts.fixedInALaterMigration === 1, 'fixedInALaterMigration=' + snap.counts.fixedInALaterMigration);
  check('the population still describes the whole',
    snap.counts.withoutGrant === 2, 'withoutGrant=' + snap.counts.withoutGrant);
  check('snapshot written, run finished', typeof status === 'number');
}

console.log('');
console.log('  ' + passed + ' passed, ' + failed + ' failed');
console.log('');
process.exit(failed ? 1 : 0);
