import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./admin.service.js";

export const getStats = asyncHandler(async (req, res) => {
    const data = await service.getStats({ range: req.query.range, tz: req.query.tz });
    res.json(new ApiResponse(200, "Admin stats fetched.", data));
});

export const listUsers = asyncHandler(async (req, res) => {
    const data = await service.listUsers(req.query);
    res.json(new ApiResponse(200, "Users fetched.", data));
});

export const getUser = asyncHandler(async (req, res) => {
    const data = await service.getUser(req.params.id);
    res.json(new ApiResponse(200, "User fetched.", data));
});

export const setBan = asyncHandler(async (req, res) => {
    const data = await service.setBan(req.user._id, req.params.id, req.body?.banned, req.body?.note);
    res.json(new ApiResponse(200, data.isBanned ? "User banned." : "User unbanned.", data));
});

export const setRole = asyncHandler(async (req, res) => {
    const data = await service.setRole(req.user._id, req.params.id, req.body?.role, req.body?.note);
    res.json(new ApiResponse(200, "Role updated.", data));
});

export const getAuditLog = asyncHandler(async (req, res) => {
    const data = await service.getAuditLog();
    res.json(new ApiResponse(200, "Audit log fetched.", data));
});
