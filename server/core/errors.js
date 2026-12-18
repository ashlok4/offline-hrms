import { ZodError } from 'zod';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const badRequest = (message = 'Invalid request', details) => new ApiError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'Authentication required', code = 'UNAUTHENTICATED') => new ApiError(401, code, message);
export const forbidden = (message = 'You do not have permission to perform this action', details) => new ApiError(403, 'FORBIDDEN', message, details);
export const notFound = (message = 'Resource not found') => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (code = 'CONFLICT', message = 'Conflict') => new ApiError(409, code, message);

export const zodDetails = (err) =>
  err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));

export function notFoundHandler(req, res, next) {
  next(notFound(`Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = 500, code = 'INTERNAL', message = 'Internal server error', details;
  if (err instanceof ApiError) {
    ({ status, code, message, details } = err);
  } else if (err instanceof ZodError) {
    status = 400; code = 'VALIDATION_ERROR'; message = 'Validation failed'; details = zodDetails(err);
  } else if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    status = 400; code = 'VALIDATION_ERROR'; message = 'Malformed JSON body';
  } else if (err?.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request body too large';
  } else if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') { status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'File too large (max 2 MB)'; }
    else { status = 400; code = 'VALIDATION_ERROR'; message = 'Invalid upload'; }
  } else if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    status = 409; code = 'CONFLICT'; message = 'Operation conflicts with existing data';
  } else {
    console.error(err);
  }
  if (res.headersSent) return next(err);
  const body = { error: { code, message } };
  if (details !== undefined) body.error.details = details;
  res.status(status).json(body);
}
