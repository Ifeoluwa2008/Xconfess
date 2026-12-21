const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { checkClientBoundaries } = require('../check-frontend-boundaries');

function createProject(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xconfess-boundaries-'));
  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
  return root;
}

test('allows browser-safe modules and public environment configuration', (t) => {
  const root = createProject({
    'app/page.tsx': [
      '"use client";',
      'import { endpoint } from "./lib/endpoint";',
      'export const url = endpoint(process.env.NEXT_PUBLIC_API_URL);',
      'export const environment = process.env.NODE_ENV;',
    ].join('\n'),
    'app/lib/endpoint.ts': 'export const endpoint = (value: string) => value;',
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(checkClientBoundaries(root), []);
});

test('rejects private environment access and Node dependencies anywhere in a client graph', (t) => {
  const root = createProject({
    'app/page.tsx': '"use client"; import { load } from "./lib/shared"; load();',
    'app/lib/shared.ts': [
      'import { readFileSync } from "node:fs";',
      'import { DataSource } from "typeorm";',
      'export const load = () => process.env.DATABASE_URL;',
      'export const token = process.env["JWT_SECRET"];',
      'export const settings = process.env;',
    ].join('\n'),
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const failures = checkClientBoundaries(root);
  assert.ok(failures.some((failure) => failure.includes('DATABASE_URL')));
  assert.ok(failures.some((failure) => failure.includes('"typeorm"')));
  assert.ok(failures.some((failure) => failure.includes('JWT_SECRET')));
  assert.ok(failures.some((failure) => failure.includes('"node:fs"')));
});

test('rejects server-only markers and imports of API route handlers', (t) => {
  const root = createProject({
    'app/page.tsx': '"use client"; import "./lib/server"; import "./api/private/route";',
    'app/lib/server.ts': 'import "server-only"; export const serverValue = 1;',
    'app/api/private/route.ts': 'export async function GET() { return Response.json({}); }',
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const failures = checkClientBoundaries(root);
  assert.ok(failures.some((failure) => failure.includes('"server-only"')));
  assert.ok(failures.some((failure) => failure.includes('server route')));
});
