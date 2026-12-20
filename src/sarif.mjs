// odd-one-out — SARIF 2.1.0 output builder (zero external dependencies).
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PKG = require('../package.json');

export const SARIF_SCHEMA = 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json';
export const INFO_URI = 'https://github.com/wojnarowicz-dev/odd-one-out';

function fingerprintOf(ruleId, file, line, anchor) {
  return crypto.createHash('sha256')
    .update([ruleId, file, String(line || 1), anchor || ''].join('\x1f'))
    .digest('hex')
    .slice(0, 16);
}

function toRelativeUri(filePath, rootDir, baseDir) {
  if (!filePath) return '';
  const abs = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(rootDir || process.cwd(), filePath);
  const rel = path.relative(baseDir || process.cwd(), abs);
  return rel.split(path.sep).join('/');
}

/**
 * Build a valid SARIF 2.1.0 document from an odd-one-out snapshot.
 *
 * @param {{ detector?: string, root?: string, findings?: Array<object> }} snapshot
 * @param {{ version?: string, baseDir?: string }} [opts]
 */
export function buildSarif(snapshot = {}, opts = {}) {
  const version = opts.version || PKG.version;
  const detector = snapshot.detector || 'scan';
  const rootDir = snapshot.root ? path.resolve(snapshot.root) : process.cwd();
  const baseDir = opts.baseDir ? path.resolve(opts.baseDir) : process.cwd();
  const findings = Array.isArray(snapshot.findings) ? snapshot.findings : [];

  const usedRules = [];
  const ruleIndexById = new Map();

  const results = findings.map((f) => {
    const det = f.detector || detector;
    const ruleName = f.rule || 'deviation';
    const ruleId = 'odd-one-out/' + det + '/' + ruleName;
    if (!ruleIndexById.has(ruleId)) {
      ruleIndexById.set(ruleId, usedRules.length);
      usedRules.push({
        id: ruleId,
        name: (det + '_' + ruleName).replace(/[^a-zA-Z0-9_]/g, '_'),
        short: 'Convention deviation detected by ' + det + ' (' + ruleName + ').',
        full: 'This site deviates from the dominant convention observed across sibling code in the same repository (' + det + ' / ' + ruleName + ').',
        level: 'warning',
      });
    }
    const line = Math.max(1, Number(f.line) || 1);
    const uri = toRelativeUri(f.file || '', rootDir, baseDir);
    const msg = f.label || (det + '/' + ruleName + (f.anchor ? ': ' + f.anchor : ''));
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

  return {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs: [{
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
            defaultConfiguration: { level: r.level },
          })),
        },
      },
      results,
    }],
  };
}
