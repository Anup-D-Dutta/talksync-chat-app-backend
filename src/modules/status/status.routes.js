import { Router } from "express";
import { protect } from "../../middlewares/auth.js";
import { uploadMedia } from "../../middlewares/upload.middleware.js";
import * as controller from "./status.controller.js";

const router = Router();

router.use(protect);
router.get("/", controller.getFeed);
router.post("/", controller.createText);
router.post("/image", uploadMedia.single("file"), controller.createImage);
router.put("/:id/view", controller.markViewed);
router.get("/:id/viewers", controller.getViewers);
router.delete("/:id", controller.remove);

export default router;
