import { Router } from "express";

import { protect } from "../../middlewares/auth.js";

import * as controller from "./chat.controller.js";

const router = Router();

router.post("/private", protect, controller.createPrivateChat);
router.post("/group", protect, controller.createGroupChat);
router.get("/", protect, controller.getMyChats);
router.get("/:id", protect, controller.getChatDetails);
router.put("/group/:id", protect, controller.renameGroup);
router.put("/group/:id/members", protect, controller.addMembers);
router.delete("/group/:id/member/:userId", protect, controller.removeMember);
router.delete("/leave/:id", protect, controller.leaveGroup);
// private: any member, group: admin only
router.delete("/:id", protect, controller.deleteChat);

export default router;
