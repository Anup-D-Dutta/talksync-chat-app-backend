export const notFoundMiddleware = (req, res) => {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
};

// eslint-disable-next-line no-unused-vars
export const errorMiddleware = (err, req, res, next) => {
    let status = err.statusCode || 500;
    let message = err.message || "Internal Server Error";

    // Invalid MongoDB ObjectId (e.g. /api/chats/abc)
    if (err.name === "CastError") {
        status = 400;
        message = `Invalid ${err.path}.`;
    }

    // Duplicate key (unique index)
    if (err.code === 11000) {
        status = 400;
        message = `${Object.keys(err.keyValue || {}).join(", ") || "Value"} already exists.`;
    }

    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
        status = 401;
        message = "Session expired. Please log in again.";
    }

    // Multer errors (file too large, wrong type)
    if (err.name === "MulterError") {
        status = 400;
    }

    if (err.type === "entity.too.large") {
        status = 413;
        message = "Request is too large.";
    }

    if (err.type === "entity.parse.failed") {
        status = 400;
        message = "Invalid JSON.";
    }

    if (status >= 500) {
        console.error(err);
        // SECURITY: never show internal error details (DB errors, file paths…) to users
        if (process.env.NODE_ENV === "production") {
            message = "Something went wrong. Please try again.";
        }
    }

    res.status(status).json({
        success: false,
        message,
        ...(err.reason ? { reason: err.reason } : {}),
    });
};
