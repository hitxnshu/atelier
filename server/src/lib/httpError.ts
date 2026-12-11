export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export const unauthorized = (msg = 'Please sign in') => new HttpError(401, 'unauthorized', msg);
export const forbidden = () => new HttpError(403, 'forbidden', 'You do not have access to this');
export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);
export const conflict = (msg: string) => new HttpError(409, 'conflict', msg);
