#!/usr/bin/env node
// odd-one-out — write the Action step summary and optional PR annotations.
import fs from 'node:fs';
import { valueOf } from '../src/args.mjs';
import { errorMessage, isRecord } from '../src/errors.mjs';
import {
  formatGithubAnnotations,
  formatHumanSummary,
  formatStepSummaryMarkdown,
} from '../src/github.mjs';

const argv = process.argv.slice(2);
const sarifPath = valueOf(argv, 'sarif');
const annotations = String(valueOf(argv, 'annotations', 'true') ?? 'true').toLowerCase() !== 'false';
const human = String(valueOf(argv, 'human', 'true') ?? 'true').toLowerCase() !== 'false';

if (!sarifPath) {
  process.stderr.write('action-report needs --sarif <file>\n');
  process.exit(2);
}

/** @type {unknown} */
let doc;
try {
  /** @type {unknown} */
  const parsed = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
  if (!isRecord(parsed)) throw new Error('SARIF document is not an object');
  doc = parsed;
} catch (err) {
  process.stderr.write('Failed to read SARIF file "' + sarifPath + '": ' + errorMessage(err) + '\n');
  process.exit(2);
}

if (human) process.stdout.write(formatHumanSummary(doc));
if (annotations) process.stdout.write(formatGithubAnnotations(doc));

const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  fs.appendFileSync(summaryFile, formatStepSummaryMarkdown(doc), 'utf8');
}
