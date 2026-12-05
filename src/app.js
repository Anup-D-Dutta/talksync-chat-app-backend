import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { errorMiddleware, notFoundMiddleware } from "./middlewares/error.js";
import { allowedOrigins } from "./config/env.js";
import { rateLimit, sanitizeBody, securityHeaders } from "./middlewares/security.js";
import { UPLOAD_ROOT } from "./utils/mediaStorage.js";
import authRoutes from "./modules/auth/index.js";
import userRoutes from "./modules/users/user.routes.js";
import requestRoutes from "./modules/requests/request.routes.js";
import chatRoutes from "./modules/chats/chat.routes.js";
import messageRoutes from "./modules/messages/message.routes.js";
import friendRoutes from "./modules/friend/friend.routes.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import statusRoutes from "./modules/status/status.routes.js";

const app = express();

// Don't advertise that this is Express
app.disable("x-powered-by");

// Needed for correct client IPs (rate limiting) when behind a proxy like Render/Nginx
if (process.env.TRUST_PROXY) {
    app.set("trust proxy", Number(process.env.TRUST_PROXY) || 1);
}

app.use(securityHeaders);

// Uptime check for the hosting service (Render "Health Check Path": /api/health)
app.get("/api/health", (req, res) => res.json({ ok: true }));

app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}));

// Uploaded photos / voice messages / avatars stored on this server
// (used when Cloudinary is unavailable). Files are served as plain media:
// never as web pages or scripts.
app.use(
    "/uploads",
    (req, res, next) => {
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        res.setHeader("X-Content-Type-Options", "nosniff");
        next();
    },
    express.static(UPLOAD_ROOT, {
        index: false,
        dotfiles: "deny",
        fallthrough: false,
        maxAge: "7d",
    })
);

// Small body limits stop huge payloads from overloading the server
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));
app.use(sanitizeBody);
app.use(cookieParser());
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Chat API Running 🚀",
    });
});

// ---- Rate limits (brute-force & spam protection) ----
app.use("/api/auth/login", rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyPrefix: "login:",
    message: "Too many login attempts. Try again in 15 minutes.",
}));

app.use("/api/auth/register", rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    keyPrefix: "register:",
    message: "Too many accounts created from this network. Try again later.",
}));

app.use("/api/requests/send", rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 50,
    keyPrefix: "req:",
    message: "Too many friend requests. Try again later.",
}));

app.use("/api/messages/media", rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 60,
    keyPrefix: "media:",
    message: "You're sending files too fast. Try again in a few minutes.",
}));

app.use("/api", rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    keyPrefix: "api:",
}));

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/chats", chatRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/friends", friendRoutes);
// Admin-only (role checked on the server for every request)
app.use("/api/admin", adminRoutes);

app.use("/api/status/image", rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 40,
    keyPrefix: "status:",
    message: "You're posting statuses too fast. Try again later.",
}));
app.use("/api/status", statusRoutes);

// Must be registered AFTER the routes, otherwise errors never reach it
app.use(notFoundMiddleware);
app.use(errorMiddleware);

export default app;
