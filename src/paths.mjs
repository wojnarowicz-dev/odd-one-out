// odd-one-out — path normalisation and JS test/fixture matching.
//
// Windows and POSIX paths must hit the same exclusion rules. Matchers run on
// a `/`-separated relative path, lowercased, with no leading `./`. A naive
// `.includes('test')` would hide `latest.js`, `contest.mjs` and `attest.ts`.

/** Directory names that hold tests, fixtures, or snapshots — whole segments only. */
export const JS_TEST_DIR = /(^|\/)(__tests__|__fixtures__|fixtures?|testdata|tests?|spec|__snapshots__)(\/|$)/i;

/** Co-located test files: `foo.test.js`, `bar.spec.ts`, not `latest.js`. */
export const JS_TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;

/**
 * `/`-separated path with no leading `./`.
 * @param {unknown} p
 * @returns {string}
 */
export function normalizeRel(p) {
  return String(p).replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Case-insensitive form used by exclusion and discovery matchers.
 * @param {unknown} p
 * @returns {string}
 */
export function normalizeMatch(p) {
  return normalizeRel(p).toLowerCase();
}

/**
 * True when a JS scan should skip this path as test or fixture material.
 * @param {unknown} p
 * @returns {boolean}
 */
export function isJsTestPath(p) {
  const s = normalizeRel(p);
  return JS_TEST_DIR.test(s) || JS_TEST_FILE.test(s);
}

/**
 * Quote a path for PowerShell copy-paste when it contains spaces.
 * @param {string} p
 * @returns {string}
 */
export function quotePath(p) {
  const s = normalizeRel(p);
  if (!/\s/.test(s)) return s;
  return "'" + s.replace(/'/g, "''") + "'";
}

/**
 * Deterministic order by normalised `/` path.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareRel(a, b) {
  return normalizeRel(a).localeCompare(normalizeRel(b));
}
