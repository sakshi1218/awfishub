import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { DOCUMENT_BUCKET } from '@/lib/hr-document-shared';
import type { DocumentStorage } from '@/lib/hr-documents';
import { getDocumentStorageConfig } from './document-storage-config';

/** The privileged storage client is server-only and uses a fixed private bucket. */
export function createEmployeeDocumentStorage(): DocumentStorage | null {
  const config = getDocumentStorageConfig();
  if (!config) return null;
  const client = createClient(config.url, config.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const bucket = client.storage.from(DOCUMENT_BUCKET);
  return {
    async upload(objectKey, bytes, mimeType) {
      const { error } = await bucket.upload(objectKey, bytes, { contentType: mimeType, upsert: false, cacheControl: '60' });
      if (error) throw new Error('StorageUploadFailed');
    },
    async remove(objectKey) {
      const { error } = await bucket.remove([objectKey]);
      if (error) throw new Error('StorageCleanupFailed');
    },
    async createSignedUrl(objectKey, expiresIn, download) {
      const options = download ? { download } : { download: false };
      const { data, error } = await bucket.createSignedUrl(objectKey, expiresIn, options);
      if (error || !data?.signedUrl) throw new Error('StorageSignedUrlFailed');
      return data.signedUrl;
    },
  };
}
