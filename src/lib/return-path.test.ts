// Run: node --import tsx --test src/lib/return-path.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postLoginDestination, safeReturnPath, signInPathFor } from './return-path';

test('return path: accepts same-site paths, queries and fragments', () => {
  assert.equal(safeReturnPath('/tasks?tab=mine#today'), '/tasks?tab=mine#today');
  assert.equal(signInPathFor('/tasks?tab=mine'), '/login?next=%2Ftasks%3Ftab%3Dmine');
  assert.equal(postLoginDestination('?next=%2Ftasks%3Ftab%3Dmine'), '/tasks?tab=mine');
});

test('return path: rejects external, protocol-relative and unsafe destinations', () => {
  for (const value of [
    'https://evil.example/path',
    '//evil.example/path',
    '///evil.example/path',
    '/%2F%2Fevil.example/path',
    '/%5Cevil.example/path',
    '/\\evil.example/path',
    '/tasks\\..\\admin',
    'javascript:alert(1)',
    '/login',
    '/login/reset',
    `/${'a'.repeat(2048)}`,
  ]) {
    assert.equal(safeReturnPath(value), '/dashboard', value);
  }
  assert.equal(postLoginDestination('?next=https%3A%2F%2Fevil.example'), '/dashboard');
  assert.equal(signInPathFor('//evil.example'), '/login');
});

test('return path: malformed and missing input defaults to the home page', () => {
  for (const value of [null, undefined, 1, '', 'tasks']) {
    assert.equal(safeReturnPath(value), '/dashboard');
  }
  assert.equal(postLoginDestination(''), '/dashboard');
});
