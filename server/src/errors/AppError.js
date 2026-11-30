/**
 * Error with an HTTP status and a stable machine-readable code.
 */
export class AppError extends Error {
  /**
   * @param {number} status HTTP status to respond with
   * @param {string} code stable error code from PRODUCTION_PLAN.md § C4
   * @param {string} message safe, human-readable message
   * @param {unknown} [details] optional structured context
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isAppError = true;
    Error.captureStackTrace(this, AppError);
  }
}
