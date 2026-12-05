import { Router } from "express";

import * as controller from "./request.controller.js";

import { protect } from "../../middlewares/auth.js";

const router = Router();

router.post("/send", protect, controller.sendRequest);
router.put("/accept/:id", protect, controller.acceptRequest);
router.delete("/reject/:id", protect, controller.rejectRequest);
router.get("/pending", protect, controller.getPendingRequests);
router.get("/count", protect, controller.getPendingRequestCount);

export default router;
