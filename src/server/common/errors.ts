/**
 * Errors thrown by Member 2 services. Route handlers convert them into the
 * standard error envelope: { error: { code, message, fields? } }.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const unauthenticated = () =>
  new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');

export const forbidden = (message = 'You do not have permission to do this.') =>
  new ApiError(403, 'FORBIDDEN', message);

export const notFound = (message = 'The requested record was not found.') =>
  new ApiError(404, 'NOT_FOUND', message);

export const conflict = (code: string, message: string) => new ApiError(409, code, message);

export const validationError = (fields: Record<string, string>, message = 'Some fields are invalid.') =>
  new ApiError(400, 'VALIDATION_ERROR', message, fields);
