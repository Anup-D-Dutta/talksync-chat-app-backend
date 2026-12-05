import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";

import * as authService from "./auth.service.js";

export const register = asyncHandler(async (req, res) => {
    const result = await authService.register(req.body);

    res.status(201).json(new ApiResponse(201, "User registered successfully", result));
});

export const login = asyncHandler(async (req, res) => {
    const result = await authService.login(req.body);

    res.json(new ApiResponse(200, "Login successful", result));
});
