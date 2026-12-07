import { Router } from "express";
import * as controller from "./message.controller.js";
import { uploadMedia } from "../../middlewares/upload.middleware.js";
import { protect } from "../../middlewares/auth.js";

const router = Router();

router.post("/", protect, controller.sendMessage);
router.post("/media", protect, uploadMedia.single("file"), controller.sendMediaMessage);
router.put("/:id/reactions", protect, controller.reactToMessage);
router.put("/:id/star", protect, controller.toggleStar);
// must be before "/:id" style routes
router.get("/calls", protect, controller.getCallHistory);
router.get("/starred", protect, controller.getStarredMessages);
router.put("/chat/:chatId/read", protect, controller.markChatAsRead);
router.get("/chat/:chatId", protect, controller.getMessages);
router.put("/:id", protect, controller.editMessage);
router.delete("/:id", protect, controller.deleteMessage);
router.delete("/chat/:chatId/clear", protect, controller.clearChatMessages);
router.put("/read/:id", protect, controller.markAsRead);

export default router;
