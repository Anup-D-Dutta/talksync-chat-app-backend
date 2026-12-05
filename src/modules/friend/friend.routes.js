import { Router } from "express";
import { protect } from "../../middlewares/auth.js";
import { getFriends } from "./friend.controller.js";

const router = Router();

router.get("/", protect, getFriends);

export default router;
