// odd-one-out — optional `init`: inspect a project, write a CI workflow.
//
// WHY THIS IS OPTIONAL AND NEVER RUNS ON INSTALL. A scan reads files. Init
// writes one. Doing that from `npm install` would surprise every consumer, so
// the command exists only when somebody types it.
//
// THE INSPECT STEP IS READ-ONLY. Layout detection walks the tree and records
// which detectors have something they can actually read. It does not create
// `.github/` and it does not touch an existing workflow. `--dry-run` stops
// after printing the YAML. A write happens only after that, and only when the
// destination is missing or `--force` was given.
import fs from 'node:fs';
import path from 'node:path';
import { t } from './lang.mjs';
import { loadConfig, CONFIG_NAME, JS_TEST_EXCLUDE } from './config.mjs';
import { errorCode, errorMessage } from './errors.mjs';

/**
 * @typedef {import('./types.mjs').LoadedConfig} LoadedConfig
 *
 * @typedef {object} InitLayout
 * @property {boolean} js
 * @property {boolean} jsScripts
 * @property {boolean} java
 * @property {boolean} sql
 * @property {string} javaDir
 * @property {string} sqlDir
 * @property {string[]} detectors
 *
 * @typedef {object} InitArgs
 * @property {boolean} [dryRun]
 * @property {boolean} [force]
 * @property {string} [dir]
 * @property {string} [error]
 */

export const CHECKOUT_SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';
export const SETUP_NODE_SHA = '249970729cb0ef3589644e2896645e5dc5ba9c38';
export const WORKFLOW_REL = path.join('.github', 'workflows', 'odd-one-out.yml');

// These are the extensions the detectors themselves collect. `.jsx` / `.tsx`
// and `package.json` are not among them, so counting those would emit a scan
// that exits 2.
const JS_HTML = /\.html?$/i;
const JS_SCRIPT = /\.(js|mjs|cjs|ts|mts)$/i;
const PREFERRED_SQL = ['supabase/migrations', 'migrations', 'db/migrations'];

/**
 * @param {string} p
 * @returns {string}
 */
function toPosix(p) {
  return p.split(path.sep).join('/');
}

/**
 * @param {string[]} argv
 * @returns {InitArgs}
 */
function parseArgs(argv) {
  let dryRun = false;
  let force = false;
  let dir = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === undefined) continue;
    if (a === '--dry-run') { dryRun = true; continue; }
    if (a === '--force') { force = true; continue; }
    if (a === '--lang') { i++; continue; }
    if (a.startsWith('--')) return { error: t('initUnknownFlag', a) };
    if (dir) return { error: t('initTooManyArgs') };
    dir = a;
  }
  return { dryRun, force, dir: dir || '.' };
}

/**
 * @template T
 * @param {string} root
 * @param {() => T} fn
 * @returns {T}
 */
function withProjectCwd(root, fn) {
  const prev = process.cwd();
  process.chdir(root);
  try {
    return fn();
  } finally {
    process.chdir(prev);
  }
}

/**
 * @param {(rel: string, name: string) => void} visit
 * @param {(rel: string) => boolean} shouldSkipDir
 * @param {string} [dir]
 */
function walk(visit, shouldSkipDir, dir = '.') {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const rel = dir === '.' ? entry.name : path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      // Detectors still list an excluded directory once, then skip every child.
      // Init does the same skip without descending, unless that directory
      // carries its own config that could turn the defaults back on.
      if (shouldSkipDir(toPosix(rel))) continue;
      walk(visit, shouldSkipDir, rel);
      continue;
    }
    if (!entry.isFile()) continue;
    visit(toPosix(rel), entry.name);
  }
}

/**
 * @param {string} file
 * @param {string} dir
 * @returns {boolean}
 */
function underDir(file, dir) {
  return dir === '.' || file === dir || file.startsWith(dir + '/');
}

// Detectors start at the scan path and skip a directory or file when
// `isExcluded` matches the relative path they joined. A file is readable only
// when every segment from that scan path down to the file is allowed.
/**
 * @param {LoadedConfig} cfg
 * @param {string} scanPath
 * @param {string} file
 * @returns {boolean}
 */
function visibleTo(cfg, scanPath, file) {
  if (!underDir(file, scanPath)) return false;
  const rest = scanPath === '.' ? file : file.slice(scanPath.length + 1);
  if (!rest) return false;
  let cur = scanPath === '.' ? '' : scanPath;
  for (const part of rest.split('/')) {
    cur = cur ? cur + '/' + part : part;
    if (cfg.isExcluded(cur)) return false;
  }
  return true;
}

/**
 * Read-only layout detection for the detectors this build ships.
 * @param {string} root
 * @returns {InitLayout}
 */
export function inspectProject(root) {
  return withProjectCwd(root, () => {
    // The Action runs each detector with a relative path from the project
    // root, so config lookup and excludes must use that same view. cwd is the
    // project during this inspect, matching CI's fallback to the checkout.
    const jsCfg = loadConfig([], '.', { extraDefaults: JS_TEST_EXCLUDE });
    const depsRootCfg = loadConfig([], '.');
    const javaSrc = 'src/main/java';
    const javaSrcCfg = fs.existsSync(javaSrc) ? loadConfig([], javaSrc) : null;
    const javaRootCfg = loadConfig([], '.');
    const depsJavaSrcCfg = javaSrcCfg ? loadConfig([], javaSrc) : null;

    const sqlRootCfg = loadConfig([], '.');
    /** @param {string} rel */
    const shouldSkipDir = (rel) => {
      try {
        if (fs.existsSync(path.join(rel, CONFIG_NAME))) return false;
      } catch { /* unreadable directories are skipped by walk */ }

      // Java and deps may start at src/main/java, so every ancestor of that
      // scan root has to stay reachable even when a root exclude matches it.
      if (javaSrcCfg && (rel === javaSrc || javaSrc.startsWith(rel + '/'))) return false;
      if (javaSrcCfg && rel.startsWith(javaSrc + '/')) {
        return javaSrcCfg.isExcluded(rel) && (!depsJavaSrcCfg || depsJavaSrcCfg.isExcluded(rel));
      }

      // Recursive detectors skip a directory when its own path is excluded.
      // SQL does not recurse: a pattern such as `db/*` can hide `db/migrations`
      // from js/java and still leave `db/migrations/001.sql` readable.
      const recursiveSkip = [jsCfg, depsRootCfg, javaRootCfg].every(cfg => cfg.isExcluded(rel));
      const sqlSkip = sqlRootCfg.isExcluded(rel + '/x.sql') && sqlRootCfg.isExcluded(rel + '/x/y.sql');
      return recursiveSkip && sqlSkip;
    };

    let js = false;
    let jsScripts = false;
    let javaInSrc = false;
    let javaAtRoot = false;
    let depsJavaInSrc = false;
    let depsJavaAtRoot = false;
    /** @type {Set<string>} */
    const sqlDirs = new Set();
    /** @type {Map<string, LoadedConfig>} */
    const sqlCfgCache = new Map();
    /**
     * @param {string} dir
     * @returns {LoadedConfig}
     */
    const sqlCfg = (dir) => {
      const cached = sqlCfgCache.get(dir);
      if (cached) return cached;
      const loaded = loadConfig([], dir);
      sqlCfgCache.set(dir, loaded);
      return loaded;
    };

    walk((rel, name) => {
      if ((JS_HTML.test(name) || JS_SCRIPT.test(name)) && visibleTo(jsCfg, '.', rel)) js = true;
      if (JS_SCRIPT.test(name) && visibleTo(depsRootCfg, '.', rel)) jsScripts = true;
      if (name.toLowerCase().endsWith('.java')) {
        if (javaSrcCfg && visibleTo(javaSrcCfg, javaSrc, rel)) javaInSrc = true;
        if (visibleTo(javaRootCfg, '.', rel)) javaAtRoot = true;
        if (depsJavaSrcCfg && visibleTo(depsJavaSrcCfg, javaSrc, rel)) depsJavaInSrc = true;
        if (visibleTo(depsRootCfg, '.', rel)) depsJavaAtRoot = true;
      }
      // SQL reads only the top-level files of the directory it is given.
      if (name.toLowerCase().endsWith('.sql')) {
        const dir = relDir(rel);
        if (!sqlCfg(dir).isExcluded(rel)) sqlDirs.add(dir);
      }
    }, shouldSkipDir);

    const java = javaInSrc || javaAtRoot;
    const javaDir = javaInSrc ? javaSrc : '.';
    const depsJava = javaDir === '.' ? depsJavaAtRoot : depsJavaInSrc;
    const deps = depsJava || jsScripts;

    const sqlDir = pickSqlDir(sqlDirs);
    /** @type {string[]} */
    const detectors = [];
    if (js) detectors.push('js');
    if (java) detectors.push('java');
    if (deps) detectors.push('deps');
    if (sqlDir) detectors.push('sql');

    return {
      js,
      jsScripts,
      java,
      sql: Boolean(sqlDir),
      javaDir,
      sqlDir: sqlDir || '.',
      detectors,
    };
  });
}

/**
 * @param {string} file
 * @returns {string}
 */
function relDir(file) {
  const dir = path.posix.dirname(file);
  return dir === '.' ? '.' : dir;
}

/**
 * @param {Set<string>} sqlDirs
 * @returns {string | null}
 */
function pickSqlDir(sqlDirs) {
  if (sqlDirs.size === 0) return null;
  for (const preferred of PREFERRED_SQL) {
    if (sqlDirs.has(preferred)) return preferred;
  }
  if (sqlDirs.has('.')) return '.';
  return [...sqlDirs].sort()[0] ?? null;
}

/**
 * @param {InitLayout} layout
 * @returns {string[]}
 */
function scanSteps(layout) {
  /** @type {string[]} */
  const steps = [];
  /**
   * @param {string} detector
   * @param {string} scanPath
   */
  const add = (detector, scanPath) => {
    steps.push('      - uses: wojnarowicz-dev/odd-one-out@v0');
    steps.push('        with:');
    steps.push('          detector: ' + detector);
    steps.push('          path: ' + scanPath);
  };
  if (layout.detectors.includes('js')) add('js', '.');
  if (layout.detectors.includes('java')) add('java', layout.javaDir);
  if (layout.detectors.includes('deps')) {
    add('deps', layout.java && !layout.jsScripts ? layout.javaDir : '.');
  }
  if (layout.detectors.includes('sql')) add('sql', layout.sqlDir);
  return steps;
}

/**
 * Hardened workflow text. Paths inside the YAML always use `/`.
 * @param {InitLayout} layout
 * @returns {string}
 */
export function renderWorkflow(layout) {
  const lines = [
    '# Generated by odd-one-out init.',
    'name: odd-one-out',
    '',
    'on:',
    '  pull_request:',
    '  push:',
    '',
    'permissions: {}',
    '',
    'jobs:',
    '  audit:',
    '    name: odd-one-out',
    '    runs-on: ubuntu-24.04',
    '    permissions:',
    '      contents: read',
    '    steps:',
    '      - uses: actions/checkout@' + CHECKOUT_SHA + ' # v6.1.0',
    '        with:',
    '          persist-credentials: false',
    '      - uses: actions/setup-node@' + SETUP_NODE_SHA + ' # v6.5.0',
    '        with:',
    '          node-version: 22',
    ...scanSteps(layout),
    '',
  ];
  return lines.join('\n');
}

/**
 * @param {string} dirArg
 * @returns {string | null}
 */
function requireProjectDir(dirArg) {
  const root = path.resolve(dirArg);
  let st;
  try {
    st = fs.statSync(root);
  } catch (e) {
    if (errorCode(e) === 'ENOENT') {
      console.error(t('inputNoSuchPath', dirArg));
      console.error(t('inputHintPath'));
      return null;
    }
    console.error(t('inputUnreadable', dirArg, errorCode(e)));
    console.error(t('inputHintPath'));
    return null;
  }
  if (!st.isDirectory()) {
    console.error(t('inputNotDir', dirArg));
    console.error(t('inputHintDir'));
    return null;
  }
  return root;
}

/**
 * @param {string} p
 * @returns {fs.Stats | null}
 */
function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (e) {
    if (errorCode(e) === 'ENOENT') return null;
    throw e;
  }
}

/** Refuse a write that would follow a symlink out of the project. */
/**
 * @param {string} root
 * @returns {string | null}
 */
function symlinkOnWritePath(root) {
  const parts = ['.github', 'workflows', 'odd-one-out.yml'];
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    const st = lstatOrNull(cur);
    if (!st) return null;
    if (st.isSymbolicLink()) return cur;
  }
  return null;
}

/**
 * @param {string} dest
 * @returns {boolean}
 */
function destinationExists(dest) {
  return lstatOrNull(dest) !== null;
}

/**
 * Run `odd-one-out init`. Returns the process exit code.
 * `--dry-run` prints YAML to stdout and writes nothing.
 */
/**
 * Run `odd-one-out init`. Returns the process exit code.
 * `--dry-run` prints YAML to stdout and writes nothing.
 * @param {string[]} argv
 * @returns {number}
 */
export function runInit(argv) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    console.error(parsed.error);
    return 2;
  }

  const root = requireProjectDir(parsed.dir || '.');
  if (!root) return 2;

  const layout = inspectProject(root);
  const yaml = renderWorkflow(layout);
  const dest = path.join(root, WORKFLOW_REL);

  if (parsed.dryRun) {
    process.stdout.write(yaml);
    return 0;
  }

  try {
    const linked = symlinkOnWritePath(root);
    if (linked) {
      console.error(t('initSymlink', toPosix(path.relative(root, linked) || linked)));
      return 2;
    }

    if (destinationExists(dest) && !parsed.force) {
      console.error(t('initExists', '.github/workflows/odd-one-out.yml'));
      console.error(t('initExistsHint'));
      return 2;
    }

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, yaml, 'utf8');
  } catch (e) {
    console.error(t('initWriteFailed', dest, errorMessage(e)));
    return 2;
  }

  console.log(t('initDetected', layout.detectors.length ? layout.detectors.join(', ') : t('initDetectedNone')));
  console.log(t('initWrote', '.github/workflows/odd-one-out.yml'));
  return 0;
}
