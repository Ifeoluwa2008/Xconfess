'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  CONFIRM_FLAG,
  parseEnv,
  parseArgs,
  resolveConfig,
  runReset,
} = require('../reset-local-demo.js');

function makeRoot(envContent) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xconfess-reset-test-'));
  fs.writeFileSync(path.join(root, 'compose.yaml'), 'services: {}\n');
  if (envContent !== undefined) {
    fs.mkdirSync(path.join(root, 'xconfess-backend'));
    fs.writeFileSync(path.join(root, 'xconfess-backend', '.env'), envContent);
  }
  return root;
}

function localEnv(extra = '') {
  return [
    'NODE_ENV=development',
    'APP_ENV=local',
    'DB_HOST=localhost',
    'DB_PORT=55432',
    'DB_NAME=xconfess',
    'DB_PASSWORD=super-secret-password',
    'REDIS_HOST=localhost',
    'REDIS_PORT=6379',
    extra,
  ].join('\n');
}

function run(options) {
  const stdout = [];
  const stderr = [];
  const calls = [];
  const code = runReset({
    root: options.root,
    env: options.env || {},
    argv: options.argv || [],
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
    runCompose: (root, args) => calls.push({ root, args }),
  });
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n'), calls };
}

test('parseEnv reads quoted values and skips comments', () => {
  const root = makeRoot('DB_HOST="localhost"\n# comment\nREDIS_PORT=6379\r\n');
  try {
    assert.deepEqual(parseEnv(path.join(root, 'xconfess-backend', '.env')), {
      DB_HOST: 'localhost',
      REDIS_PORT: '6379',
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('parseArgs accepts only the explicit data-loss flag', () => {
  assert.deepEqual(parseArgs([CONFIRM_FLAG]), { options: { confirmDataLoss: true } });
  assert.deepEqual(parseArgs([]), { options: { confirmDataLoss: false } });
  assert.match(parseArgs(['--yes']).error, /Unknown argument/);
});

test('resolveConfig rejects remote Postgres configuration', () => {
  const root = makeRoot(localEnv('DB_HOST=db-prod.example.com'));
  try {
    const result = resolveConfig(root, {});
    assert.match(result.error, /DB_HOST=db-prod\.example\.com is not a loopback/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('resolveConfig rejects remote Redis configuration', () => {
  const root = makeRoot(localEnv('REDIS_HOST=redis.example.com'));
  try {
    const result = resolveConfig(root, {});
    assert.match(result.error, /REDIS_HOST=redis\.example\.com is not a loopback/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('resolveConfig rejects remote URLs and read replicas', () => {
  const urlRoot = makeRoot(localEnv('DATABASE_URL=postgres://user:pass@remote.example.com:5432/xconfess'));
  const replicaRoot = makeRoot(localEnv('DB_READ_HOST=replica.example.com'));
  try {
    assert.match(resolveConfig(urlRoot, {}).error, /DATABASE_URL points to remote\.example\.com/);
    assert.match(resolveConfig(replicaRoot, {}).error, /DB_READ_HOST=replica\.example\.com/);
  } finally {
    fs.rmSync(urlRoot, { recursive: true, force: true });
    fs.rmSync(replicaRoot, { recursive: true, force: true });
  }
});

test('resolveConfig rejects production environments', () => {
  const root = makeRoot(localEnv());
  try {
    assert.match(resolveConfig(root, { NODE_ENV: 'production' }).error, /not development/);
    assert.match(resolveConfig(root, { APP_ENV: 'staging' }).error, /not a local development environment/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('resolveConfig rejects local ports that are not the Compose demo services', () => {
  const root = makeRoot(localEnv('DB_PORT=5432'));
  try {
    assert.match(resolveConfig(root, {}).error, /DB_PORT=5432 does not match/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('missing confirmation flag refuses and changes nothing', () => {
  const root = makeRoot(localEnv());
  try {
    const result = run({ root, argv: [] });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Refusing to delete local data/);
    assert.match(result.stdout, /Affected local services/);
    assert.match(result.stdout, /Postgres: localhost:55432/);
    assert.equal(result.calls.length, 0);
    assert.ok(!result.stdout.includes('super-secret-password'));
    assert.ok(!result.stderr.includes('super-secret-password'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('unknown arguments exit 2 without touching Compose', () => {
  const root = makeRoot(localEnv());
  try {
    const result = run({ root, argv: ['--force'] });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /Unknown argument: --force/);
    assert.equal(result.calls.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('remote configuration refuses even with confirmation and never runs Compose', () => {
  const root = makeRoot(localEnv('DB_HOST=remote-db.example.com'));
  try {
    const result = run({ root, argv: [CONFIRM_FLAG] });
    assert.equal(result.code, 3);
    assert.match(result.stderr, /Remote resets are not allowed/);
    assert.equal(result.calls.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('confirmed local reset runs Compose down with volumes removed', () => {
  const root = makeRoot(localEnv());
  try {
    const result = run({ root, argv: [CONFIRM_FLAG] });
    assert.equal(result.code, 0);
    assert.equal(result.calls.length, 1);
    assert.deepEqual(result.calls[0].args, ['down', '--volumes', '--remove-orphans']);
    assert.match(result.stdout, /Local demo reset complete/);
    assert.match(result.stdout, /npm run dev:services/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Compose failure exits 1 with retry guidance and no automatic retry', () => {
  const root = makeRoot(localEnv());
  const stdout = [];
  const stderr = [];
  let calls = 0;
  try {
    const code = runReset({
      root,
      env: {},
      argv: [CONFIRM_FLAG],
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
      runCompose: () => {
        calls += 1;
        const error = new Error('docker failed');
        error.stderr = 'Cannot connect to the Docker daemon';
        throw error;
      },
    });
    assert.equal(code, 1);
    assert.equal(calls, 1);
    assert.match(stderr.join('\n'), /Local demo reset failed/);
    assert.match(stderr.join('\n'), /Cannot connect to the Docker daemon/);
    assert.match(stderr.join('\n'), /safe to retry/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
