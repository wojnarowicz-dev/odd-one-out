// odd-one-out — execute the composite Action run step the way a workflow does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const ACTION = path.join(ROOT, 'action.yml');
const JS_FIXTURE = path.join(HERE, 'fixtures', 'js', 'page.html');

console.log('odd-one-out — Action run-step contract');

function actionRunScript() {
  const yml = fs.readFileSync(ACTION, 'utf8');
  const start = yml.indexOf('    - name: Run odd-one-out');
  assert.ok(start >= 0, 'action.yml must keep the Run odd-one-out step');
  const runAt = yml.indexOf('      run: |', start);
  assert.ok(runAt >= 0, 'Run odd-one-out must keep a bash script');
  const after = yml.slice(runAt + '      run: |\n'.length);
  const lines = [];
  for (const line of after.split('\n')) {
    if (line.startsWith('        ')) lines.push(line.slice(8));
    else if (line.trim() === '') lines.push('');
    else break;
  }
  return lines.join('\n');
}

function parseOutputs(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    out[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return out;
}

function runAction(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-action-run-'));
  const outputFile = path.join(dir, 'github-output');
  const summaryFile = path.join(dir, 'step-summary.md');
  const sarifFile = Object.prototype.hasOwnProperty.call(overrides, 'sarifFile')
    ? overrides.sarifFile
    : path.join(dir, 'odd-one-out.sarif');
  fs.writeFileSync(outputFile, '');
  fs.writeFileSync(summaryFile, '');
  const sampleDir = path.join(dir, 'sample');
  fs.mkdirSync(sampleDir);
  fs.copyFileSync(JS_FIXTURE, path.join(sampleDir, 'page.html'));
  const env = {
    ...process.env,
    GITHUB_ACTION_PATH: ROOT,
    GITHUB_OUTPUT: outputFile,
    GITHUB_STEP_SUMMARY: summaryFile,
    RUNNER_TEMP: dir,
    INPUT_DETECTOR: overrides.detector || 'js',
    INPUT_PATH: overrides.path || sampleDir,
    INPUT_FORMAT: overrides.format || 'sarif',
    INPUT_SARIF_FILE: sarifFile,
    INPUT_FAIL_ON_FINDINGS: overrides.failOnFindings || 'false',
    INPUT_ANNOTATIONS: overrides.annotations || 'true',
  };
  const r = spawnSync('bash', ['-c', actionRunScript()], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
    env,
  });
  return {
    dir,
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    outputs: parseOutputs(outputFile),
    summary: fs.readFileSync(summaryFile, 'utf8'),
    sarifFile,
    leftover: fs.readdirSync(dir),
  };
}

{
  const yml = fs.readFileSync(ACTION, 'utf8');
  assert.match(yml, /sarif-ready:/);
  assert.match(yml, /steps\.run\.outputs\.sarif_ready/);
  assert.match(
    yml,
    /always\(\) && inputs\.upload-sarif == 'true' && steps\.run\.outputs\.sarif_ready == 'true'/,
  );
  console.log('  PASS  upload-sarif is gated on a fresh sarif-ready output');
}

{
  const failed = runAction({
    path: path.join(ROOT, 'no-such-scan-root'),
    failOnFindings: 'true',
  });
  try {
    assert.equal(failed.status, 2, 'missing path must exit 2, got ' + failed.status + ' stderr=' + failed.stderr);
    assert.equal(failed.outputs.sarif_ready, 'false');
    const yml = fs.readFileSync(ACTION, 'utf8');
    const uploadIf = /if: \$\{\{ always\(\) && inputs\.upload-sarif == 'true'(.*)\}\}/.exec(yml);
    assert.ok(uploadIf, 'upload step must keep an always() upload-sarif gate');
    const wouldUpload = failed.outputs.sarif_ready === 'true';
    assert.equal(wouldUpload, false, 'exit 2 must skip SARIF upload');
    console.log('  PASS  exit 2 leaves sarif_ready=false so upload-sarif is skipped');
  } finally {
    fs.rmSync(failed.dir, { recursive: true, force: true });
  }
}

{
  const found = runAction({ failOnFindings: 'false' });
  try {
    assert.ok(found.status === 0 || found.status === 1, 'finding scan failed: ' + found.status + ' ' + found.stderr);
    assert.equal(found.outputs.findings_count, '1');
    assert.equal(found.outputs.sarif_ready, 'true');
    assert.ok(fs.existsSync(found.sarifFile), 'named SARIF file must remain after the scan');
    console.log('  PASS  a scan with findings sets sarif_ready=true');
  } finally {
    fs.rmSync(found.dir, { recursive: true, force: true });
  }
}

{
  const empty = runAction({ sarifFile: '', failOnFindings: 'false' });
  try {
    assert.ok(empty.status === 0 || empty.status === 1, 'empty sarif-file must not break the run: exit ' + empty.status + ' stderr=' + empty.stderr);
    assert.equal(empty.outputs.findings_count, '1');
    assert.equal(empty.outputs.sarif_ready, 'false');
    assert.match(empty.summary, /\| Rule \| Severity \| Location \| Message \|/);
    const leaked = empty.leftover.filter((name) => name.startsWith('odd-one-out-sarif.') || name.endsWith('.sarif'));
    assert.equal(leaked.length, 0, 'temp SARIF leaked: ' + leaked.join(', '));
    console.log('  PASS  empty sarif-file still counts findings, writes the summary, and deletes the temp file');
  } finally {
    fs.rmSync(empty.dir, { recursive: true, force: true });
  }
}

{
  const jsonRun = runAction({ format: 'json', failOnFindings: 'false', annotations: 'true' });
  try {
    assert.ok(jsonRun.status === 0 || jsonRun.status === 1, 'json format failed: ' + jsonRun.status + ' ' + jsonRun.stderr);
    const parsed = JSON.parse(jsonRun.stdout);
    assert.ok(Array.isArray(parsed.findings), 'format json stdout must be the snapshot JSON');
    assert.doesNotMatch(jsonRun.stdout, /^::(warning|error) /m);
    console.log('  PASS  format json stdout parses cleanly with JSON.parse');
  } finally {
    fs.rmSync(jsonRun.dir, { recursive: true, force: true });
  }
}

{
  const textRun = runAction({ format: 'text', failOnFindings: 'false', annotations: 'true' });
  try {
    assert.ok(textRun.status === 0 || textRun.status === 1, 'text format failed: ' + textRun.status + ' ' + textRun.stderr);
    assert.match(textRun.stdout, /^::warning /m);
    console.log('  PASS  format text still prints workflow annotations');
  } finally {
    fs.rmSync(textRun.dir, { recursive: true, force: true });
  }
}
