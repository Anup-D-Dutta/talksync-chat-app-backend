import asyncHandler from "../../utils/asyncHandler.js";
import { mediaKind } from "../../middlewares/upload.middleware.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./message.service.js";

// POST /api/messages — send message
export const sendMessage = asyncHandler(async (req, res) => {
    const { chatId, content, replyTo } = req.body;

    const message = await service.sendMessage(req.user._id, chatId, content, req.files || [], replyTo);

    res.status(201).json(new ApiResponse(201, "Message sent successfully.", message));
});

// GET /api/messages/chat/:chatId — get chat messages
export const getMessages = asyncHandler(async (req, res) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const data = await service.getMessages(req.user._id, req.params.chatId, page, limit);

    res.json(new ApiResponse(200, "Messages fetched successfully.", data));
});

// PUT /api/messages/:id — edit message
export const editMessage = asyncHandler(async (req, res) => {
    const message = await service.editMessage(req.user._id, req.params.id, req.body.content);

    res.json(new ApiResponse(200, "Message updated successfully.", message));
});

// DELETE /api/messages/:id — delete message
export const deleteMessage = asyncHandler(async (req, res) => {
    const message = await service.deleteMessage(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Message deleted successfully.", message));
});

// DELETE /api/messages/chat/:chatId/clear — clear all messages in a chat
export const clearChatMessages = asyncHandler(async (req, res) => {
    const result = await service.clearChatMessages(req.user._id, req.params.chatId);

    res.json(new ApiResponse(200, "Chat cleared successfully.", result));
});

// PUT /api/messages/read/:id — mark message as read
export const markAsRead = asyncHandler(async (req, res) => {
    const message = await service.markAsRead(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Message marked as read.", message));
});

// PUT /api/messages/chat/:chatId/read — mark all messages in a chat as read
export const markChatAsRead = asyncHandler(async (req, res) => {
    const result = await service.markChatAsRead(req.user._id, req.params.chatId);

    res.json(new ApiResponse(200, "Chat marked as read.", result));
});

// GET /api/messages/calls — call history
export const getCallHistory = asyncHandler(async (req, res) => {
    const calls = await service.getCallHistory(req.user._id);

    res.json(new ApiResponse(200, "Call history fetched.", calls));
});

// POST /api/messages/media — photo or voice message (multipart: file, chatId, content?, replyTo?, duration?)
export const sendMediaMessage = asyncHandler(async (req, res) => {
    const message = await service.sendMediaMessage(req.user._id, req.body || {}, req.file, mediaKind(req.file?.mimetype));

    res.status(201).json(new ApiResponse(201, "Message sent.", message));
});

// PUT /api/messages/:id/reactions — react to a message (body: { emoji })
export const reactToMessage = asyncHandler(async (req, res) => {
    const result = await service.reactToMessage(req.user._id, req.params.id, req.body?.emoji);

    res.json(new ApiResponse(200, "Reaction updated.", result));
});

// PUT /api/messages/:id/star — star or unstar a message
export const toggleStar = asyncHandler(async (req, res) => {
    const result = await service.toggleStar(req.user._id, req.params.id);

    res.json(new ApiResponse(200, result.starred ? "Message starred." : "Message unstarred.", result));
});

// GET /api/messages/starred — my starred messages
export const getStarredMessages = asyncHandler(async (req, res) => {
    const messages = await service.getStarredMessages(req.user._id);

    res.json(new ApiResponse(200, "Starred messages fetched.", messages));
});
