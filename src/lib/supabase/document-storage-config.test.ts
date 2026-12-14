import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocumentStorageConfig } from './document-storage-config';

const serviceRoleJwt = `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.x`;

test('document storage configuration requires a valid URL and server-only privileged key', () => {
  assert.equal(getDocumentStorageConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co' }), null);
  assert.equal(getDocumentStorageConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', SUPABASE_STORAGE_SECRET_KEY: 'sb_publishable_x' }), null);
  assert.equal(getDocumentStorageConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', NEXT_PUBLIC_SUPABASE_STORAGE_SECRET_KEY: 'sb_secret_x' }), null);
  assert.deepEqual(getDocumentStorageConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', SUPABASE_STORAGE_SECRET_KEY: 'sb_secret_x' }), {
    url: 'https://project.supabase.co', secretKey: 'sb_secret_x', bucket: 'employee-documents',
  });
  assert.equal(getDocumentStorageConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', SUPABASE_STORAGE_SECRET_KEY: serviceRoleJwt })?.bucket, 'employee-documents');
});
