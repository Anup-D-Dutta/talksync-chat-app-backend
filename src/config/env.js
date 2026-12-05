import dotenv from "dotenv";

dotenv.config();

export const ENV = {
    PORT: process.env.PORT,
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: process.env.JWT_SECRET,
    CLIENT_URL: process.env.CLIENT_URL,

    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};

// SECURITY: refuse to start without the secrets the app depends on
const required = ["DATABASE_URL", "JWT_SECRET"];
const missing = required.filter((key) => !process.env[key]);

if (missing.length) {
    console.error(`❌ Missing required environment variables: ${missing.join(", ")}`);
    process.exit(1);
}

if (process.env.JWT_SECRET.length < 32) {
    const msg = "JWT_SECRET is too short. Use at least 32 random characters " +
        "(e.g. run: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\")";
    if (process.env.NODE_ENV === "production") {
        console.error("❌ " + msg);
        process.exit(1);
    }
    console.warn("⚠️  " + msg);
}

/**
 * CLIENT_URL may contain several comma-separated origins, e.g.
 * CLIENT_URL=http://localhost:5173,https://192.168.1.5:5173
 * (useful when testing calls from a phone on the same Wi-Fi).
 */
const configuredOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

// Any port on localhost / 127.0.0.1 (Vite switches to 5174, 5175… when 5173 is busy)
const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const isDev = process.env.NODE_ENV !== "production";

/**
 * Used by both Express CORS and Socket.io.
 * Allows the origins in CLIENT_URL, plus any localhost port in development.
 */
export const allowedOrigins = (origin, callback) => {
    // Same-origin requests, Postman, curl, mobile apps send no Origin header
    if (!origin) return callback(null, true);

    if (configuredOrigins.includes(origin) || (isDev && LOCALHOST.test(origin))) {
        return callback(null, true);
    }

    console.warn(`CORS blocked origin: ${origin} (add it to CLIENT_URL in .env)`);
    return callback(null, false);
};
