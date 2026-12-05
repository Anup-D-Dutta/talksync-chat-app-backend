import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const avatarDir = "src/uploads/avatars";

if (!fs.existsSync(avatarDir)) {
    fs.mkdirSync(avatarDir, { recursive: true });
}

const ALLOWED = {
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
};

const storage = multer.diskStorage({
    destination(req, file, cb) {
        cb(null, avatarDir);
    },

    // SECURITY: random file name; never use the user's file name/path
    filename(req, file, cb) {
        const ext = ALLOWED[file.mimetype]?.[0] || ".img";
        cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);
    },
});

function fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const allowedExt = ALLOWED[file.mimetype];

    // Both the type and the extension must be an allowed image
    if (!allowedExt || !allowedExt.includes(ext)) {
        const err = new Error("Only JPG, PNG and WEBP images are allowed.");
        err.statusCode = 400;
        return cb(err);
    }

    cb(null, true);
}

export const uploadAvatar = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
        fields: 5,
    },
});

/* Chat media: photos & voice messages (kept in memory, sent straight */
/* to Cloudinary, never written to disk) */

const MEDIA_TYPES = {
    "image/jpeg": "image",
    "image/png": "image",
    "image/webp": "image",
    "image/gif": "image",
    "audio/webm": "audio",
    "audio/ogg": "audio",
    "audio/mpeg": "audio",
    "audio/mp4": "audio",
    "audio/x-m4a": "audio",
    "audio/wav": "audio",
};

export const mediaKind = (mimetype = "") =>
    MEDIA_TYPES[mimetype.split(";")[0].trim().toLowerCase()] || null;

export const uploadMedia = multer({
    storage: multer.memoryStorage(),
    fileFilter(req, file, cb) {
        if (!mediaKind(file.mimetype)) {
            const err = new Error("Only images (JPG, PNG, WEBP, GIF) and voice messages are allowed.");
            err.statusCode = 400;
            return cb(err);
        }
        cb(null, true);
    },
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB
        files: 1,
        fields: 10,
    },
});
