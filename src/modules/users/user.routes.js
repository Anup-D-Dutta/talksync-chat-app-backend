import { Router } from "express";

import * as controller from "./user.controller.js";
import { protect } from "../../middlewares/auth.js";
import { uploadAvatar } from "../../middlewares/upload.middleware.js";

const router = Router();

router.get("/me", protect, controller.getProfile);
router.get("/search", protect, controller.searchUsers);
router.put("/profile", protect, controller.updateProfile);
router.put("/pins/:chatId", protect, controller.togglePin);
router.put("/avatar", protect, uploadAvatar.single("avatar"), controller.updateAvatar);

export default router;
