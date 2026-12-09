// Run: node --import tsx --test src/lib/auth-paths.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAuthPath, requiresAuthenticatedPage } from './auth-paths';

test('auth pages use the authentication layout (with or without trailing slash)', () => {
  for (const path of ['/', '/login', '/login/', '/link', '/link/', '/auth/confirm', '/auth/confirm/', '/auth/set-password', '/auth/set-password/']) {
    assert.equal(isAuthPath(path), true, path);
  }
});

test('everything else keeps the dashboard layout', () => {
  for (const path of ['', null, undefined, '/dashboard', '/admin', '/employees', '/account-management', '/linked', '/link-x', '/login-help', '/auth', '/auth/', '/authx', '/auth/other', '/api/auth/login', '/x/login', '/LOGIN']) {
    assert.equal(isAuthPath(path as string), false, String(path));
  }
});

test('page authentication excludes public auth pages and every API path', () => {
  for (const path of ['/', '/login', '/link', '/auth/confirm', '/auth/set-password', '/api', '/api/me', '/api/auth/login', '/API/tasks']) {
    assert.equal(requiresAuthenticatedPage(path), false, path);
  }
  for (const path of ['/dashboard', '/tasks', '/accounts', '/admin']) {
    assert.equal(requiresAuthenticatedPage(path), true, path);
  }
});
