import { Router } from "express";

import * as controller from "./auth.controller.js";

import { validate } from "../../middlewares/validate.js";

import {
    loginSchema,
    registerSchema,
} from "./auth.validation.js";

const router = Router();

router.post("/register", validate(registerSchema), controller.register);
router.post("/login", validate(loginSchema), controller.login);

export default router;
