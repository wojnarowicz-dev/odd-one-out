// odd-one-out — SARIF 2.1.0 output builder (zero external dependencies).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

/**
 * @typedef {import('./types.mjs').Finding} Finding
 * @typedef {import('./types.mjs').SarifLog} SarifLog
 * @typedef {import('./types.mjs').SarifResult} SarifResult
 * @typedef {import('./types.mjs').SarifRun} SarifRun
 */

const require = createRequire(import.meta.url);
const PKG = require('../package.json');

export const SARIF_SCHEMA = 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json';
export const INFO_URI = 'https://github.com/wojnarowicz-dev/odd-one-out';
export const REFERENCE_URI = INFO_URI + '/blob/master/docs/reference.md';

const RULE_HELP_ANCHORS = new Set([
  'sierota',
  'orphan',
  'revoke-bez-grant-execute',
  'martwy-wpis-dependencyManagement',
  'wpis-nieobecny-w-drzewie',
]);

/**
 * @param {string} detector
 * @param {string} ruleName
 * @returns {string}
 */
function helpAnchor(detector, ruleName) {
  if (RULE_HELP_ANCHORS.has(ruleName)) return ruleName;
  return 'detector-' + detector;
}

/**
 * @param {string} ruleId
 * @param {string} file
 * @param {number} line
 * @param {string | undefined} anchor
 * @returns {string}
 */
function fingerprintOf(ruleId, file, line, anchor) {
  return crypto.createHash('sha256')
    .update([ruleId, file, String(line || 1), anchor || ''].join('\x1f'))
    .digest('hex')
    .slice(0, 16);
}

/**
 * @param {string} p
 * @returns {boolean}
 */
function existingFile(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {string} filePath
 * @param {string | undefined} rootDir
 * @returns {string}
 */
function resolveFindingAbs(filePath, rootDir) {
  if (!filePath) return '';
  if (path.isAbsolute(filePath)) return filePath;

  const fromCwd = path.resolve(process.cwd(), filePath);
  let rootBase = rootDir || process.cwd();
  try {
    if (rootDir && fs.existsSync(rootDir) && fs.statSync(rootDir).isFile()) {
      // The pom detector stores the POM file itself as snapshot.root.
      if (path.resolve(filePath) === path.resolve(rootDir) || path.resolve(process.cwd(), filePath) === path.resolve(rootDir)) {
        return path.resolve(rootDir);
      }
      rootBase = path.dirname(rootDir);
    }
  } catch { /* keep rootBase */ }

  const fromRoot = path.resolve(rootBase, filePath);
  const cwdHit = existingFile(fromCwd);
  const rootHit = existingFile(fromRoot);
  if (rootHit) return fromRoot;
  if (cwdHit) return fromCwd;
  return fromRoot;
}

/**
 * @param {string} filePath
 * @param {string | undefined} rootDir
 * @param {string | undefined} baseDir
 * @returns {string}
 */
function toRelativeUri(filePath, rootDir, baseDir) {
  if (!filePath) return '';
  const abs = resolveFindingAbs(filePath, rootDir);
  const rel = path.relative(baseDir || process.cwd(), abs);
  return rel.split(path.sep).join('/');
}

/**
 * Incomplete-scan notes printed by a detector on stdout.
 * @param {string | null | undefined} stdout
 * @returns {string[]}
 */
export function notesFromDetectorStdout(stdout) {
  /** @type {string[]} */
  const notes = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    if (/^(Note:|Uwaga:)/.test(text) || /parse errors in:|bledy parsowania w:/.test(text)) {
      notes.push(text);
    }
  }
  return notes;
}

/**
 * Build a valid SARIF 2.1.0 document from an odd-one-out snapshot.
 *
 * @param {{ detector?: string, root?: string, findings?: Finding[] }} [snapshot]
 * @param {{ version?: string, baseDir?: string, notifications?: string[] }} [opts]
 * @returns {SarifLog}
 */
export function buildSarif(snapshot = {}, opts = {}) {
  const version = opts.version || PKG.version;
  const detector = snapshot.detector || 'scan';
  const rootDir = snapshot.root ? path.resolve(snapshot.root) : process.cwd();
  const baseDir = opts.baseDir ? path.resolve(opts.baseDir) : process.cwd();
  const findings = Array.isArray(snapshot.findings) ? snapshot.findings : [];
  const notifications = Array.isArray(opts.notifications) ? opts.notifications.filter(Boolean) : [];

  /** @type {Array<{ id: string, name: string, short: string, full: string, help: string, markdown: string, helpUri: string, tags: string[], securitySeverity: string, level: string }>} */
  const usedRules = [];
  /** @type {Map<string, number>} */
  const ruleIndexById = new Map();

  const results = findings.map((f) => {
    const det = f.detector || detector;
    const ruleName = f.rule || 'deviation';
    const ruleId = 'odd-one-out/' + det + '/' + ruleName;
    if (!ruleIndexById.has(ruleId)) {
      ruleIndexById.set(ruleId, usedRules.length);
      const short = 'Convention deviation detected by ' + det + ' (' + ruleName + ').';
      const full = 'This site deviates from the dominant convention observed across sibling code in the same repository (' + det + ' / ' + ruleName + ').';
      usedRules.push({
        id: ruleId,
        name: (det + '_' + ruleName).replace(/[^a-zA-Z0-9_]/g, '_'),
        short,
        full,
        help: full + ' Review the cited location and restore the surrounding convention, or record a deliberate exception.',
        markdown: '**' + ruleId + '**\n\n' + full + '\n\nReview the cited location and restore the surrounding convention, or record a deliberate exception.',
        helpUri: REFERENCE_URI + '#' + helpAnchor(det, ruleName),
        tags: ['convention', det, ruleName],
        securitySeverity: '4.0',
        level: 'warning',
      });
    }
    const line = Math.max(1, Number(f.line) || 1);
    const uri = toRelativeUri(f.file || '', rootDir, baseDir);
    const msg = f.label || (det + '/' + ruleName + (f.anchor ? ': ' + f.anchor : ''));
    /** @type {SarifResult} */
    const entry = {
      ruleId,
      ruleIndex: ruleIndexById.get(ruleId),
      level: 'warning',
      message: { text: msg },
      partialFingerprints: {
        oddOneOutKey: f.id || fingerprintOf(ruleId, uri, line, f.anchor),
      },
    };
    if (uri) {
      entry.locations = [{
        physicalLocation: {
          artifactLocation: { uri },
          region: { startLine: line },
        },
      }];
    }
    return entry;
  });

  /** @type {SarifRun} */
  const run = {
    tool: {
      driver: {
        name: 'odd-one-out',
        version,
        informationUri: INFO_URI,
        rules: usedRules.map((r) => ({
          id: r.id,
          name: r.name,
          shortDescription: { text: r.short },
          fullDescription: { text: r.full },
          helpUri: r.helpUri,
          help: { text: r.help, markdown: r.markdown },
          defaultConfiguration: { level: r.level },
          properties: {
            'security-severity': r.securitySeverity,
            tags: r.tags,
            precision: 'high',
          },
        })),
      },
    },
    results,
  };
  if (notifications.length) {
    run.invocations = [{
      executionSuccessful: true,
      toolExecutionNotifications: notifications.map((text) => ({
        level: 'warning',
        message: { text },
      })),
    }];
  }

  return {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs: [run],
  };
}
