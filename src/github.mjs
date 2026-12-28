// odd-one-out — GitHub Actions workflow commands and step summaries.
//
// Workflow commands are a machine protocol. A raw `%`, newline, colon or comma
// in a path or message would otherwise split the command or be eaten by the
// runner, so every value is escaped before it is printed.

/**
 * @typedef {import('./types.mjs').SarifLog} SarifLog
 * @typedef {import('./types.mjs').SarifResult} SarifResult
 */

/**
 * @param {unknown} doc
 * @returns {SarifResult[]}
 */
function resultsOf(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !('runs' in doc) || !Array.isArray(doc.runs)) return [];
  const run = doc.runs[0];
  if (!run || typeof run !== 'object' || !('results' in run) || !Array.isArray(run.results)) return [];
  /** @type {SarifResult[]} */
  const results = [];
  for (const item of run.results) {
    if (item && typeof item === 'object' && !Array.isArray(item)) results.push(item);
  }
  return results;
}

/**
 * @param {SarifResult | undefined} result
 * @returns {{ uri: string, line: number }}
 */
function locationOf(result) {
  const loc = result && Array.isArray(result.locations) ? result.locations[0] : null;
  const phys = loc && loc.physicalLocation ? loc.physicalLocation : {};
  const uri = phys.artifactLocation && phys.artifactLocation.uri ? String(phys.artifactLocation.uri) : '';
  const line = phys.region && phys.region.startLine ? Number(phys.region.startLine) : 1;
  return { uri, line: Number.isFinite(line) && line > 0 ? line : 1 };
}

/**
 * @param {string | undefined} level
 * @returns {'error' | 'notice' | 'warning'}
 */
function commandFor(level) {
  if (level === 'error') return 'error';
  if (level === 'note' || level === 'none') return 'notice';
  return 'warning';
}

/**
 * Escape a workflow-command message: %, CR, LF.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeGithubData(value) {
  return String(value ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

/**
 * Escape a workflow-command property: data rules, plus `:` and `,`.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeGithubProperty(value) {
  return escapeGithubData(value)
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function oneLine(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ');
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function markdownCell(value) {
  return oneLine(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, '&#96;')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|');
}

/**
 * GitHub workflow commands for every SARIF result, one per line.
 * @param {unknown} doc
 * @returns {string}
 */
export function formatGithubAnnotations(doc) {
  /** @type {string[]} */
  const lines = [];
  for (const result of resultsOf(doc)) {
    const ruleId = result.ruleId || 'odd-one-out';
    const { uri, line } = locationOf(result);
    const message = '[' + ruleId + '] ' + ((result.message && result.message.text) || '');
    const props = [];
    if (uri) props.push('file=' + escapeGithubProperty(uri));
    props.push('line=' + escapeGithubProperty(String(line)));
    lines.push('::' + commandFor(result.level) + ' ' + props.join(',') + '::' + escapeGithubData(message));
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

/**
 * Concise stdout summary. Never includes the SARIF document itself.
 * @param {unknown} doc
 * @returns {string}
 */
export function formatHumanSummary(doc) {
  const results = resultsOf(doc);
  if (results.length === 0) return 'odd-one-out: no findings\n';
  const lines = ['odd-one-out: ' + results.length + ' finding' + (results.length === 1 ? '' : 's')];
  for (const result of results) {
    const { uri, line } = locationOf(result);
    const where = uri ? oneLine(uri) + ':' + line : 'line ' + line;
    lines.push('  ' + oneLine(result.level || 'warning') + '  ' + oneLine(result.ruleId || '') + '  ' + where + '  ' + oneLine((result.message && result.message.text) || ''));
  }
  return lines.join('\n') + '\n';
}

/**
 * Markdown table for $GITHUB_STEP_SUMMARY, or a clean pass when empty.
 * @param {unknown} doc
 * @returns {string}
 */
export function formatStepSummaryMarkdown(doc) {
  const results = resultsOf(doc);
  if (results.length === 0) {
    return '## odd-one-out\n\nNo findings.\n';
  }
  /** @type {string[]} */
  const rows = [
    '## odd-one-out',
    '',
    '| Rule | Severity | Location | Message |',
    '| --- | --- | --- | --- |',
  ];
  const limit = 50;
  const shown = results.slice(0, limit);
  for (const result of shown) {
    const { uri, line } = locationOf(result);
    const where = uri ? uri + ':' + line : String(line);
    rows.push('| ' + [
      markdownCell(result.ruleId || ''),
      markdownCell(result.level || 'warning'),
      markdownCell(where),
      markdownCell((result.message && result.message.text) || ''),
    ].join(' | ') + ' |');
  }
  const extra = results.length - shown.length;
  if (extra === 1) rows.push('', '...and 1 more finding');
  else if (extra > 1) rows.push('', '...and ' + extra + ' more findings');
  return rows.join('\n') + '\n';
}
