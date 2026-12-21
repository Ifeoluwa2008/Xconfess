const fs = require('node:fs');
const { builtinModules } = require('node:module');
const path = require('node:path');
const ts = require('typescript');

const frontendRoot = path.resolve(__dirname, '..', 'xconfess-frontend');
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];
const FORBIDDEN_PACKAGES = new Set([
  'server-only',
  'next/headers',
  'next/server',
  '@prisma/client',
  'bullmq',
  'dotenv',
  'ioredis',
  'nodemailer',
  'pg',
  'typeorm',
]);
const FORBIDDEN_BUILTINS = new Set(
  builtinModules.map((name) => name.replace(/^node:/, '')),
);

function isSourceFile(filePath) {
  return SOURCE_EXTENSIONS.includes(path.extname(filePath));
}

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', '.git', '__tests__', 'tests'].includes(entry.name)) return [];
      return walk(entryPath);
    }
    return isSourceFile(entryPath) &&
      !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name) &&
      !/\.example\.[cm]?[jt]sx?$/.test(entry.name)
      ? [entryPath]
      : [];
  });
}

function hasUseClientDirective(sourceFile) {
  for (const statement of sourceFile.statements) {
    if (
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression)
    ) {
      if (statement.expression.text === 'use client') return true;
      continue;
    }
    break;
  }
  return false;
}

function isProcessEnv(expression) {
  if (
    ts.isPropertyAccessExpression(expression) &&
    expression.name.text === 'env' &&
    ts.isIdentifier(expression.expression)
  ) {
    return expression.expression.text === 'process';
  }
  return ts.isElementAccessExpression(expression) &&
    ts.isIdentifier(expression.expression) &&
    expression.expression.text === 'process' &&
    expression.argumentExpression &&
    ts.isStringLiteralLike(expression.argumentExpression) &&
    expression.argumentExpression.text === 'env';
}

function envAccess(node) {
  if (ts.isPropertyAccessExpression(node) && isProcessEnv(node.expression)) {
    return node.name.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    isProcessEnv(node.expression)
  ) {
    return node.argumentExpression &&
      ts.isStringLiteralLike(node.argumentExpression)
      ? node.argumentExpression.text
      : null;
  }
  if (isProcessEnv(node)) {
    const parent = node.parent;
    if (
      (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
      (ts.isElementAccessExpression(parent) && parent.expression === node)
    ) {
      return undefined;
    }
    return null;
  }
  return undefined;
}

function importedModules(sourceFile) {
  const modules = [];
  for (const statement of sourceFile.statements) {
    if (
      (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) ||
      (ts.isExportDeclaration(statement) && statement.isTypeOnly)
    ) {
      continue;
    }
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      modules.push(statement.moduleSpecifier.text);
    }
  }
  function inspect(node) {
    if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      ((node.expression.kind === ts.SyntaxKind.ImportKeyword) ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      modules.push(node.arguments[0].text);
    }
    ts.forEachChild(node, inspect);
  }
  inspect(sourceFile);
  return modules;
}

function resolveLocalImport(specifier, importer, root) {
  let base;
  if (specifier.startsWith('@/')) {
    base = path.resolve(root, specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(importer), specifier);
  } else {
    return null;
  }

  const candidates = [
    base,
    ...SOURCE_EXTENSIONS.map((extension) => `${base}${extension}`),
    ...SOURCE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ];
  return candidates.find((candidate) =>
    fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
  ) ?? null;
}

function isForbiddenBuiltin(specifier) {
  const normalized = specifier.startsWith('node:')
    ? specifier.slice('node:'.length)
    : specifier;
  const rootModule = normalized.split('/')[0];
  return FORBIDDEN_BUILTINS.has(rootModule);
}

function isForbiddenPackage(specifier) {
  return FORBIDDEN_PACKAGES.has(specifier) || specifier.startsWith('@nestjs/');
}

function isServerRoute(filePath, root) {
  const relativePath = path.relative(root, filePath).split(path.sep).join('/');
  return /^app\/api\/(?:.*\/)?route\.[cm]?[jt]sx?$/.test(relativePath);
}

function checkClientBoundaries(root = frontendRoot) {
  const sourceFiles = walk(root);
  const clientEntries = [];
  for (const filePath of sourceFiles) {
    const source = fs.readFileSync(filePath, 'utf8');
    const sourceFile = ts.createSourceFile(
      filePath,
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    if (hasUseClientDirective(sourceFile)) clientEntries.push(filePath);
  }

  const failures = new Set();
  for (const entry of clientEntries) {
    const visited = new Set();
    const pending = [entry];
    while (pending.length > 0) {
      const filePath = pending.pop();
      if (visited.has(filePath)) continue;
      visited.add(filePath);
      const source = fs.readFileSync(filePath, 'utf8');
      const sourceFile = ts.createSourceFile(
        filePath,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      const relativePath = path.relative(root, filePath).split(path.sep).join('/');

      if (isServerRoute(filePath, root)) {
        failures.add(`${path.relative(root, entry)} imports server route ${relativePath}`);
      }

      function inspect(node) {
        const accessedEnv = envAccess(node);
        if (
          accessedEnv !== undefined &&
          (accessedEnv === null ||
            (accessedEnv !== 'NODE_ENV' && !accessedEnv.startsWith('NEXT_PUBLIC_')))
        ) {
          const name = accessedEnv ?? 'dynamic process.env access';
          failures.add(`${path.relative(root, entry)} reaches private environment variable ${name} in ${relativePath}`);
        }
        ts.forEachChild(node, inspect);
      }
      inspect(sourceFile);

      for (const specifier of importedModules(sourceFile)) {
        if (isForbiddenPackage(specifier) || isForbiddenBuiltin(specifier)) {
          failures.add(`${path.relative(root, entry)} imports forbidden server dependency "${specifier}" from ${relativePath}`);
          continue;
        }
        const localPath = resolveLocalImport(specifier, filePath, root);
        if (localPath) pending.push(localPath);
      }
    }
  }
  return [...failures].sort();
}

function main() {
  const failures = checkClientBoundaries();
  if (failures.length > 0) {
    console.error(`Frontend client/server boundary violations (${failures.length}):\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
    return;
  }
  console.log('Frontend client/server boundaries validated.');
}

if (require.main === module) main();

module.exports = { checkClientBoundaries };
