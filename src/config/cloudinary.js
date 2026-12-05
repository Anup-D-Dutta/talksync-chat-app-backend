import { v2 as cloudinary } from "cloudinary";
import { ENV } from "./env.js";

cloudinary.config({
    cloud_name: ENV.CLOUDINARY_CLOUD_NAME,
    api_key: ENV.CLOUDINARY_API_KEY,
    api_secret: ENV.CLOUDINARY_API_SECRET,
});

cloudinary.api.ping()
    .then(() => console.log("✅ Cloudinary connected"))
    .catch((err) => console.error("Cloudinary error:", err.message || err));

export default cloudinary;
