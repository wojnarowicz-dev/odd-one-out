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

function findingDoc(count, messageFor) {
  return {
    runs: [{
      results: Array.from({ length: count }, (_, i) => ({
        ruleId: 'odd-one-out/js/orphan',
        level: 'warning',
        message: { text: messageFor ? messageFor(i) : ('finding ' + (i + 1)) },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'page.html' },
            region: { startLine: i + 1 },
          },
        }],
      })),
    }],
  };
}

{
  const md50 = formatStepSummaryMarkdown(findingDoc(50));
  const rows50 = md50.split('\n').filter((line) => line.startsWith('| odd-one-out/'));
  assert.equal(rows50.length, 50, '50 findings must render 50 table rows');
  assert.doesNotMatch(md50, /more finding/);
  console.log('  PASS  step summary with 50 findings has no overflow note');
}

{
  const md51 = formatStepSummaryMarkdown(findingDoc(51));
  const rows51 = md51.split('\n').filter((line) => line.startsWith('| odd-one-out/'));
  assert.equal(rows51.length, 50, '51 findings must still render 50 table rows');
  assert.match(md51, /\.\.\.and 1 more finding$/m);
  assert.doesNotMatch(md51, /more findings/);
  console.log('  PASS  step summary with 51 findings notes 1 more finding');
}

{
  const md52 = formatStepSummaryMarkdown(findingDoc(52));
  const rows52 = md52.split('\n').filter((line) => line.startsWith('| odd-one-out/'));
  assert.equal(rows52.length, 50, '52 findings must still render 50 table rows');
  assert.match(md52, /\.\.\.and 2 more findings$/m);
  console.log('  PASS  step summary with 52 findings notes 2 more findings');
}

{
  const md = formatStepSummaryMarkdown({
    runs: [{
      results: [{
        ruleId: 'odd-one-out/js/orphan',
        level: 'warning',
        message: { text: 'use <x> & `code` \\ path | pipe\nnext' },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: 'a<b>.html' },
            region: { startLine: 3 },
          },
        }],
      }],
    }],
  });
  assert.match(md, /a&lt;b&gt;\.html:3/);
  assert.match(md, /use &lt;x&gt; &amp; &#96;code&#96; \\\\ path \\| pipe next/);
  assert.doesNotMatch(md, /<x>/);
  assert.doesNotMatch(md, /`code`/);
  console.log('  PASS  step summary escapes HTML, backticks, backslashes, and pipes');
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
  assert.match(yml, /github\/codeql-action\/upload-sarif@536ab0cf61cdc964bbc218ac93b5274e7c297b2c/);
  assert.match(yml, /# v4\.39\.7/);
  assert.doesNotMatch(yml, /\$\{\{\s*github\.action_path\s*\}\}/);
  assert.match(yml, /GITHUB_ACTION_PATH/);
  assert.match(yml, /INPUT_FORMAT" = "sarif"/);
  assert.match(yml, /action-report\.mjs/);
  assert.match(yml, /tr '\[:upper:\]' '\[:lower:\]'/);
  assert.match(yml, /REPORT_CODE/);
  assert.match(yml, /always\(\) && inputs\.upload-sarif == 'true' && steps\.run\.outputs\.sarif_ready == 'true'/);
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
  assert.match(readme, /actions\/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6\.1\.0/);
  assert.match(readme, /upload-sarif: true/);
  assert.match(readme, /security-events: write/);
  assert.match(readme, /persist-credentials:\s*false/);
  assert.doesNotMatch(readme, /README\.pl\.md/);
  console.log('  PASS  SECURITY.md, Dependabot, workflows, and README follow the hygiene contract');
}
