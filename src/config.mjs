// odd-one-out — exclusions and mutes.
//
// TWO DIFFERENT THINGS, deliberately kept apart:
//
//   exclude  — what NOT TO READ. It affects the population, so it also changes
//              the pattern: excluding tests can raise or lower conventionality.
//   mute     — what NOT TO SHOW. The site is read and counted towards the
//              population, it just does not reach the report or the ranking.
//
// Confusing the two corrupts results silently: a mute implemented as an
// exclusion removes the site from the population and weakens the very rule that
// caught it.
//
// A default list is built in so the tool works with no configuration. An
// `.odd-one-out.json` file in the scanned directory (or one given via --config)
// adds to it; `"exclude"` replaces the defaults only when
// `"excludeDefaults": false` is given.
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';
import { valueOf } from './args.mjs';
import { errorMessage, isRecord } from './errors.mjs';
import { normalizeMatch, normalizeRel } from './paths.mjs';

/**
 * @typedef {import('./types.mjs').LoadedConfig} LoadedConfig
 */

/**
 * @typedef {object} ConfigFile
 * @property {boolean} [excludeDefaults]
 * @property {string[]} [exclude]
 * @property {Array<string | { id?: string, reason?: string }>} [mute]
 */

export const DEFAULT_EXCLUDE = [
  '**/build/**', '**/target/**', '**/out/**', '**/dist/**',
  '**/node_modules/**', '**/.git/**', '**/.idea/**',
  '**/generated/**', '**/coverage/**',
  '**/*Test.java', '**/*Tests.java', '**/*IT.java',
];

// JS mode skips test and fixture trees by default, matching looks-clean.
// Broken formatter fixtures and `*.test.js` files are not the project's
// convention, and scanning them produced false alarms. `--include-tests`
// turns this list off without dropping the shared defaults above.
export const JS_TEST_EXCLUDE = [
  '**/test/**', '**/tests/**', '**/__tests__/**', '**/fixtures/**',
  '**/spec/**', '**/specs/**',
  '**/*.test.*', '**/*.spec.*',
];

export const CONFIG_NAME = '.odd-one-out.json';

// A minimal pattern matcher: ** (any segments), * (within one segment).
// Deliberately no library — this is a dozen lines, and every dependency in a
// tool meant to survive `npm i -g` has a cost.
const META = '.+^${}()|[]\\';
/**
 * Java test class names are a product convention (`Latest.java` is not a test).
 * Directory and extension rules stay case-insensitive for Windows.
 * @param {string} pattern
 * @returns {boolean}
 */
function isJavaProductPattern(pattern) {
  return /\*(?:Test|Tests|IT)\.java$/.test(normalizeRel(pattern));
}

/**
 * @param {string} pattern
 * @param {string} [flags]
 * @returns {RegExp}
 */
function toRegExp(pattern, flags = '') {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === undefined) continue;
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        i++;
        if (pattern[i + 1] === '/') { i++; out += '(?:.*/)?'; }  // **/ = zero or more segments
        else out += '.*';
      } else {
        out += '[^/]*';                                          // * = within a single segment
      }
    } else if (META.includes(c)) {
      out += '\\' + c;
    } else {
      out += c;
    }
  }
  return new RegExp('^' + out + '$', flags);
}

/**
 * Relative path from `absRoot` when `absP` is inside that root.
 * @param {string} absRoot
 * @param {string} absP
 * @returns {string | null}
 */
function relInside(absRoot, absP) {
  const rel = path.relative(absRoot, absP);
  if (rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) {
    return normalizeRel(rel);
  }
  return null;
}

/**
 * Path used by exclusion matchers: relative to the scan root when `p` is
 * inside that root, otherwise the normalised form of `p` itself.
 *
 * Callers spell paths in two ways. `java`, `deps`, and `sql` pass a joined
 * path, which is cwd-relative when the scan argument is relative. `js` and
 * `init` pass a path already relative to the scan root. Resolving every
 * relative spelling against cwd would rewrite those root-relative paths
 * whenever the process cwd is not the scan root.
 * @param {unknown} p
 * @param {string} root
 * @returns {string}
 */
function pathForMatch(p, root) {
  const raw = String(p);
  const absRoot = path.resolve(root);
  if (path.isAbsolute(raw)) {
    return relInside(absRoot, raw) ?? normalizeRel(raw);
  }
  const rawNorm = normalizeRel(raw);
  const fromCwd = relInside(absRoot, path.resolve(raw));
  const fromRoot = relInside(absRoot, path.resolve(absRoot, raw));
  if (fromCwd && fromRoot && fromCwd !== fromRoot) {
    // A joined spelling still contains the scan-root prefix, so the
    // cwd-relative form is a suffix of the original path.
    const joined = rawNorm === fromCwd || rawNorm.endsWith('/' + fromCwd);
    return joined ? fromCwd : fromRoot;
  }
  return fromCwd ?? fromRoot ?? rawNorm;
}

/**
 * @param {unknown} value
 * @returns {ConfigFile}
 */
function readConfigFile(value) {
  if (!isRecord(value)) throw new Error('config is not an object');
  /** @type {ConfigFile} */
  const raw = {};
  if (typeof value.excludeDefaults === 'boolean') raw.excludeDefaults = value.excludeDefaults;
  if (Array.isArray(value.exclude)) {
    raw.exclude = value.exclude.filter(item => typeof item === 'string');
  }
  if (Array.isArray(value.mute)) {
    /** @type {Array<string | { id?: string, reason?: string }>} */
    const mute = [];
    for (const item of value.mute) {
      if (typeof item === 'string') mute.push(item);
      else if (isRecord(item)) {
        mute.push({
          id: typeof item.id === 'string' ? item.id : undefined,
          reason: typeof item.reason === 'string' ? item.reason : undefined,
        });
      }
    }
    raw.mute = mute;
  }
  return raw;
}

/**
 * @param {string[]} [argv]
 * @param {string} [root]
 * @param {{ extraDefaults?: string[] }} [opts]
 * @returns {LoadedConfig}
 */
export function loadConfig(argv = [], root = process.cwd(), opts = {}) {
  const explicit = valueOf(argv, 'config');

  /** @type {string | null} */
  let file = explicit;
  if (!file) {
    for (const dir of [root, process.cwd()]) {
      try {
        const p = path.join(dir, CONFIG_NAME);
        if (fs.existsSync(p)) { file = p; break; }
      } catch { /* the directory may not exist */ }
    }
  }

  /** @type {ConfigFile} */
  let raw = {};
  if (file) {
    try {
      /** @type {unknown} */
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      raw = readConfigFile(parsed);
    } catch (e) {
      console.error(t('configUnreadable', file, errorMessage(e)));
      console.error(t('configFallback'));
      raw = {};
      file = null;
    }
  }

  const useDefaults = raw.excludeDefaults !== false;
  const includeTests = argv.includes('--include-tests');
  const extraDefaults = (!includeTests && opts.extraDefaults) ? opts.extraDefaults : [];
  const exclude = [...(useDefaults ? [...DEFAULT_EXCLUDE, ...extraDefaults] : []), ...(raw.exclude || [])];
  const matchers = exclude.map(pattern => {
    if (isJavaProductPattern(pattern)) {
      return { insensitive: false, javaExt: true, re: toRegExp(normalizeRel(pattern)) };
    }
    return { insensitive: true, javaExt: false, re: toRegExp(normalizeMatch(pattern), 'i') };
  });

  // mute: a list of finding ids, or objects {id, reason}
  /** @type {Map<string, string>} */
  const mute = new Map();
  for (const m of raw.mute || []) {
    if (typeof m === 'string') mute.set(m, '');
    else if (m && m.id) mute.set(m.id, m.reason || m.reason || '');
  }

  /** @param {unknown} p */
  const norm = p => normalizeMatch(p);
  /** @type {Map<string, string[] | null>} */
  const fileLinesCache = new Map();   // pathArg -> file lines (or null when unreadable)

  return {
    file,
    exclude,
    mute,
    excludeDefaults: useDefaults,
    /** whether to skip this path while READING */
    /** @param {string} p */
    isExcluded(p) {
      const rel = pathForMatch(p, root);
      return matchers.some(m => {
        const candidate = m.javaExt ? rel.replace(/\.java$/i, '.java') : rel;
        return m.re.test(m.insensitive ? candidate.toLowerCase() : candidate);
      });
    },
    /** whether a finding with this id is hidden IN THE REPORT (population stays) */
    /** @param {string | undefined} id */
    isMuted(id) {
      if (!id) return false;
      return mute.has(id);
    },
    /**
     * Muting with a COMMENT in the code: `// odd-one-out: ok — reason`.
     *
     * A mute file is good for bulk decisions, but it forces you to jump between
     * the code and the configuration, and it records a fingerprint that cannot
     * be read in place. A comment stands where the decision was made and travels
     * with the code through moves and merges.
     *
     * We look at the finding's own line and the line ABOVE it — both forms are
     * natural:
     *     foo.bar();   // odd-one-out: ok — handling lives in the caller
     *     // odd-one-out: ok — as above
     *     foo.bar();
     */
    /**
     * @param {string} absFile
     * @param {number | undefined} line
     */
    mutedByComment(absFile, line) {
      if (!absFile || !line) return null;
      let lines = fileLinesCache.get(absFile);
      if (lines === undefined) {
        try { lines = fs.readFileSync(absFile, 'utf8').split(/\r?\n/); }
        catch { lines = null; }
        fileLinesCache.set(absFile, lines);
      }
      if (!lines) return null;
      for (const nr of [line - 1, line - 2]) {
        const content = lines[nr];
        if (!content) continue;
        const m = content.match(/odd-one-out:\s*ok\b[ \t]*[—:-]?[ \t]*(.*)$/i);
        if (m) return (m[1] || '').replace(/\s*(\*\/|-->)\s*$/, '').trim() || t('noReason');
      }
      return null;
    },
    /** @param {string} id */
    muteReason(id) {
      return mute.get(id) || '';
    },
    describe() {
      return t('exclusions', exclude.length) +
        (this.file ? ' (config: ' + norm(this.file) + ')' : t('defaults')) +
        (mute.size ? t('mutes', mute.size) : '');
    },
  };
}
