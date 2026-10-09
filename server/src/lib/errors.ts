export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'error',
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new HttpError(400, message, 'validation_failed', fields);
export const unauthorized = (message = 'Sign in to continue.') => new HttpError(401, message, 'unauthenticated');
export const forbidden = (message = 'You do not have permission to do that.') =>
  new HttpError(403, message, 'forbidden');
export const notFound = (message = 'Not found.') => new HttpError(404, message, 'not_found');
export const conflict = (message: string, code = 'conflict') => new HttpError(409, message, code);
