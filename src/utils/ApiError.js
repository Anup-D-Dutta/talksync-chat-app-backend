export default class ApiError extends Error {
    constructor(statusCode, message, reason = undefined) {
        super(message);

        // e.g. "ACCOUNT_SUSPENDED" so the frontend can react to it
        this.reason = reason;

        this.success = false;

        this.statusCode = statusCode;

        Error.captureStackTrace(this, this.constructor);
    }
}
