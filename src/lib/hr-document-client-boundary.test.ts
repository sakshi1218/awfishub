import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('document client pages import shared constants without bundling server code', () => {
  for (const file of ['src/app/documents/page.tsx', 'src/app/hr/workspace/documents/page.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /from ['"]@\/lib\/hr-document-shared['"]/);
    assert.doesNotMatch(source, /from ['"]@\/lib\/hr-documents['"]/);
  }
  const shared = readFileSync('src/lib/hr-document-shared.ts', 'utf8');
  assert.doesNotMatch(shared, /node:|@prisma\/client|next\/server|server-only/);
});
