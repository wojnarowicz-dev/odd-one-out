// odd-one-out — narrowing for values that arrive as unknown.
//
// catch bindings, JSON.parse, and Node errno objects are unknown until a
// runtime check says otherwise. These helpers are that check.

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} err
 * @returns {string | undefined}
 */
export function errorCode(err) {
  if (!isRecord(err) || !('code' in err)) return undefined;
  return typeof err.code === 'string' ? err.code : undefined;
}

/**
 * @param {unknown} err
 * @returns {string}
 */
export function errorMessage(err) {
  if (err instanceof Error) return err.message;
  if (isRecord(err) && typeof err.message === 'string') return err.message;
  return String(err);
}
