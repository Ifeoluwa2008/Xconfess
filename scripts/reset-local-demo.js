#!/usr/bin/env node
'use strict';

/**
 * Local demo reset for xConfess.
 *
 * Usage:
 *   npm run demo:reset -- --confirm-data-loss
 *
 * This command is development-only. It permanently deletes local demo data by
 * running `docker compose down --volumes` for compose.yaml. It refuses to run
 * unless the configured Postgres and Redis targets are the local Compose
 * services, and it requires the explicit --confirm-data-loss flag.
 *
 * Exit codes:
 *   0  Reset completed.
 *   1  Docker or Compose failed while resetting.
 *   2  Invalid usage, including a missing confirmation flag.
 *   3  Safety refusal: non-development environment or non-local target.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const COMPOSE_FILE_NAME = 'compose.yaml';
const CONFIRM_FLAG = '--confirm-data-loss';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const LOCAL_COMPOSE_PORTS = { db: 55432, redis: 6379 };
const ALLOWED_APP_ENVS = new Set(['', 'local', 'development']);
const BLOCKED_NODE_ENVS = new Set(['production', 'staging']);

const USAGE = [
  'Usage: npm run demo:reset -- --confirm-data-loss',
  '',
  'Permanently deletes local demo data in the Compose PostgreSQL and Redis services.',
  `Requires the explicit flag: ${CONFIRM_FLAG}`,
].join('\n');

function parseEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const result = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const index = withoutExport.indexOf('=');
    if (index === -1) continue;
    const key = withoutExport.slice(0, index).trim();
    let value = withoutExport.slice(index + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key) result[key] = value;
  }
  return result;
}

function mergeEnv(fileEnv, processEnv) {
  const merged = { ...fileEnv };
  for (const [key, value] of Object.entries(processEnv)) {
    if (value !== undefined && String(value).trim() !== '') {
      merged[key] = String(value).trim();
    }
  }
  return merged;
}

function normalizeHost(host) {
  return String(host || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
}

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(normalizeHost(host));
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function parseArgs(argv) {
  const options = { confirmDataLoss: false };
  for (const arg of argv) {
    if (arg === CONFIRM_FLAG) {
      options.confirmDataLoss = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      return { error: `Unknown argument: ${arg}` };
    }
  }
  return { options };
}

function resolveConfig(root, env) {
  const fileEnv = parseEnv(path.join(root, 'xconfess-backend', '.env'));
  const merged = mergeEnv(fileEnv, env);

  const nodeEnv = String(merged.NODE_ENV || '').trim().toLowerCase();
  const appEnv = String(merged.APP_ENV || '').trim().toLowerCase();
  if (BLOCKED_NODE_ENVS.has(nodeEnv)) {
    return { error: `Refusing to reset: NODE_ENV=${merged.NODE_ENV} is not development.` };
  }
  if (!ALLOWED_APP_ENVS.has(appEnv)) {
    return { error: `Refusing to reset: APP_ENV=${merged.APP_ENV} is not a local development environment.` };
  }

  const dbHost = merged.DB_HOST || 'localhost';
  const dbPortRaw = merged.DB_PORT || String(LOCAL_COMPOSE_PORTS.db);
  const redisHost = merged.REDIS_HOST || 'localhost';
  const redisPortRaw = merged.REDIS_PORT || String(LOCAL_COMPOSE_PORTS.redis);

  if (!isLoopbackHost(dbHost)) {
    return {
      error: `Refusing to reset: DB_HOST=${dbHost} is not a loopback local database. Remote resets are not allowed.`,
    };
  }
  if (!isLoopbackHost(redisHost)) {
    return {
      error: `Refusing to reset: REDIS_HOST=${redisHost} is not a loopback local Redis service. Remote resets are not allowed.`,
    };
  }

  if (merged.DB_READ_HOST && !isLoopbackHost(merged.DB_READ_HOST)) {
    return {
      error: `Refusing to reset: DB_READ_HOST=${merged.DB_READ_HOST} is not a loopback local database. Remote resets are not allowed.`,
    };
  }

  for (const key of ['DATABASE_URL', 'REDIS_URL']) {
    const value = merged[key];
    if (!value) continue;
    const parsed = parseUrl(value);
    if (!parsed) {
      return { error: `Refusing to reset: ${key} is not a valid URL.` };
    }
    if (!isLoopbackHost(parsed.hostname)) {
      return {
        error: `Refusing to reset: ${key} points to ${parsed.hostname}, which is not local. Remote resets are not allowed.`,
      };
    }
  }

  const dbPort = Number(dbPortRaw);
  const redisPort = Number(redisPortRaw);
  if (!Number.isInteger(dbPort) || dbPort !== LOCAL_COMPOSE_PORTS.db) {
    return {
      error:
        `Refusing to reset: DB_PORT=${dbPortRaw} does not match the local Compose ` +
        `Postgres port ${LOCAL_COMPOSE_PORTS.db}. This prevents resetting a different local database.`,
    };
  }
  if (!Number.isInteger(redisPort) || redisPort !== LOCAL_COMPOSE_PORTS.redis) {
    return {
      error:
        `Refusing to reset: REDIS_PORT=${redisPortRaw} does not match the local Compose ` +
        `Redis port ${LOCAL_COMPOSE_PORTS.redis}. This prevents resetting a different local Redis service.`,
    };
  }

  return {
    config: {
      nodeEnv: nodeEnv || 'development',
      appEnv: appEnv || 'local',
      dbHost: normalizeHost(dbHost),
      dbPort,
      dbName: merged.DB_NAME || 'xconfess',
      redisHost: normalizeHost(redisHost),
      redisPort,
    },
  };
}

function defaultRunCompose(root, args) {
  execFileSync('docker', ['compose', '-f', COMPOSE_FILE_NAME, ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function printPlan(out, config) {
  out('Local demo reset');
  out('----------------');
  out('This permanently deletes local demo data.');
  out('Affected local services:');
  out(`- Postgres: ${config.dbHost}:${config.dbPort} (database: ${config.dbName}) via container xconfess-postgres`);
  out(`- Redis: ${config.redisHost}:${config.redisPort} via container xconfess-redis`);
  out('- Compose containers and named volumes declared in compose.yaml (xconfess-postgres-data, xconfess-redis-data, xconfess-node-modules)');
}

function runReset(options = {}) {
  const root = path.resolve(options.root || REPO_ROOT);
  const env = options.env || process.env;
  const out = options.stdout || ((line) => console.log(line));
  const err = options.stderr || ((line) => console.error(line));
  const runCompose = options.runCompose || defaultRunCompose;

  const { options: parsed, error: argError } = parseArgs(options.argv || []);
  if (argError) {
    err(argError);
    err(USAGE);
    return 2;
  }
  if (parsed.help) {
    out(USAGE);
    return 0;
  }

  const composePath = path.join(root, COMPOSE_FILE_NAME);
  if (!fs.existsSync(composePath)) {
    err(`Refusing to reset: ${COMPOSE_FILE_NAME} was not found at ${root}.`);
    return 3;
  }

  const { config, error: configError } = resolveConfig(root, env);
  if (configError) {
    err(configError);
    return 3;
  }

  printPlan(out, config);

  if (!parsed.confirmDataLoss) {
    err('');
    err(`Refusing to delete local data without ${CONFIRM_FLAG}.`);
    err(`No changes were made. Re-run: npm run demo:reset -- ${CONFIRM_FLAG}`);
    return 2;
  }

  try {
    runCompose(root, ['down', '--volumes', '--remove-orphans']);
  } catch (error) {
    const details = [error.stderr, error.stdout, error.message]
      .map((value) => (value ? String(value).trim() : ''))
      .filter(Boolean)
      .join('\n');
    err('Local demo reset failed while running docker compose down --volumes --remove-orphans.');
    if (details) err(details);
    err('No retry was attempted automatically. Fix Docker, then re-run the same command; the reset is safe to retry.');
    return 1;
  }

  out('');
  out('Local demo reset complete. All local Compose data was deleted.');
  out('Start again with: npm run dev:services');
  out('Then seed demo data with: npm run seed');
  return 0;
}

if (require.main === module) {
  process.exitCode = runReset();
}

module.exports = {
  CONFIRM_FLAG,
  LOCAL_COMPOSE_PORTS,
  parseEnv,
  parseArgs,
  resolveConfig,
  runReset,
};
