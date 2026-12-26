// odd-one-out — deps: only a divergence may make a build red.
//
// `deps` prints three kinds of result. Two of them say, in their own words,
// that there is no convention to break: too few users of the layer, or both
// routes in common use. Neither may be counted as actionable, saved as a
// finding, or turn into exit 1.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprint } from '../src/snapshot.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'odd-one-out.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-deps-states-'));

const LAYER = `package notes.io;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
public class NoteFiles {
  public static List<String> readAllLinesOf(Path p) throws Exception { return Files.readAllLines(p); }
}
`;
const viaLayer = n => `package notes.app;
import notes.io.NoteFiles;
import java.nio.file.Path;
public class Via${n} { Object read(Path p) throws Exception { return NoteFiles.readAllLinesOf(p); } }
`;
const direct = n => `package notes.app;
import java.nio.file.Files;
import java.nio.file.Path;
public class Direct${n} { Object read(Path p) throws Exception { return Files.readAllLines(p); } }
`;

function writeProject(name, viaCount, directCount, mutate) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'NoteFiles.java'), LAYER);
  for (let i = 1; i <= viaCount; i++) fs.writeFileSync(path.join(dir, `Via${i}.java`), viaLayer(i));
  for (let i = 1; i <= directCount; i++) fs.writeFileSync(path.join(dir, `Direct${i}.java`), direct(i));
  if (mutate) mutate(dir);
  return dir;
}

function runDir(dir, json, extra = []) {
  const r = spawnSync(process.execPath, [CLI, 'deps', dir, '--lang', 'en', '--json', json, ...extra], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout, findings: JSON.parse(fs.readFileSync(json, 'utf8')).findings };
}

function run(name, viaCount, directCount, extra = [], mutate) {
  const dir = writeProject(name, viaCount, directCount, mutate);
  const json = path.join(TMP, name + '.json');
  return { ...runDir(dir, json, extra), dir, json };
}

function muteId(file) {
  return fingerprint({
    detector: 'deps',
    rule: 'java.nio.file.Files.readAllLines',
    file,
    anchor: 'notes.io.NoteFiles',
  });
}

console.log('odd-one-out — deps states');
try {
  const few = run('too-little', 1, 2);
  assert.match(few.out, /TOO_LITTLE — Files\.readAllLines/);
  assert.match(few.out, /What follows are NOT deviations/);
  assert.match(few.out, /actionable=0 .*notApplicable=1 /);
  assert.equal(few.status, 0);
  assert.equal(few.findings.length, 0);
  console.log('  PASS  too little data is shown, not counted, exit 0');

  const both = run('migration', 3, 5);
  assert.match(both.out, /MIGRATION — Files\.readAllLines/);
  assert.match(both.out, /actionable=0 .*notApplicable=1 /);
  assert.equal(both.status, 0);
  assert.equal(both.findings.length, 0);
  console.log('  PASS  a migration in progress is shown, not counted, exit 0');

  const real = run('divergence', 6, 2);
  assert.match(real.out, /DIVERGENCE — Files\.readAllLines/);
  assert.match(real.out, /actionable=2 /);
  assert.equal(real.status, 1);
  assert.equal(real.findings.length, 2);
  console.log('  PASS  a real divergence still counts every bypassing class, exit 1');

  const again = runDir(few.dir, few.json);
  assert.doesNotMatch(again.out, /## \[\d+\] TOO_LITTLE/);
  assert.doesNotMatch(again.out, /What follows are NOT deviations/);
  assert.match(again.out, /No divergence at these thresholds\./);
  assert.equal(again.status, 0);
  console.log('  PASS  a differential run does not promise hidden non-divergence states');

  const mutedComment = run('muted-comment', 1, 2, [], dir => {
    for (const n of [1, 2]) {
      const file = path.join(dir, `Direct${n}.java`);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
        'return Files.readAllLines(p);',
        'return Files.readAllLines(p); // odd-one-out: ok — deliberate'));
    }
  });
  assert.doesNotMatch(mutedComment.out, /## \[\d+\] TOO_LITTLE/);
  assert.doesNotMatch(mutedComment.out, /What follows are NOT deviations/);
  assert.match(mutedComment.out, /muted by comment: 2/);
  assert.match(mutedComment.out, /too little data=1/);
  assert.match(mutedComment.out, /actionable=0 .*notApplicable=1 /);
  assert.equal(mutedComment.status, 0);
  console.log('  PASS  a comment mute still hides a too-little state');

  const muteCfg = path.join(TMP, 'mute-config.json');
  fs.writeFileSync(muteCfg, JSON.stringify({
    mute: [muteId('Direct1.java'), muteId('Direct2.java')],
  }));
  const mutedConfig = run('muted-config', 1, 2, ['--config', muteCfg]);
  assert.doesNotMatch(mutedConfig.out, /## \[\d+\] TOO_LITTLE/);
  assert.doesNotMatch(mutedConfig.out, /What follows are NOT deviations/);
  assert.match(mutedConfig.out, /muted by config file: 2/);
  assert.match(mutedConfig.out, /too little data=1/);
  assert.equal(mutedConfig.status, 0);
  console.log('  PASS  a config mute still hides a too-little state');

  const mutedAll = runDir(mutedConfig.dir, mutedConfig.json, ['--config', muteCfg, '--all']);
  assert.doesNotMatch(mutedAll.out, /## \[\d+\] TOO_LITTLE/);
  assert.equal(mutedAll.status, 0);
  console.log('  PASS  --all does not bring a muted non-divergence state back');

  const topZero = run('top-zero', 1, 2, ['--top', '0']);
  assert.doesNotMatch(topZero.out, /## \[\d+\] TOO_LITTLE/);
  assert.doesNotMatch(topZero.out, /What follows are NOT deviations/);
  assert.match(topZero.out, /No divergence at these thresholds\./);
  assert.equal(topZero.status, 0);
  console.log('  PASS  --top 0 does not promise states the report will not print');
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
