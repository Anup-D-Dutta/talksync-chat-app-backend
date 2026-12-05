/**
 * Security middleware written without extra packages.
 *  - securityHeaders: basic hardening headers (like a mini "helmet")
 *  - sanitizeBody:    blocks MongoDB operator injection ({ "$gt": "" } etc.)
 *  - rateLimit:       limits how many requests one IP can make
 */

export const securityHeaders = (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    // The API only returns JSON, so nothing should ever be loaded/run from it
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");

    if (process.env.NODE_ENV === "production") {
        res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }

    next();
};

/**
 * Remove keys that start with "$" or contain "." from the request body,
 * so attackers can't send things like { "email": { "$ne": null } }
 * to bypass login or read other users' data.
 */
const clean = (value, depth = 0) => {
    if (depth > 10) return undefined;

    if (Array.isArray(value)) {
        return value.map((v) => clean(v, depth + 1));
    }

    if (value && typeof value === "object") {
        const out = {};
        for (const [key, v] of Object.entries(value)) {
            if (key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor" || key === "prototype") {
                continue;
            }
            out[key] = clean(v, depth + 1);
        }
        return out;
    }

    return value;
};

export const sanitizeBody = (req, res, next) => {
    if (req.body && typeof req.body === "object") {
        req.body = clean(req.body);
    }

    if (req.params && typeof req.params === "object") {
        for (const key of Object.keys(req.params)) {
            if (typeof req.params[key] !== "string") delete req.params[key];
        }
    }

    next();
};

/**
 * Simple in-memory rate limiter (fine for a single server).
 * rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: "..." })
 */
export const rateLimit = ({ windowMs, max, message, keyPrefix = "" }) => {
    const hits = new Map(); // key -> { count, resetAt }

    // Clean up old entries so memory doesn't grow forever
    setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits) {
            if (entry.resetAt <= now) hits.delete(key);
        }
    }, Math.min(windowMs, 60 * 1000)).unref();

    return (req, res, next) => {
        const key = keyPrefix + (req.ip || req.socket?.remoteAddress || "unknown");
        const now = Date.now();

        let entry = hits.get(key);

        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }

        entry.count += 1;

        res.setHeader("RateLimit-Limit", String(max));
        res.setHeader("RateLimit-Remaining", String(Math.max(0, max - entry.count)));

        if (entry.count > max) {
            const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
            res.setHeader("Retry-After", String(retryAfter));
            return res.status(429).json({
                success: false,
                message: message || "Too many requests. Please try again later.",
            });
        }

        next();
    };
};
