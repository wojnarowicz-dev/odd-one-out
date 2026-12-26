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

function run(name, viaCount, directCount) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'NoteFiles.java'), LAYER);
  for (let i = 1; i <= viaCount; i++) fs.writeFileSync(path.join(dir, `Via${i}.java`), viaLayer(i));
  for (let i = 1; i <= directCount; i++) fs.writeFileSync(path.join(dir, `Direct${i}.java`), direct(i));
  const json = path.join(TMP, name + '.json');
  const r = spawnSync(process.execPath, [CLI, 'deps', dir, '--lang', 'en', '--json', json], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout, findings: JSON.parse(fs.readFileSync(json, 'utf8')).findings };
}

console.log('odd-one-out — deps states');
try {
  const few = run('too-little', 1, 2);
  assert.match(few.out, /TOO_LITTLE — Files\.readAllLines/);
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
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
