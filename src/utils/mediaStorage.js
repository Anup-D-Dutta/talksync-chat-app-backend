import fs from "fs";
import path from "path";
import crypto from "crypto";

import cloudinary from "../config/cloudinary.js";
import ApiError from "./ApiError.js";

/**
 * Stores photos / voice messages / avatars.
 *
 * 1. Tries Cloudinary (best for production: CDN, resizing).
 * 2. If Cloudinary fails (blocked network, 403, bad keys…), saves the file
 *    on this server in src/uploads/ and serves it from /uploads/...
 *
 * Set MEDIA_STORAGE=local in .env to always store files on this server.
 */

export const UPLOAD_ROOT = path.resolve(process.cwd(), "src", "uploads");

// After a Cloudinary failure, skip it for a while so uploads stay fast
const CLOUDINARY_RETRY_AFTER_MS = 10 * 60 * 1000;
let cloudinaryDownUntil = 0;

const startsWith = (buf, bytes, offset = 0) =>
    bytes.every((b, i) => buf[offset + i] === b);

const ascii = (buf, start, end) => buf.subarray(start, end).toString("latin1");

/**
 * Identify the file from its first bytes (never trust the name or the
 * browser-provided type). Returns { kind, ext } or null.
 */
export const detectFileType = (buf) => {
    if (!buf || buf.length < 12) return null;

    // Images
    if (startsWith(buf, [0xff, 0xd8, 0xff])) return { kind: "image", ext: "jpg" };
    if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "image", ext: "png" };
    if (ascii(buf, 0, 6) === "GIF87a" || ascii(buf, 0, 6) === "GIF89a") return { kind: "image", ext: "gif" };
    if (ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WEBP") return { kind: "image", ext: "webp" };

    // Audio
    if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: "audio", ext: "webm" };      // WebM (Chrome/Edge/Firefox recordings)
    if (ascii(buf, 0, 4) === "OggS") return { kind: "audio", ext: "ogg" };
    if (ascii(buf, 0, 4) === "RIFF" && ascii(buf, 8, 12) === "WAVE") return { kind: "audio", ext: "wav" };
    if (ascii(buf, 4, 8) === "ftyp") return { kind: "audio", ext: "m4a" };                    // MP4/M4A (Safari recordings)
    if (ascii(buf, 0, 3) === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return { kind: "audio", ext: "mp3" };

    return null;
};

const uploadToCloudinary = (buffer, options) =>
    new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { timeout: 20000, ...options },
            (err, result) => (err ? reject(err) : resolve(result))
        );
        stream.end(buffer);
    });

const saveLocally = async (buffer, folder, ext) => {
    const dir = path.join(UPLOAD_ROOT, folder);
    await fs.promises.mkdir(dir, { recursive: true });

    const name = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}.${ext}`;
    await fs.promises.writeFile(path.join(dir, name), buffer, { flag: "wx" });

    return {
        public_id: `local/${folder}/${name}`,
        // Relative URL: the frontend adds the API address in front of it
        url: `/uploads/${folder}/${name}`,
        bytes: buffer.length,
        storage: "local",
    };
};

/**
 * @param buffer  file contents
 * @param kind    "image" | "audio" (what the caller expects)
 * @param folder  "chat/images" | "chat/voice" | "avatars"
 */
export const storeMedia = async (buffer, { kind, folder, cloudinaryOptions = {} }) => {
    const detected = detectFileType(buffer);

    if (!detected || detected.kind !== kind) {
        throw new ApiError(400, kind === "image"
            ? "That file isn't a valid JPG, PNG, WEBP or GIF image."
            : "That file isn't a valid audio recording.");
    }

    const useCloudinary =
        process.env.MEDIA_STORAGE !== "local" && Date.now() > cloudinaryDownUntil;

    if (useCloudinary) {
        try {
            const result = await uploadToCloudinary(buffer, {
                folder: `TalkSync/${folder}`,
                resource_type: kind === "image" ? "image" : "video", // Cloudinary stores audio as "video"
                ...cloudinaryOptions,
            });

            return {
                public_id: result.public_id,
                url: result.secure_url,
                bytes: result.bytes,
                width: result.width,
                height: result.height,
                duration: result.duration,
                storage: "cloudinary",
            };
        } catch (err) {
            const reason = err?.message || err?.error?.message || String(err);
            cloudinaryDownUntil = Date.now() + CLOUDINARY_RETRY_AFTER_MS;

            console.warn(
                `⚠️  Cloudinary upload failed (${reason}). Saving on this server instead; ` +
                "Cloudinary will be retried in 10 minutes. Set MEDIA_STORAGE=local in .env to skip Cloudinary."
            );
        }
    }

    return saveLocally(buffer, folder, detected.ext);
};
