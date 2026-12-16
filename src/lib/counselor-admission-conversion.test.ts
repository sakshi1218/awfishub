import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const source = readFileSync(path.join(__dirname, 'counselor-admission-conversion.ts'), 'utf8');

test('admission and normalized identity advisory locks return a Prisma-decodable text value', () => {
  assert.match(source, /SELECT pg_advisory_xact_lock\(hashtextextended\(\$\{id\},0\)\)::text/);
  assert.match(source, /SELECT pg_advisory_xact_lock\(hashtextextended\(\$\{`\$\{email\}\|\$\{phone\}`\},0\)\)::text/);
  assert.ok(source.indexOf('hashtextextended(${id},0)') < source.indexOf('hashtextextended(${`${email}|${phone}`},0)'), 'admission lock remains before identity lock');
});
