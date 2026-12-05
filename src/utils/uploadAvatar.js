import fs from "fs";
import { storeMedia } from "./mediaStorage.js";

/**
 * Upload a profile photo (multer saved it to a temp file first).
 * Uses Cloudinary, or this server if Cloudinary is unavailable.
 */
export const uploadAvatar = async (filePath) => {
    try {
        const buffer = await fs.promises.readFile(filePath);

        const result = await storeMedia(buffer, {
            kind: "image",
            folder: "avatars",
            cloudinaryOptions: {
                transformation: [{ width: 512, height: 512, crop: "limit" }],
            },
        });

        return {
            public_id: result.public_id,
            url: result.url,
        };
    } finally {
        // Always delete the temp file
        fs.promises.unlink(filePath).catch(() => { });
    }
};
