import { Router } from "express";
import { protect, requireAdmin } from "../../middlewares/auth.js";
import * as controller from "./admin.controller.js";

const router = Router();

// Every admin route requires a logged-in ADMIN (checked on the server)
router.use(protect, requireAdmin);
router.get("/stats", controller.getStats);
router.get("/users", controller.listUsers);
router.get("/users/:id", controller.getUser);
router.patch("/users/:id/ban", controller.setBan);
router.patch("/users/:id/role", controller.setRole);
router.get("/audit-log", controller.getAuditLog);

export default router;
