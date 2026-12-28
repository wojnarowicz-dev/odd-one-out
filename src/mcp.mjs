// odd-one-out — MCP stdio server (JSON-RPC 2.0, zero external dependencies).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { errorMessage, isRecord } from './errors.mjs';

/**
 * @typedef {object} McpToolResult
 * @property {boolean} [isError]
 * @property {Array<{ type: 'text', text: string }>} content
 *
 * @typedef {object} ScanToolArgs
 * @property {unknown} [detector]
 * @property {unknown} [path]
 * @property {unknown} [format]
 * @property {unknown} [top]
 * @property {unknown} [config]
 */

const require = createRequire(import.meta.url);
const PKG = require('../package.json');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, '..', 'bin', 'odd-one-out.mjs');
const PROTOCOL_VERSION = '2024-11-05';

export const TOOLS = [
  {
    name: 'odd_one_out_scan',
    description: 'Detect convention deviations in a project ("N times this way, once differently") across JS/TS, Java, SQL migrations, or Java dependency layers.',
    inputSchema: {
      type: 'object',
      properties: {
        detector: {
          type: 'string',
          enum: ['js', 'java', 'sql', 'deps'],
          description: 'Detector to run (js, java, sql, or deps).',
        },
        path: {
          type: 'string',
          description: 'Directory to scan.',
        },
        format: {
          type: 'string',
          enum: ['json', 'sarif', 'text'],
          description: 'Output format (default: "json").',
        },
        top: {
          type: 'number',
          description: 'Maximum findings to display in text mode.',
        },
        config: {
          type: 'string',
          description: 'Optional path to a configuration file.',
        },
      },
      required: ['detector', 'path'],
    },
  },
];

/**
 * @param {unknown} name
 * @param {ScanToolArgs} [args]
 * @returns {McpToolResult}
 */
function handleToolCall(name, args = {}) {
  if (name !== 'odd_one_out_scan') {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Unknown tool: ' + name }],
    };
  }
  const detector = args.detector;
  const target = args.path;
  if (detector !== 'js' && detector !== 'java' && detector !== 'sql' && detector !== 'deps') {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Invalid detector (expected js, java, sql, or deps)' }],
    };
  }
  if (!target || typeof target !== 'string') {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Missing required argument: path' }],
    };
  }
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Target path does not exist: ' + resolved }],
    };
  }
  const format = args.format || 'json';
  if (format !== 'json' && format !== 'sarif' && format !== 'text') {
    return {
      isError: true,
      content: [{ type: 'text', text: 'Invalid format "' + format + '" (supported: json, sarif, text)' }],
    };
  }
  const cliArgs = [CLI, detector, resolved, '--lang', 'en', '--format', format];
  if (args.top !== undefined) cliArgs.push('--top', String(args.top));
  if (args.config) cliArgs.push('--config', String(args.config));

  const res = spawnSync(process.execPath, cliArgs, {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) {
    return { isError: true, content: [{ type: 'text', text: res.error.message }] };
  }
  if (res.signal) {
    return { isError: true, content: [{ type: 'text', text: 'Scan terminated by signal ' + res.signal }] };
  }
  if (res.status === 2 || (res.status !== 0 && res.status !== 1) || (!res.stdout && res.stderr)) {
    return {
      isError: true,
      content: [{ type: 'text', text: (res.stderr || res.stdout || 'Scan failed with exit code ' + res.status).trim() }],
    };
  }
  return { content: [{ type: 'text', text: res.stdout || '' }] };
}

/**
 * @param {unknown} msg
 * @returns {Record<string, unknown> | null}
 */
export function handleMessage(msg) {
  if (!isRecord(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method) {
    return {
      jsonrpc: '2.0',
      id: isRecord(msg) && msg.id !== undefined ? msg.id : null,
      error: { code: -32600, message: 'Invalid Request' },
    };
  }

  const { id, method, params } = msg;
  if (id === undefined) {
    return null;
  }
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: PKG.name, version: PKG.version },
      },
    };
  }
  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'tools/call') {
    try {
      const toolName = isRecord(params) ? params.name : undefined;
      const toolArgs = isRecord(params) && isRecord(params.arguments) ? params.arguments : {};
      const result = handleToolCall(toolName, toolArgs);
      return { jsonrpc: '2.0', id, result };
    } catch (err) {
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: errorMessage(err) }] } };
    }
  }
  if (id === undefined) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: 'Method not found: ' + method },
  };
}

/**
 * @param {NodeJS.ReadableStream} [input]
 * @param {NodeJS.WritableStream} [output]
 */
export function startMcpServer(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      process.stderr.write('[odd-one-out mcp] parse error: ' + errorMessage(err) + '\n');
      output.write(JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }) + '\n');
      return;
    }
    const resp = handleMessage(parsed);
    if (resp !== null) {
      output.write(JSON.stringify(resp) + '\n');
    }
  });
  rl.on('error', (err) => {
    process.stderr.write('[odd-one-out mcp] stream error: ' + errorMessage(err) + '\n');
  });
  return rl;
}
