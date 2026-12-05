import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";
import path from "path";

dotenv.config();

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

const file = path.resolve("./src/uploads/avatars/1786300398188-693872527.jpg");

console.log(file);

try {

    const res = await cloudinary.uploader.upload(file, {
        folder: "TalkSync/Test",
    });

    console.log(res);

} catch (err) {

    console.log(err);

}