/** Browser-safe document metadata shared by the HR and employee document screens. */
export const DOCUMENT_BUCKET = 'employee-documents';
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_SIGNED_URL_TTL_SECONDS = 60;
export const DOCUMENT_CATEGORIES = ['IDENTITY', 'EMPLOYMENT', 'EDUCATION', 'CONTRACT', 'POLICY', 'OTHER'] as const;
export const DOCUMENT_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'text/plain'] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
