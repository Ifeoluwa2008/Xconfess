const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { validateQuarantines } = require('../check-test-quarantine');

function createFixtureRoot(source = "test.skip('eventually recovers', () => {});") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xconfess-quarantine-'));
  const sourcePath = path.join(root, 'xconfess-backend', 'test', 'sample.spec.ts');
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
  fs.writeFileSync(sourcePath, source);
  return root;
}

function validEntry() {
  return {
    file: 'xconfess-backend/test/sample.spec.ts',
    testName: 'eventually recovers',
    owner: '@maintainer',
    expiresAt: '2026-12-31',
    classification: 'infrastructure',
    reason: 'Runner intermittently fails during startup.',
    issue: '#604',
  };
}

test('accepts a registered static skip with complete, active metadata', (t) => {
  const root = createFixtureRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(
    validateQuarantines(
      { quarantines: [validEntry()] },
      root,
      ['xconfess-backend/test'],
      '2026-12-21',
    ),
    [],
  );
});

test('reports unregistered skips and quarantines that no longer match source', (t) => {
  const root = createFixtureRoot(
    "it.skip('newly skipped test', () => {});",
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const failures = validateQuarantines(
    { quarantines: [validEntry()] },
    root,
    ['xconfess-backend/test'],
    '2026-12-21',
  );
  assert.ok(failures.some((failure) => failure.includes('newly skipped test')));
  assert.ok(failures.some((failure) => failure.includes('no longer') || failure.includes('not a static skip')));
});

test('rejects expired dates, malformed entries, and unsafe file paths', (t) => {
  const root = createFixtureRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const entry = {
    ...validEntry(),
    expiresAt: '2026-12-20',
    file: '../../outside.spec.ts',
    owner: 'not a github handle!',
    issue: '#0',
    unexpected: true,
  };

  const failures = validateQuarantines(
    { quarantines: [null, entry] },
    root,
    ['xconfess-backend/test'],
    '2026-12-21',
  );
  assert.ok(failures.some((failure) => failure.includes('must be an object')));
  assert.ok(failures.some((failure) => failure.includes('Unknown field')));
  assert.ok(failures.some((failure) => failure.includes('expired on')));
  assert.ok(failures.some((failure) => failure.includes('GitHub username')));
  assert.ok(failures.some((failure) => failure.includes('tracking issue')));
  assert.ok(failures.some((failure) => failure.includes('stay inside the repository')));
});

test('rejects impossible dates and dynamic test names', (t) => {
  const root = createFixtureRoot(
    "test.skip(dynamicName, () => {});",
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const entry = { ...validEntry(), expiresAt: '2026-02-30' };

  const failures = validateQuarantines(
    { quarantines: [entry] },
    root,
    ['xconfess-backend/test'],
    '2026-12-21',
  );
  assert.ok(failures.some((failure) => failure.includes('real ISO date')));
  assert.ok(failures.some((failure) => failure.includes('static test name')));
});

test('does not treat runtime conditional skips as static quarantines', (t) => {
  const root = createFixtureRoot('if (featureUnavailable) test.skip();');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(
    validateQuarantines(
      { quarantines: [] },
      root,
      ['xconfess-backend/test'],
      '2026-12-21',
    ),
    [],
  );
});

test('fails closed when the manifest shape is malformed', () => {
  assert.deepEqual(
    validateQuarantines(null, process.cwd(), [], '2026-12-21'),
    ['test-quarantine.json must contain an object.'],
  );
});
