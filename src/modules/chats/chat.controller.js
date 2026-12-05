import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./chat.service.js";

// POST /api/chats/private — create private chat
export const createPrivateChat = asyncHandler(async (req, res) => {
    const chat = await service.createPrivateChat(req.user._id, req.body.receiverId);

    res.status(201).json(new ApiResponse(201, "Private chat created successfully.", chat));
});

// POST /api/chats/group — create group chat
export const createGroupChat = asyncHandler(async (req, res) => {
    const { name, members } = req.body;

    const chat = await service.createGroupChat(req.user._id, name, members);

    res.status(201).json(new ApiResponse(201, "Group created successfully.", chat));
});

// GET /api/chats — get all chats
export const getMyChats = asyncHandler(async (req, res) => {
    const chats = await service.getMyChats(req.user._id);

    res.json(new ApiResponse(200, "Chats fetched successfully.", chats));
});

// GET /api/chats/:id — get chat details
export const getChatDetails = asyncHandler(async (req, res) => {
    const chat = await service.getChatDetails(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Chat fetched successfully.", chat));
});

// PUT /api/chats/group/:id — rename group
export const renameGroup = asyncHandler(async (req, res) => {
    const chat = await service.renameGroup(req.user._id, req.params.id, req.body.name);

    res.json(new ApiResponse(200, "Group renamed successfully.", chat));
});

// PUT /api/chats/group/:id/members — add members
export const addMembers = asyncHandler(async (req, res) => {
    const chat = await service.addMembers(req.user._id, req.params.id, req.body.members);

    res.json(new ApiResponse(200, "Members added successfully.", chat));
});

// DELETE /api/chats/group/:id/member/:userId — remove member
export const removeMember = asyncHandler(async (req, res) => {
    const chat = await service.removeMember(req.user._id, req.params.id, req.params.userId);

    res.json(new ApiResponse(200, "Member removed successfully.", chat));
});

// DELETE /api/chats/leave/:id — leave group
export const leaveGroup = asyncHandler(async (req, res) => {
    const chat = await service.leaveGroup(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Left group successfully.", chat));
});

// DELETE /api/chats/:id — delete chat (private or group)
export const deleteChat = asyncHandler(async (req, res) => {
    const result = await service.deleteChat(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Chat deleted successfully.", result));
});
