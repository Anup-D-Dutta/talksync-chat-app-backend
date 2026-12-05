import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as userService from "./user.service.js";

export const getProfile = asyncHandler(async (req, res) => {
    const user = await userService.getProfile(req.user._id);

    res.json(new ApiResponse(200, "Profile fetched successfully", user));
});

export const searchUsers = asyncHandler(async (req, res) => {
    // Accept both ?keyword= and ?q=
    const keyword = req.query.keyword ?? req.query.q ?? "";

    const users = await userService.searchUsers(String(keyword), req.user._id);

    res.json(new ApiResponse(200, "Users fetched successfully", users));
});

export const updateProfile = asyncHandler(async (req, res) => {
    const user = await userService.updateProfile(req.user._id, req.body);

    res.json(new ApiResponse(200, "Profile updated successfully.", user));
});

export const togglePin = asyncHandler(async (req, res) => {
    const pinnedChats = await userService.togglePin(req.user._id, req.params.chatId);

    res.json(new ApiResponse(200, "Pinned chats updated.", { pinnedChats }));
});

export const updateAvatar = asyncHandler(async (req, res) => {
    const user = await userService.updateAvatar(req.user._id, req.file);

    res.json(new ApiResponse(200, "Avatar updated successfully.", user));
});
