const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const repositoryRoot = path.resolve(__dirname, '..');
const manifestPath = path.join(repositoryRoot, '.github', 'test-quarantine.json');
const scanRoots = [
  'xconfess-frontend/app',
  'xconfess-frontend/tests',
  'xconfess-backend/src',
  'xconfess-backend/test',
  'scripts/__tests__',
];
const REQUIRED_FIELDS = [
  'file',
  'testName',
  'owner',
  'expiresAt',
  'classification',
  'reason',
  'issue',
];
const VALID_FIELDS = new Set(REQUIRED_FIELDS);
const TEST_FUNCTIONS = new Set(['test', 'it', 'describe']);

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(entryPath);
    return /\.(?:ts|tsx|js|jsx)$/.test(entry.name) ? [entryPath] : [];
  });
}

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function validateQuarantines(manifest, root, roots, today) {
  const failures = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['test-quarantine.json must contain an object.'];
  }
  if (!Array.isArray(manifest.quarantines)) {
    return ['test-quarantine.json must contain a quarantines array.'];
  }
  for (const field of Object.keys(manifest)) {
    if (field !== 'quarantines') {
      failures.push(`Unknown manifest field: ${field}`);
    }
  }

  const registered = new Map();
  for (const [index, entry] of manifest.quarantines.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      failures.push(`Quarantine entry ${index + 1} must be an object.`);
      continue;
    }

    for (const field of Object.keys(entry)) {
      if (!VALID_FIELDS.has(field)) {
        failures.push(`Quarantine entry ${index + 1} has unknown field "${field}".`);
      }
    }
    for (const field of REQUIRED_FIELDS) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) {
        failures.push(`Quarantine entry ${index + 1} is missing a valid ${field}.`);
      }
    }

    if (typeof entry.file !== 'string' || typeof entry.testName !== 'string') {
      continue;
    }
    const normalizedFile = entry.file.split(path.sep).join('/');
    const key = `${normalizedFile}::${entry.testName}`;
    if (registered.has(key)) failures.push(`Duplicate quarantine entry: ${key}`);
    registered.set(key, entry);

    const absoluteFile = path.resolve(root, normalizedFile);
    const relativeToRoot = path.relative(root, absoluteFile);
    if (
      path.isAbsolute(normalizedFile) ||
      relativeToRoot === '..' ||
      relativeToRoot.startsWith(`..${path.sep}`)
    ) {
      failures.push(`Quarantine file must stay inside the repository: ${key}`);
    } else if (!fs.existsSync(absoluteFile) || !fs.statSync(absoluteFile).isFile()) {
      failures.push(`Quarantine source file does not exist: ${key}`);
    } else if (
      !roots.some((scanRoot) => {
        const absoluteScanRoot = path.resolve(root, scanRoot);
        return absoluteFile.startsWith(`${absoluteScanRoot}${path.sep}`);
      })
    ) {
      failures.push(`Quarantine file is outside the scanned test roots: ${key}`);
    }

    if (
      typeof entry.owner === 'string' &&
      !/^@?[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(entry.owner)
    ) {
      failures.push(`Quarantine owner must be a GitHub username: ${key}`);
    }
    if (typeof entry.expiresAt === 'string') {
      if (!isCalendarDate(entry.expiresAt)) {
        failures.push(`Quarantine expiry must be a real ISO date (YYYY-MM-DD): ${key}`);
      } else if (entry.expiresAt < today) {
        failures.push(`Quarantine expired on ${entry.expiresAt}: ${key}`);
      }
    }
    if (
      typeof entry.classification === 'string' &&
      !['product', 'infrastructure'].includes(entry.classification)
    ) {
      failures.push(`Classification must be product or infrastructure: ${key}`);
    }
    if (typeof entry.issue === 'string' && !/^#[1-9]\d*$/.test(entry.issue)) {
      failures.push(`Quarantine must reference its tracking issue as #number: ${key}`);
    }
  }

  const skippedTests = new Set();
  for (const scanRoot of roots) {
    const absoluteScanRoot = path.resolve(root, scanRoot);
    if (!fs.existsSync(absoluteScanRoot) || !fs.statSync(absoluteScanRoot).isDirectory()) {
      failures.push(`Test quarantine scan root does not exist: ${scanRoot}`);
      continue;
    }
    for (const filePath of walk(absoluteScanRoot)) {
      const source = fs.readFileSync(filePath, 'utf8');
      const relativeFile = path.relative(root, filePath).split(path.sep).join('/');
      const sourceFile = ts.createSourceFile(
        filePath,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      function inspect(node) {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'skip' &&
          ts.isIdentifier(node.expression.expression) &&
          TEST_FUNCTIONS.has(node.expression.expression.text)
        ) {
          const name = node.arguments[0];
          if (name && ts.isStringLiteralLike(name) && name.text.trim()) {
            skippedTests.add(`${relativeFile}::${name.text}`);
          } else if (
            node.arguments.length > 0 &&
            !(node.arguments[1] && ts.isStringLiteralLike(node.arguments[1]))
          ) {
            failures.push(`Skipped test must use a static test name: ${relativeFile}`);
          }
        }
        if (
          ts.isPropertyAccessExpression(node) &&
          node.name.text === 'skip' &&
          ts.isIdentifier(node.expression) &&
          TEST_FUNCTIONS.has(node.expression.text) &&
          ts.isPropertyAccessExpression(node.parent) &&
          node.parent.name.text === 'each'
        ) {
          failures.push(`Skipped test cases created with ".skip.each" must be registered explicitly: ${relativeFile}`);
        }
        ts.forEachChild(node, inspect);
      }
      inspect(sourceFile);
    }
  }

  for (const skippedTest of skippedTests) {
    if (!registered.has(skippedTest)) {
      failures.push(`Skipped test is not registered for triage: ${skippedTest}`);
    }
  }
  for (const [key] of registered) {
    if (!skippedTests.has(key)) {
      failures.push(`Quarantined test is not a static skip in source: ${key}`);
    }
  }
  return failures;
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const failures = validateQuarantines(manifest, repositoryRoot, scanRoots, today);
  if (failures.length) {
    console.error(`Test quarantine validation failed (${failures.length} issue(s)):\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Validated ${manifest.quarantines.length} test quarantine(s); all entries have an owner, valid expiry, and tracking issue.`);
}

if (require.main === module) main();

module.exports = { validateQuarantines };
