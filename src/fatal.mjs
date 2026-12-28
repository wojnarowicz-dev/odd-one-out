// odd-one-out — top-level failure contract.
//
// Exit 1 means the scan found deviations. An internal crash or a missing
// parser package used to exit 1 as well, with a raw stack, so CI could not
// tell a finding from a broken install. Those failures now set exit code 2
// and print one ASCII line on stderr. The stack is shown only when DEBUG=1
// or --debug is set. process.exitCode is used so Windows can flush stderr.
import { errorCode, errorMessage, isRecord } from './errors.mjs';

/**
 * @param {string[]} [argv]
 * @returns {boolean}
 */
export function debugEnabled(argv = process.argv) {
  return process.env.DEBUG === '1' || argv.includes('--debug');
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function missingDependencyName(err) {
  const msg = errorMessage(err);
  const pkg = msg.match(/Cannot find package '([^']+)'/);
  if (pkg && pkg[1]) return pkg[1];
  const mod = msg.match(/Cannot find module '([^']+)'/);
  if (mod && mod[1]) return mod[1];
  return 'unknown';
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
export function isMissingDependency(err) {
  const code = errorCode(err);
  if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') return true;
  const msg = errorMessage(err);
  return /Cannot find package '/.test(msg) || /Cannot find module '/.test(msg);
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function fatalMessage(err) {
  if (isMissingDependency(err)) {
    return 'odd-one-out: missing dependency (' + missingDependencyName(err) + '). Run: npm ci';
  }
  const first = (errorMessage(err).split(/\r?\n/)[0] || 'unknown error').replace(/[^\x20-\x7E]/g, '?');
  return 'odd-one-out: internal error: ' + first;
}

/**
 * @param {unknown} err
 */
export function handleFatal(err) {
  if (isHalt(err)) {
    process.exitCode = err.exitCode;
    return;
  }
  process.stderr.write(fatalMessage(err) + '\n');
  if (debugEnabled()) {
    if (err instanceof Error && err.stack) process.stderr.write(err.stack + '\n');
    else process.stderr.write(String(err) + '\n');
  }
  process.exitCode = 2;
}

/**
 * Stop the run with `code` without `process.exit`, so Windows can flush stderr.
 * @param {number} [code]
 * @returns {never}
 */
export function halt(code = 2) {
  process.exitCode = code;
  const err = new Error('halt');
  /** @type {Error & { code: string, exitCode: number }} */
  const haltErr = Object.assign(err, { code: 'OOO_HALT', exitCode: code });
  throw haltErr;
}

/**
 * @param {unknown} err
 * @returns {err is Error & { code: string, exitCode: number }}
 */
export function isHalt(err) {
  return isRecord(err) && err.code === 'OOO_HALT' && typeof err.exitCode === 'number';
}

export function installFatalHandler() {
  process.on('uncaughtException', (err) => {
    handleFatal(err);
  });
  process.on('unhandledRejection', (err) => {
    handleFatal(err);
  });
}

/**
 * True when the caller asked for machine-readable stdout (`--json` / `--sarif`).
 * Exit-2 diagnostics then go to stderr so stdout stays empty.
 * @param {string[]} [argv]
 * @returns {boolean}
 */
export function wantsMachineStdout(argv = process.argv) {
  if (argv.includes('--json') || argv.includes('--sarif')) return true;
  const at = argv.indexOf('--format');
  if (at < 0) return false;
  const fmt = String(argv[at + 1] ?? '').toLowerCase();
  return fmt === 'json' || fmt === 'sarif' || fmt === 'github';
}

/**
 * @param {unknown} err
 * @returns {err is NodeJS.ErrnoException}
 */
export function isErrno(err) {
  return isRecord(err) && typeof err.code === 'string';
}
