// odd-one-out — GitHub Action summary table, annotations helper, and action.yml contract.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  formatHumanSummary,
  formatStepSummaryMarkdown,
} from '../src/github.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const ACTION = path.join(ROOT, 'action.yml');
const REPORT = path.join(ROOT, 'bin', 'action-report.mjs');

console.log('odd-one-out — Action summary and annotation helper');

const sample = {
  runs: [{
    results: [{
      ruleId: 'odd-one-out/js/orphan',
      level: 'warning',
      message: { text: 'Called like a function' },
      locations: [{
        physicalLocation: {
          artifactLocation: { uri: 'page.html' },
          region: { startLine: 15 },
        },
      }],
    }],
  }],
};

{
  const md = formatStepSummaryMarkdown(sample);
  assert.match(md, /\| Rule \| Severity \| Location \| Message \|/);
  assert.match(md, /\| odd-one-out\/js\/orphan \| warning \| page\.html:15 \| Called like a function \|/);
  const empty = formatStepSummaryMarkdown({ runs: [{ results: [] }] });
  assert.match(empty, /no findings/i);
  assert.doesNotMatch(empty, /\| Rule \| Severity \| Location \| Message \|/);
  console.log('  PASS  step summary markdown lists findings or a clean pass');
}

{
  const human = formatHumanSummary(sample);
  assert.match(human, /1 finding/);
  assert.match(human, /odd-one-out\/js\/orphan/);
  assert.match(human, /page\.html:15/);
  assert.doesNotMatch(human, /"\$schema"/);
  const clean = formatHumanSummary({ runs: [{ results: [] }] });
  assert.match(clean, /no findings/i);
  console.log('  PASS  human summary is concise and never dumps SARIF JSON');
}

{
  const human = formatHumanSummary({
    runs: [{
      results: [{
        ruleId: 'odd-one-out/js/orphan',
        level: 'warning',
        message: { text: 'broken\n::error file=pwn.mjs,line=1::injected' },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'page.html\n::warning file=x,line=1::nope' },
            region: { startLine: 15 },
          },
        }],
      }],
    }],
  });
  const lines = human.trim().split('\n');
  assert.equal(lines.length, 2, 'human summary must stay one line per finding');
  assert.doesNotMatch(human, /^::(error|warning) /m);
  console.log('  PASS  human summary keeps finding text on one line');
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-action-report-'));
  const sarifPath = path.join(dir, 'out.sarif');
  const summaryPath = path.join(dir, 'step-summary.md');
  fs.writeFileSync(sarifPath, JSON.stringify(sample) + '\n');
  try {
    const r = spawnSync(process.execPath, [REPORT, '--sarif', sarifPath, '--annotations', 'true'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 15000,
      env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 finding/);
    assert.match(r.stdout, /^::warning file=page\.html,line=15::\[odd-one-out\/js\/orphan\] Called like a function$/m);
    assert.doesNotMatch(r.stdout, /"version": "2.1.0"/);
    const written = fs.readFileSync(summaryPath, 'utf8');
    assert.match(written, /\| Rule \| Severity \| Location \| Message \|/);
    console.log('  PASS  action-report writes the step summary and prints annotations');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ooo-action-clean-'));
  const sarifPath = path.join(dir, 'out.sarif');
  const summaryPath = path.join(dir, 'step-summary.md');
  fs.writeFileSync(sarifPath, JSON.stringify({ runs: [{ results: [] }] }) + '\n');
  try {
    const r = spawnSync(process.execPath, [REPORT, '--sarif', sarifPath, '--annotations', 'false'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 15000,
      env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /no findings/i);
    assert.doesNotMatch(r.stdout, /^::(warning|error) /m);
    const written = fs.readFileSync(summaryPath, 'utf8');
    assert.match(written, /no findings/i);
    console.log('  PASS  action-report records a clean pass and skips annotations when asked');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

{
  const yml = fs.readFileSync(ACTION, 'utf8');
  assert.match(yml, /annotations:/);
  assert.match(yml, /upload-sarif:/);
  assert.match(yml, /github\/codeql-action\/upload-sarif@1bd86f2fdb4b86187fa4059f16f31a3202acc9ea/);
  assert.match(yml, /# v4\.39\.4/);
  assert.doesNotMatch(yml, /\$\{\{\s*github\.action_path\s*\}\}/);
  assert.match(yml, /GITHUB_ACTION_PATH/);
  assert.match(yml, /INPUT_FORMAT" = "sarif"/);
  assert.match(yml, /action-report\.mjs/);
  assert.match(yml, /tr '\[:upper:\]' '\[:lower:\]'/);
  assert.match(yml, /REPORT_CODE/);
  assert.match(yml, /always\(\) && inputs\.upload-sarif == 'true'/);
  const runBlocks = [...yml.matchAll(/run: \|([\s\S]*?)(?=\n    - |\n*$)/g)].map((m) => m[1]);
  assert.ok(runBlocks.length >= 1, 'action.yml must keep bash run steps');
  for (const block of runBlocks) {
    assert.doesNotMatch(block, /\$\{\{\s*inputs\./, 'run: blocks must not interpolate inputs');
    assert.doesNotMatch(block, /\$\{\{\s*github\.action_path/, 'run: blocks must not interpolate github.action_path');
  }
  console.log('  PASS  action.yml avoids template injection and SARIF stdout dumps');
}

{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.5.0', 'package version must not be bumped');
  assert.ok(pkg.exports && typeof pkg.exports === 'object', 'package.json needs an exports field');
  assert.ok(pkg.files.includes('bin'));
  assert.ok(pkg.files.includes('src'));
  assert.ok(pkg.files.includes('action.yml'));
  console.log('  PASS  package.json keeps version 0.5.0 and ships a clean exports map');
}

{
  const security = fs.readFileSync(path.join(ROOT, 'SECURITY.md'), 'utf8');
  assert.match(security, /GitHub Security Advisories/);
  assert.doesNotMatch(security, /\+\d[\d\s-]{7,}/);
  const dependabot = fs.readFileSync(path.join(ROOT, '.github', 'dependabot.yml'), 'utf8');
  assert.match(dependabot, /package-ecosystem:\s*npm/);
  assert.match(dependabot, /package-ecosystem:\s*github-actions/);
  assert.match(dependabot, /interval:\s*weekly/);
  for (const file of ['ci.yml', 'action.yml', 'release.yml']) {
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', file), 'utf8');
    assert.match(wf, /^permissions:\s*\{\}/m, file + ' needs top-level permissions: {}');
    assert.match(wf, /persist-credentials:\s*false/, file + ' checkout must set persist-credentials: false');
  }
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /uses: wojnarowicz-dev\/odd-one-out@master\n/);
  assert.doesNotMatch(readme, /detector: js\n\s+path: \.\n\s+format: sarif/);
  assert.match(readme, /permissions:\s*\{\}/);
  assert.match(readme, /ubuntu-24\.04/);
  assert.match(readme, /actions\/checkout@v6/);
  assert.match(readme, /persist-credentials:\s*false/);
  assert.doesNotMatch(readme, /README\.pl\.md/);
  console.log('  PASS  SECURITY.md, Dependabot, workflows, and README follow the hygiene contract');
}
